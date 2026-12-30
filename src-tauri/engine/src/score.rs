//! Plays samples laid out along a line, for the studio. The sound card's thread runs `Player`,
//! so nothing here may wait, or be the last to let go of a score, as freeing one takes time.

use std::sync::Arc;

use crate::{
    console::{Ends, Mix, Returns, Sum, BUSES, ENDS},
    grab::full,
    pads::Sample,
    rack::{Change, Effects},
    wires::{louder, Room},
    Frame, SAMPLE_RATE,
};

/// There can be as many tracks as anyone likes. A clip on one past this can only be a mistake.
const SENSE: usize = 100_000;
/// The longest a score can be, in seconds.
pub const LONGEST: usize = 300;
const RATE: usize = SAMPLE_RATE as usize;
/// Starting, stopping, changing and cutting a sample short take 3 ms, so they don't click.
const EASE: f32 = 1.0 / (0.003 * SAMPLE_RATE as f32);
/// How long a click of the metronome is, in frames.
const CLICK: usize = RATE / 25;
/// The shortest part that can go round, in frames, which leaves time for that.
const SHORTEST: usize = RATE / 50;
/// The longest that the reverb and the delay may ring on after the end of what's saved.
const RING: usize = RATE * 15;
/// The meters fall by 40 dB a second, a little every so many frames.
const FALL_EVERY: u32 = 64;
const FALL: f32 = 0.993_34;

/// A sample on a track. Times are in frames.
pub struct Clip {
    pub sound: Sample,
    pub track: usize,
    pub at: usize,
    /// How long it goes on, which may be less than the sample, or many times round.
    pub len: usize,
    /// It starts again this often.
    pub every: usize,
    /// How far into all of that it starts, as the second half of one that was split does.
    pub skip: usize,
}

impl Clip {
    /// Whether the other one carries straight on from this, as if they were one.
    fn runs_into(&self, next: &Clip) -> bool {
        let same = self.track == next.track && self.every == next.every && self.at + self.len == next.at && Arc::ptr_eq(&self.sound, &next.sound);
        // Rounding to whole frames can put them one or two out.
        same && {
            let out = ((self.skip + self.len) % self.every).abs_diff(next.skip % next.every);
            out.min(self.every - out) <= 2
        }
    }
}

/// The metronome. It's only for whoever is playing, so it's never in what's saved or grabbed.
#[derive(Clone, Copy, Debug)]
pub struct Clicks {
    pub level: f32,
    /// It goes on all the time, and not only to count in.
    pub always: bool,
    /// How many beats are in a bar, as the first of them is higher.
    pub bar: usize,
    /// How many bars to count before it starts.
    pub count: usize,
}

pub struct Score {
    clips: Vec<Clip>,
    /// Whether each has to be eased in, and out, where it cuts into the sound.
    eased: Vec<[bool; 2]>,
    /// The clips that can be heard in each second, so only those have to be looked at.
    seconds: Vec<Vec<u16>>,
    len: usize,
    /// How long a beat is, so the place can be kept when the tempo changes.
    beat: f64,
    mix: Mix,
    /// How many tracks have to be added up.
    used: usize,
    /// Where it goes back to and from, if it goes round.
    round: Option<(usize, usize)>,
    /// How much of the way in or out one frame goes, where a clip cuts into its sound.
    cuts: f32,
    clicks: Option<Clicks>,
}

/// What becomes of the reverb and the delay that are still ringing at the end.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ending {
    /// It goes on until they've died away.
    Ring,
    /// They carry on at the start, as they do when it goes round.
    Round,
    /// They're cut off, with the last of the samples.
    Cut,
}

impl Score {
    pub fn new(mut clips: Vec<Clip>, len: usize, beat: f64, mut mix: Mix, looped: bool) -> Self {
        let len = len.clamp(1, LONGEST * RATE);
        clips.retain(|c| c.track < SENSE && c.at < len && c.len > 0 && !c.sound.is_empty());
        clips.truncate(u16::MAX as usize);
        let mut seconds = vec![Vec::new(); len.div_ceil(RATE)];
        for (i, clip) in clips.iter_mut().enumerate() {
            clip.every = clip.every.max(1);
            clip.len = clip.len.min(len - clip.at);
            seconds[clip.at / RATE..=(clip.at + clip.len - 1) / RATE].iter_mut().for_each(|s| s.push(i as u16));
        }
        let eased = clips.iter().map(|c| [c.skip % c.every != 0 && !clips.iter().any(|b| b.runs_into(c)), !clips.iter().any(|n| c.runs_into(n))]).collect();
        let used = clips.iter().map(|c| c.track + 1).max().unwrap_or(0);
        mix.cover(used);
        Self { clips, eased, seconds, len, beat: beat.max(1.0), used, mix: mix.sound(), round: looped.then_some((0, len)), cuts: EASE, clicks: None }
    }

    /// How long it takes to go in or out where a clip cuts into its sound, in seconds. With 0 it's at once.
    pub fn eased(mut self, seconds: f64) -> Self {
        self.cuts = 1.0 / (seconds.clamp(0.0, 1.0) * RATE as f64).max(1.0) as f32;
        self
    }

    pub fn clicks(mut self, clicks: Clicks) -> Self {
        self.clicks = Some(Clicks { bar: clicks.bar.max(1), ..clicks });
        self
    }

    /// How long it counts in for, in frames.
    fn count_in(&self) -> usize {
        self.clicks.map_or(0, |c| (((c.count.min(4) * c.bar) as f64) * self.beat).round() as usize)
    }

    /// The metronome, this many frames after the start of a bar.
    fn click(&self, at: usize) -> f32 {
        let Some(clicks) = self.clicks else { return 0.0 };
        let beat = (at as f64 / self.beat + 1e-6).floor();
        let into = (at as f64 - beat * self.beat).max(0.0);
        if into >= CLICK as f64 {
            return 0.0;
        }
        let tone = if beat as usize % clicks.bar == 0 { 1_600.0 } else { 1_050.0 };
        let time = into as f32 / RATE as f32;
        (time * tone * std::f32::consts::TAU).sin() * (-time * 140.0).exp() * 0.6 * clicks.level
    }

    /// Goes round only this part, if it goes round at all. It can still be played from anywhere.
    pub fn around(mut self, from: usize, to: usize) -> Self {
        let to = to.min(self.len);
        if self.round.is_some() && from + SHORTEST <= to {
            self.round = Some((from, to));
        }
        self
    }

    /// The frame after this one, or nothing at the end.
    fn after(&self, at: usize) -> Option<usize> {
        let next = at + 1;
        match self.round {
            Some((from, to)) if next == to || next == self.len => Some(from),
            None if next >= self.len => None,
            _ => Some(next),
        }
    }

    /// How long a beat is, in frames.
    pub(crate) fn beat(&self) -> f64 {
        self.beat
    }

    pub fn mix(&self) -> &Mix {
        &self.mix
    }

    pub fn is_empty(&self) -> bool {
        self.clips.is_empty()
    }

    /// Adds what's on the tracks here to `tracks`. `part` is how loud each clip is, from 0 to 1. It's told whether the clip only carries on from the one
    /// before, as the second half of a split one does.
    fn gather(&self, at: usize, tracks: &mut [Frame], part: impl Fn(&Clip, bool) -> f32) {
        for i in self.seconds.get(at / RATE).into_iter().flatten() {
            let clip = &self.clips[*i as usize];
            let Some(into) = at.checked_sub(clip.at).filter(|i| *i < clip.len) else { continue };
            let [start, end] = self.eased[*i as usize];
            let place = (clip.skip + into) % clip.every;
            let Some(sound) = clip.sound.get(place) else { continue };
            // The sample's own end is eased already, but this may come before it.
            let left = if end { clip.len - into } else { usize::MAX };
            let near = if start { left.min(into + 1) } else { left };
            let eased = (near as f32 * self.cuts).min((clip.every - place) as f32 * EASE).min(1.0);
            let level = eased * part(clip, !start && clip.skip % clip.every != 0);
            let [l, r] = full(*sound);
            let sum = &mut tracks[clip.track];
            *sum = [sum[0] + l * level, sum[1] + r * level];
        }
    }

    /// All the tracks together here. `tracks` is somewhere to add them up.
    fn sum(&self, at: usize, tracks: &mut [Frame]) -> Sum {
        tracks.fill([0.0; 2]);
        self.gather(at, tracks, |_, _| 1.0);
        self.mix.sum(&mut tracks[..self.used], |_, _| {})
    }

    /// All of it at once, to be saved. It can be too loud, so it needs limiting.
    pub fn render(&self, ending: Ending) -> Vec<Frame> {
        if self.mix.splits() {
            return self.render_with(ending, Vec::new());
        }
        let ends = Ends::plain(&self.mix);
        let mut tracks = vec![[0.0; 2]; self.used];
        if !self.mix.sends() {
            return (0..self.len).map(|at| ends.join(self.sum(at, &mut tracks).direct, [[0.0; 2]; BUSES], |_, _| {})).collect();
        }
        let mut returns = Returns::default();
        let mut next = |sum: Sum| ends.join(sum.direct, returns.next(&self.mix.buses, sum.sends), |_, _| {});
        if ending == Ending::Round {
            // It has been going round for a while already.
            (0..RING).rev().for_each(|n| _ = next(self.sum(self.len - 1 - n % self.len, &mut tracks)));
        }
        let mut all: Vec<Frame> = (0..self.len).map(|at| next(self.sum(at, &mut tracks))).collect();
        if ending == Ending::Ring {
            all.extend((0..RING).map(|_| next(Sum::default())));
            self.fade(&mut all);
        }
        all
    }

    /// Leaves out the silence after the end.
    fn fade(&self, all: &mut Vec<Frame>) {
        let last = all.iter().rposition(|f| f.iter().any(|s| s.abs() > 0.0003)).map_or(0, |i| i + 1);
        all.truncate(last.max(self.len));
        // If it's still going, it's faded out.
        let fade = all.len() - self.len;
        if fade == RING {
            all[self.len..].iter_mut().enumerate().for_each(|(i, f)| *f = f.map(|s| s * (1.0 - i as f32 / fade as f32)));
        }
    }

    /// The same, with effects on some of the tracks and lanes, each with its number. They have to be ones that can be
    /// waited for. How late they are doesn't matter, as that much is left out from the start.
    pub fn render_with(&self, ending: Ending, effects: Vec<(u32, Box<dyn Effects>)>) -> Vec<Frame> {
        if effects.is_empty() && !self.mix.splits() {
            return self.render(ending);
        }
        let mut room = self.room(true);
        room.fill(effects);
        if ending == Ending::Round {
            // The song starts at nought, and this comes before it.
            room.runs.1 = -(RING as f64) / f64::from(SAMPLE_RATE);
        }
        let (ends, late) = (Ends::plain(&self.mix), room.late());
        let mut returns = Returns::default();
        let mut next = |at: Option<usize>| {
            room.tracks.fill([0.0; 2]);
            room.now = at;
            if let Some(at) = at {
                self.gather(at, &mut room.tracks, |_, _| 1.0);
            }
            let sum = room.sum(&self.mix, 1.0);
            let frame = ends.join(sum.direct, returns.next(&self.mix.buses, sum.sends), |_, _| {});
            (frame, room.sounding() || returns.sounding())
        };
        let mut all = Vec::with_capacity(self.len + late);
        if ending == Ending::Round {
            // It has been going round for a while already.
            (0..RING).rev().for_each(|n| _ = next(Some(self.len - 1 - n % self.len)));
            all.extend((0..self.len + late).map(|at| next(Some(at % self.len)).0));
        } else {
            all.extend((0..self.len).map(|at| next(Some(at)).0));
            for i in 0..late + if ending == Ending::Ring { RING } else { 0 } {
                let (frame, more) = next(None);
                all.push(frame);
                if i > late && !more {
                    break;
                }
            }
        }
        all.drain(..late);
        if ending == Ending::Ring {
            self.fade(&mut all);
        }
        all
    }
}

pub enum Turn {
    /// Changes the score, and carries on from the same beat if it's playing. The caller has to
    /// keep a copy of the `Arc`. The room has to be one that was made for it.
    Load(Arc<Score>, Box<Room>),
    /// Puts other effects on the track with this number.
    Effects { id: u32, change: Change },
    /// Presses a key on the synth that's on this track or lane, or lets go of it if `loud` is 0.
    Note { id: u32, key: u8, loud: f32 },
    /// The track that's being played by hand, if any. It's heard as soon as it can be. All keys are let go of.
    Live(Option<u32>),
    /// Starts the synth that's on this track or lane, as it may be played from its own window. It goes on for as long as
    /// it says it's held.
    Wake(u32),
    Play { at: usize },
    Stop,
}

impl Turn {
    /// A score without any effects.
    pub fn load(score: Arc<Score>) -> Self {
        let room = Box::new(score.room(false));
        Self::Load(score, room)
    }
}

/// What the tracks sound like for one frame, once that's in the room.
struct Playing {
    at: usize,
    ease: f32,
    /// The score before, and how far it has gone over from that. Its sum is only for when there are no effects.
    before: Option<(Sum, f32)>,
}

pub struct Player {
    score: Option<Arc<Score>>,
    live: Option<u32>,
    room: Box<Room>,
    /// One that came while the sound was still going over to the last, which has to finish first.
    waiting: Option<(Arc<Score>, Box<Room>)>,
    /// What's waiting is too different to go over to, so it goes quiet for a moment.
    dipping: bool,
    dip: f32,
    /// How long to stay quiet, until what was there before has gone right through the effects.
    hold: usize,
    /// The score before, and its place, while the sound goes over to the new one.
    old: Option<(Arc<Score>, usize)>,
    /// How far that has got, from 0 to 1.
    over: f32,
    /// Where it would be if it hadn't just gone round, and how far it has got with leaving that.
    tail: Option<(usize, f32)>,
    returns: Returns,
    ends: Ends,
    /// How loud each bus and the master have just been, on the left and the right.
    meters: [Frame; ENDS],
    /// Some of the meters aren't at nothing yet.
    lit: bool,
    until_fall: u32,
    /// The master has been louder than there's room for.
    clipped: bool,
    on: bool,
    at: usize,
    /// Where it was when it last went round, as what's heard may still be there.
    left: Option<usize>,
    /// Where to go once it's quiet.
    jump: Option<usize>,
    ease: f32,
    /// It was started from quiet, so it counts in first if it's to.
    fresh: bool,
    /// How far it has got with counting in.
    count: Option<usize>,
    click: f32,
}

impl Default for Player {
    fn default() -> Self {
        Self {
            score: None, live: None, room: Box::default(), waiting: None, dipping: false, dip: 1.0, hold: 0, old: None, over: 0.0, tail: None, returns: Returns::default(), ends: Ends::from(&Mix::default()),
            meters: [[0.0; 2]; ENDS], lit: false, until_fall: 0, clipped: false, on: false, at: 0, left: None, jump: None, ease: 0.0, fresh: false, count: None, click: 0.0,
        }
    }
}

impl Player {
    pub fn obey(&mut self, turn: Turn) {
        match turn {
            Turn::Load(score, room) => {
                let different = self.score.as_ref().is_some_and(|last| (self.room.wired() || room.wired()) && !self.room.fits(&last.mix, &room, &score.mix));
                if (self.active() || self.room.sounding()) && (self.old.is_some() || self.dipping || different) {
                    self.dipping |= different;
                    if let Some((_, missed)) = self.waiting.replace((score, room)) {
                        missed.go_back();
                    }
                } else {
                    self.go_over(score, room);
                }
            }
            Turn::Effects { id, change } => {
                if self.score.is_none() {
                    return give_back(change);
                }
                let Err(change) = self.room.change(id, change) else { return };
                match &mut self.waiting {
                    Some((_, room)) => _ = room.change(id, change).map_err(give_back),
                    None => give_back(change),
                }
            }
            Turn::Note { id, key, loud } => self.room.note(id, key, loud),
            Turn::Wake(id) => self.room.wake(id),
            Turn::Live(id) => {
                self.room.hands_off();
                (self.live, self.room.live) = (id, id);
                if !self.sounding() {
                    self.room.settle();
                }
            }
            Turn::Play { at } => {
                if self.score.is_some() && !self.sounding() {
                    self.room.settle();
                }
                self.fresh |= !self.on;
                self.on = true;
                self.jump = Some(at);
            }
            Turn::Stop => (self.on, self.jump, self.fresh) = (false, None, false),
        }
    }

    /// Changes to another score, a little at a time unless it's quiet.
    fn go_over(&mut self, score: Arc<Score>, mut room: Box<Room>) {
        let (sounding, glide) = (self.active() || self.room.sounding(), !std::mem::take(&mut self.dipping));
        if let Some((_, missed)) = self.waiting.take() {
            missed.go_back();
        }
        if let Some(last) = &self.score {
            room.follow(&mut self.room, &last.mix, &score.mix, sounding && glide);
        }
        room.live = self.live;
        if !sounding {
            room.settle();
        } else if !glide {
            room.snap();
            self.hold = room.late();
        }
        std::mem::replace(&mut self.room, room).go_back();
        let old = self.score.replace(score.clone());
        if let Some(old) = old.filter(|_| self.active()) {
            let before = self.at;
            let at = (self.at as f64 * score.beat / old.beat).round() as usize;
            let mut at = if at < score.len { at } else { at % score.len };
            if let (Some((_, was)), Some((from, to))) = (old.round, score.round) {
                // It was going round, so it still does when the end is brought in past it.
                if self.at < was && at >= to {
                    at = from + at.saturating_sub(from) % (to - from);
                }
            }
            (self.at, self.tail, self.left) = (at, None, None);
            (self.old, self.over) = (glide.then_some((old, before)), 0.0);
        }
    }

    pub fn active(&self) -> bool {
        self.on || self.ease > 0.0
    }

    /// It's playing, or something is still ringing.
    pub fn sounding(&self) -> bool {
        self.active() || self.returns.sounding() || self.room.sounding()
    }

    /// How loud the two buses and the master have just been.
    pub fn meters(&self) -> &[Frame; ENDS] {
        &self.meters
    }

    /// The same for each track.
    pub fn levels(&self) -> &[Frame] {
        &self.room.levels
    }

    /// Lets the tracks' levels be seen by whoever kept the room's `shown`.
    pub(crate) fn show(&self) {
        self.room.show();
    }

    /// `Beat::run` and `Beat::clock` for what's heard now.
    pub(crate) fn runs(&self) -> (f64, f64) {
        self.room.runs()
    }

    /// Whether the master has been too loud since this was last asked.
    pub fn clipped(&mut self) -> bool {
        std::mem::take(&mut self.clipped)
    }

    /// The frame that's heard plus 1, or 0 when it's quiet.
    pub fn place(&self) -> u32 {
        if !self.on {
            return 0;
        }
        // What's heard is as late as the effects are.
        let late = self.room.late();
        let from = self.score.as_ref().and_then(|s| s.round).map_or(0, |(from, _)| from);
        let heard = match self.left {
            Some(left) if self.at >= from && self.at - from < late => left.saturating_sub(late - (self.at - from)),
            _ => self.at.saturating_sub(late),
        };
        self.jump.unwrap_or(heard) as u32 + 1
    }

    /// The metronome's part of the last frame, which is kept apart as it's only for whoever is playing.
    pub fn click(&self) -> f32 {
        self.click
    }

    pub fn next(&mut self) -> Frame {
        self.click = 0.0;
        if self.waiting.is_some() {
            if self.dipping {
                self.dip = (self.dip - EASE).max(0.0);
            }
            if if self.dipping { self.dip == 0.0 } else { self.old.is_none() } {
                if let Some((score, room)) = self.waiting.take() {
                    self.go_over(score, room);
                }
            }
        } else if self.hold > 0 {
            self.hold -= 1;
        } else if self.dip < 1.0 {
            self.dip = (self.dip + EASE).min(1.0);
        }
        let resting = !self.sounding();
        let playing = if self.active() { self.gather() } else { None };
        let Some(score) = self.score.as_ref() else { return [0.0; 2] };
        if resting {
            // There's nothing to glide.
            self.ends = Ends::from(&score.mix);
            if std::mem::take(&mut self.lit) {
                self.room.rest();
                self.room.levels.fill([0.0; 2]);
                self.meters = [[0.0; 2]; ENDS];
            }
            return [0.0; 2];
        }
        self.lit = true;
        if self.until_fall == 0 {
            self.until_fall = FALL_EVERY;
            self.meters.iter_mut().chain(&mut self.room.levels).flatten().for_each(|m| *m = if *m < 1e-4 { 0.0 } else { *m * FALL });
        }
        self.until_fall -= 1;
        let mut sum = Sum::default();
        if self.room.wired() {
            self.room.now = playing.as_ref().map(|p| p.at);
            match playing {
                Some(Playing { ease, before, .. }) => self.room.blend(before.map(|(_, over)| over), ease),
                None => self.room.tracks.fill([0.0; 2]),
            }
            self.click = self.room.click(self.click);
            sum = self.room.sum(&score.mix, EASE);
        } else if let Some(Playing { ease, before, .. }) = playing {
            let Room { tracks, levels, .. } = &mut *self.room;
            sum = score.mix.sum(&mut tracks[..score.used], |i, f| louder(&mut levels[i], f.map(|s| s * ease)));
            if let Some((before, over)) = before {
                // It has its own levels, so those go over as well.
                sum = before.toward(sum, over);
            }
            sum = sum.times(ease);
        }
        if self.dip < 1.0 {
            sum = sum.times(self.dip);
        }
        self.ends.follow(&score.mix, EASE);
        let wet = self.returns.next(&score.mix.buses, sum.sends);
        let meters = &mut self.meters;
        let frame = self.ends.join(sum.direct, wet, |i, f| louder(&mut meters[i], f));
        self.clipped |= meters[BUSES].iter().any(|m| *m > 1.0);
        frame
    }

    /// Puts what's on the tracks now in the room, and goes on to the next frame.
    fn gather(&mut self) -> Option<Playing> {
        let Some(score) = self.score.as_ref() else {
            (self.on, self.ease) = (false, 0.0);
            return None;
        };
        if let Some(at) = self.count {
            if self.on && self.jump.is_none() && at < score.count_in() {
                self.click = score.click(at);
                self.count = Some(at + 1);
                return None;
            }
            // From the very start there's nothing to cut into.
            self.ease = if self.on && self.jump.is_none() && self.at == 0 { 1.0 } else { 0.0 };
            self.count = None;
        }
        self.ease = if self.on && self.jump.is_none() { (self.ease + EASE).min(1.0) } else { (self.ease - EASE).max(0.0) };
        if self.ease == 0.0 {
            (self.old, self.tail) = (None, None);
            let at = self.jump.take()?;
            (self.at, self.left) = (if at < score.len { at } else { 0 }, None);
            if std::mem::take(&mut self.fresh) && score.count_in() > 0 {
                (self.count, self.ease) = (Some(0), EASE);
                return None;
            }
            // From the very start there's nothing to cut into.
            self.ease = if self.at == 0 { 1.0 } else { EASE };
        }
        let Room { tracks, before, .. } = &mut *self.room;
        tracks.fill([0.0; 2]);
        if let Some((at, over)) = self.tail {
            // What was cut off dies away, and what's cut into comes up. What begins at the start isn't
            // touched, and what would have begun at the end isn't heard.
            let (from, to) = score.round.unwrap_or((0, score.len));
            score.gather(at, tracks, |c, carries_on| if c.at < to || carries_on { 1.0 - over } else { 0.0 });
            score.gather(self.at, tracks, |c, carries_on| if c.at < from || carries_on { over } else { 1.0 });
            self.tail = (over + EASE < 1.0).then_some((at + 1, over + EASE));
        } else {
            score.gather(self.at, tracks, |_, _| 1.0);
        }
        let mut playing = Playing { at: self.at, ease: self.ease, before: None };
        if let Some((old, at)) = self.old.as_mut() {
            playing.before = Some((old.sum(*at, before), self.over));
            *at = old.after(*at).unwrap_or(old.len);
            self.over += EASE;
            if self.over >= 1.0 {
                self.old = None;
            }
        }
        if score.clicks.is_some_and(|c| c.always) {
            self.click = score.click(self.at) * self.ease;
        }
        match score.after(self.at) {
            Some(next) => {
                if next != self.at + 1 {
                    (self.tail, self.left) = (Some((self.at + 1, 0.0)), Some(self.at + 1));
                }
                self.at = next;
            }
            None => {
                self.at = 0;
                if self.jump.is_none() {
                    (self.on, self.ease, self.old) = (false, 0.0, None);
                }
            }
        }
        Some(playing)
    }

    /// Stops at once, for when there's nothing to play through.
    pub fn hush(&mut self) {
        (self.on, self.fresh, self.ease, self.click, self.over) = (false, false, 0.0, 0.0, 0.0);
        self.room.clear();
        if let Some((score, room)) = self.waiting.take() {
            self.go_over(score, room);
        }
        self.returns.clear();
        (self.old, self.tail, self.jump, self.count, self.dipping, self.dip, self.hold) = (None, None, None, None, false, 1.0, 0);
        self.room.levels.fill([0.0; 2]);
        (self.meters, self.lit) = ([[0.0; 2]; ENDS], false);
    }
}

/// There's nowhere to put them.
fn give_back(change: Change) {
    let _ = change.old.send(change.to);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn steady(len: usize, level: i16) -> Sample {
        Arc::new(vec![[level, level]; len])
    }

    fn play(player: &mut Player, frames: usize) -> Vec<f32> {
        (0..frames).map(|_| player.next()[0]).collect()
    }

    #[test]
    fn samples_play_where_they_are_put_and_go_round() {
        let beat = 20_000;
        let clips = vec![
            Clip { sound: steady(5_000, 8_192), track: 0, at: beat, len: beat * 3, every: beat, skip: 0 },
            Clip { sound: steady(90_000, 16_384), track: 1, at: beat * 6, len: beat, every: 90_000, skip: 0 },
            Clip { sound: steady(10, 1), track: usize::MAX, at: 0, len: 10, every: 1, skip: 0 },
        ];
        let mut mix = Mix::of(2);
        mix.strips[1].gains = [0.5; 2];
        let all = Score::new(clips, beat * 8, beat as f64, mix, false).render(Ending::Ring);
        assert_eq!(all.len(), beat * 8);
        let level = |at: usize| all[at][0];
        assert_eq!(level(beat - 1), 0.0);
        for n in 1..4 {
            assert_eq!((level(beat * n), level(beat * n + 4_999), level(beat * n + 5_000)), (0.25, 0.25, 0.0), "beat {n}");
        }
        assert_eq!((level(beat * 4), level(beat * 6), level(beat * 7)), (0.0, 0.25, 0.0));
        assert!(all.windows(2).skip(beat * 6 + 1).all(|w| (w[0][0] - w[1][0]).abs() < 0.003), "cut short without a click");
    }

    #[test]
    fn the_metronome_counts_in_and_is_kept_apart() {
        let beat = 10_000;
        let clip = || Clip { sound: steady(beat * 8, 8_192), track: 0, at: 0, len: beat * 8, every: beat * 8, skip: 0 };
        let score = |always, count| Score::new(vec![clip()], beat * 8, beat as f64, Mix::default(), false).clicks(Clicks { level: 1.0, always, bar: 3, count });
        assert_eq!(score(true, 1).render(Ending::Ring), Score::new(vec![clip()], beat * 8, beat as f64, Mix::default(), false).render(Ending::Ring), "it isn't in what's saved");

        let mut player = Player::default();
        let run = |player: &mut Player, frames: usize| -> Vec<[f32; 2]> { (0..frames).map(|_| { let f = player.next(); [f[0], player.click()] }).collect() };
        player.obey(Turn::load(Arc::new(score(false, 1))));
        player.obey(Turn::Play { at: 0 });
        let heard = run(&mut player, beat * 5);
        let starts = heard.iter().position(|f| f[0] != 0.0).unwrap();
        assert!(starts.abs_diff(beat * 3) <= 2, "after a bar of three, not {starts}");
        let loud = |from: usize, to: usize| heard[from..to].iter().fold(0.0f32, |m, f| m.max(f[1].abs()));
        for n in 0..3 {
            assert!(loud(beat * n, beat * n + 500) > 0.3 && loud(beat * n + 3_000, beat * (n + 1)) == 0.0, "beat {n}");
        }
        assert_eq!(loud(beat * 3 + 10, beat * 5), 0.0, "and then it's quiet");
        // Going somewhere else while it plays doesn't count again, and stopping while it counts is quiet at once.
        player.obey(Turn::Play { at: beat * 2 });
        assert!(run(&mut player, 1_000).iter().skip(400).all(|f| f[0] > 0.2));
        player.obey(Turn::Stop);
        run(&mut player, 1_000);
        player.obey(Turn::Play { at: 0 });
        run(&mut player, 100);
        player.obey(Turn::Stop);
        assert!(run(&mut player, 1_000).iter().all(|f| *f == [0.0; 2]) && !player.active());

        player.obey(Turn::load(Arc::new(score(true, 0))));
        player.obey(Turn::Play { at: 0 });
        let heard = run(&mut player, beat * 5);
        assert!((0..5).all(|n| heard[beat * n..beat * n + 500].iter().any(|f| f[1].abs() > 0.3)));
    }

    #[test]
    fn cuts_can_be_faded_for_longer_or_not_at_all() {
        let clip = || Clip { sound: steady(50_000, 16_384), track: 0, at: 0, len: 30_000, every: 20_000, skip: 5_000 };
        let level = |seconds| Score::new(vec![clip()], 40_000, 10_000.0, Mix::default(), false).eased(seconds).render(Ending::Ring);
        let (none, long) = (level(0.0), level(0.1));
        assert_eq!((none[0][0], none[29_999][0]), (0.5, 0.5));
        assert!(long[0][0] < 0.001 && (long[2_205][0] - 0.25).abs() < 0.01 && long[29_999][0] < 0.001);
        assert_eq!(long[15_000][0], 0.5, "where it goes round is as it was");
        assert!(level(0.003) == Score::new(vec![clip()], 40_000, 10_000.0, Mix::default(), false).render(Ending::Ring));
    }

    #[test]
    fn a_split_sample_sounds_like_it_did_until_a_half_is_moved() {
        let (beat, every) = (20_000, 50_000);
        let sound: Sample = Arc::new((0..45_000).map(|i| [((i as f32 * 0.05).sin() * 12_000.0 * ((45_000 - i) as f32 / 1_000.0).min(1.0)) as i16; 2]).collect());
        let clip = |at, len, skip| Clip { sound: sound.clone(), track: 0, at, len, every, skip };
        let render = |clips| Score::new(clips, beat * 10, beat as f64, Mix::default(), false).render(Ending::Ring);
        let whole = render(vec![clip(beat, 120_000, 0)]);
        // In the first time round, in the second, and into three with the last one first.
        for cut in [30_000, 70_000] {
            assert!(render(vec![clip(beat, cut, 0), clip(beat + cut, 120_000 - cut, cut)]) == whole, "split at {cut}");
        }
        assert!(render(vec![clip(beat + 90_000, 30_000, 90_000), clip(beat, 10_000, 0), clip(beat + 10_000, 80_000, 10_000)]) == whole);
        // A frame out from rounding is still one sound, without a gap.
        let near = render(vec![clip(beat, 30_000, 0), clip(beat + 30_000, 90_000, 30_001)]);
        assert!(near.windows(2).all(|w| (w[0][0] - w[1][0]).abs() < 0.05));
        // Moved away, both ends are eased, and it still starts partway in.
        let moved = render(vec![clip(beat, 30_000, 0), clip(beat + 40_000, 90_000, 30_000)]);
        assert!(moved.windows(2).all(|w| (w[0][0] - w[1][0]).abs() < 0.05), "no clicks");
        assert_eq!((moved[beat + 35_000], moved[beat + 41_000]), ([0.0; 2], whole[beat + 31_000]));
    }

    #[test]
    fn it_loops_stops_and_moves_without_clicks() {
        let score = |looped| Arc::new(Score::new(vec![Clip { sound: steady(50_000, 16_384), track: 0, at: 0, len: 50_000, every: 50_000, skip: 0 }], 50_000, 10_000.0, Mix::default(), looped));
        let mut player = Player::default();
        player.obey(Turn::Play { at: 0 });
        assert_eq!((play(&mut player, 10), player.active()), (vec![0.0; 10], false), "nothing to play");
        player.obey(Turn::load(score(false)));
        assert_eq!(player.place(), 0);
        player.obey(Turn::Play { at: 40_000 });
        assert_eq!(player.place(), 40_001);
        let heard = play(&mut player, 20_000);
        assert!((heard[5_000] - 0.5).abs() < 0.001 && heard[10_001..].iter().all(|s| *s == 0.0));
        assert!(!player.active(), "it stopped at the end");
        player.obey(Turn::load(score(true)));
        player.obey(Turn::Play { at: 40_000 });
        assert!(play(&mut player, 120_000)[1_000..].iter().filter(|s| **s > 0.49).count() > 118_000, "it goes round");
        // Going back just before the end, where it would have stopped.
        player.obey(Turn::load(score(false)));
        player.obey(Turn::Play { at: 40_000 });
        play(&mut player, 9_999);
        player.obey(Turn::Play { at: 0 });
        assert_eq!(play(&mut player, 1_000)[999], 0.5);
        player.obey(Turn::load(score(true)));
        player.obey(Turn::Play { at: 20_000 });
        let moved = play(&mut player, 1_000);
        player.obey(Turn::Stop);
        let stopped = play(&mut player, 1_000);
        assert!(moved.windows(2).chain(stopped.windows(2)).all(|w| (w[0] - w[1]).abs() < 0.02));
        assert!(!player.active() && stopped[200] == 0.0);
    }

    #[test]
    fn a_part_goes_round_without_clicks() {
        // One sound goes on all through, and another begins just where the part does.
        let clips = || {
            vec![
                Clip { sound: steady(200_000, 8_192), track: 0, at: 0, len: 200_000, every: 200_000, skip: 0 },
                Clip { sound: steady(5_000, 16_384), track: 1, at: 50_000, len: 5_000, every: 5_000, skip: 0 },
            ]
        };
        let score = |from, to| Arc::new(Score::new(clips(), 200_000, 10_000.0, Mix::default(), true).around(from, to));
        let mut player = Player::default();
        player.obey(Turn::load(score(50_000, 100_000)));
        player.obey(Turn::Play { at: 0 });
        let heard = play(&mut player, 200_000);
        assert_eq!((heard[49_999], heard[50_000], heard[99_999]), (0.25, 0.75, 0.25), "it runs up to it first");
        for n in [100_000, 150_000] {
            assert!((heard[n] - 0.75).abs() < 0.01, "what begins there begins at once, not {}", heard[n]);
            assert!(heard[n - 500..n].iter().chain(&heard[n + 5_000..n + 6_000]).all(|s| (s - 0.25).abs() < 0.01));
        }
        assert_eq!(player.place(), 50_001);
        // From after it, it plays to the end and then goes back to it.
        player.obey(Turn::Play { at: 150_000 });
        play(&mut player, 60_000);
        assert!((59_000..61_000).contains(&player.place()), "{}", player.place());
        // Brought in past where it is, it's still inside.
        play(&mut player, 30_000);
        player.obey(Turn::load(score(50_000, 70_000)));
        assert!((50_000..70_000).contains(&player.place()), "{}", player.place());
        // A sound that's cut into has no click, and nonsense goes round all of it.
        let wave: Sample = Arc::new((0..200_000).map(|i| [((i as f32 * 0.03).sin() * 12_000.0) as i16; 2]).collect());
        // The same goes for one that's split right where the part starts and ends.
        for cuts in [vec![0, 200_000], vec![0, 33_333, 77_777, 200_000]] {
            let split = cuts.windows(2).map(|c| Clip { sound: wave.clone(), track: 0, at: c[0], len: c[1] - c[0], every: 200_000, skip: c[0] }).collect();
            player.obey(Turn::load(Arc::new(Score::new(split, 200_000, 10_000.0, Mix::default(), true).around(33_333, 77_777))));
            player.obey(Turn::Play { at: 33_333 });
            assert!(play(&mut player, 150_000).windows(2).all(|w| (w[0] - w[1]).abs() < 0.03), "{cuts:?}");
        }
        // One that begins where the part ends is never heard.
        let next = Clip { sound: steady(5_000, 16_384), track: 0, at: 50_000, len: 5_000, every: 5_000, skip: 0 };
        player.obey(Turn::load(Arc::new(Score::new(vec![next], 100_000, 10_000.0, Mix::default(), true).around(20_000, 50_000))));
        player.obey(Turn::Play { at: 20_000 });
        assert!(play(&mut player, 100_000)[1_000..].iter().all(|s| *s == 0.0));
        assert_eq!(Score::new(clips(), 200_000, 1.0, Mix::default(), true).around(9_000, 9_010).round, Some((0, 200_000)));
        assert_eq!(Score::new(clips(), 200_000, 1.0, Mix::default(), false).around(0, 90_000).round, None);
    }

    #[test]
    fn a_change_carries_on_from_the_same_beat() {
        let score = |beat: usize, level| Arc::new(Score::new(vec![Clip { sound: steady(beat * 8, level), track: 0, at: 0, len: beat * 8, every: beat * 8, skip: 0 }], beat * 8, beat as f64, Mix::default(), true));
        let mut player = Player::default();
        player.obey(Turn::load(score(20_000, 16_384)));
        player.obey(Turn::Play { at: 0 });
        play(&mut player, 50_000);
        player.obey(Turn::load(score(10_000, 8_192)));
        assert_eq!(player.place(), 25_001, "two and a half beats");
        let heard = play(&mut player, 1_000);
        assert!(heard.windows(2).all(|w| (w[0] - w[1]).abs() < 0.01) && (heard[0] - 0.5).abs() < 0.01 && heard[999] == 0.25);
        // A change just before it goes round.
        let round = [false, true].map(|again| {
            let mut player = Player::default();
            player.obey(Turn::load(score(10_000, 8_192)));
            player.obey(Turn::Play { at: 79_000 });
            play(&mut player, 990);
            if again {
                player.obey(Turn::load(score(10_000, 8_192)));
            }
            play(&mut player, 1_000)
        });
        assert!(round[0].contains(&0.25) && round[0].iter().zip(&round[1]).all(|(a, b)| (a - b).abs() < 1e-6));
        // One that's shorter than the place it's at.
        play(&mut player, 40_000);
        player.obey(Turn::load(Arc::new(Score::new(Vec::new(), 40_000, 10_000.0, Mix::default(), true))));
        assert!(player.place() <= 40_000);
        assert_eq!(play(&mut player, 1_000)[999], 0.0);
    }

    #[test]
    fn a_bus_rings_on_and_what_is_saved_has_it_too() {
        use crate::console::{Bus, Effect};
        let mut mix = Mix::of(1);
        mix.strips[0].sends[1] = [1.0; 2];
        mix.buses[1] = Bus { effect: Effect::Delay { seconds: 0.5, again: 0.0, tone: 1.0, cross: false }, gains: [1.0; 2] };
        let score = |looped| Score::new(vec![Clip { sound: steady(5_000, 8_192), track: 0, at: 30_000, len: 5_000, every: 5_000, skip: 0 }], 40_000, 20_000.0, mix.clone(), looped);
        let ring = score(false).render(Ending::Ring);
        assert!((57_000..58_000).contains(&ring.len()), "{}", ring.len());
        assert!((ring[55_000][0] - 0.25).abs() < 0.01 && ring[45_000] == [0.0; 2]);
        let round = score(true).render(Ending::Round);
        assert!(round.len() == 40_000 && (round[15_000][0] - 0.25).abs() < 0.01, "it comes round to the start");

        let mut player = Player::default();
        player.obey(Turn::load(Arc::new(score(false))));
        player.obey(Turn::Play { at: 0 });
        let heard = play(&mut player, 60_000);
        assert!(!player.active() && player.sounding() && heard.iter().zip(&ring).all(|(a, b)| (a - b[0]).abs() < 0.001), "it plays as it's saved");
        assert!((0.1..0.26).contains(&player.meters()[BUSES][0]) && player.levels()[0][0] < player.meters()[BUSES][0]);
        play(&mut player, 200_000);
        assert!(!player.sounding() && player.meters().iter().chain(player.levels()).flatten().all(|m| *m == 0.0) && !player.clipped());
    }

    #[test]
    fn changes_that_come_close_together_do_not_click() {
        let score = |level: f32| {
            let mut mix = Mix::of(1);
            mix.strips[0].gains = [level; 2];
            Arc::new(Score::new(vec![Clip { sound: steady(90_000, 16_384), track: 0, at: 0, len: 90_000, every: 90_000, skip: 0 }], 90_000, 10_000.0, mix, true))
        };
        let mut player = Player::default();
        player.obey(Turn::load(score(1.0)));
        player.obey(Turn::Play { at: 0 });
        let mut heard = play(&mut player, 1_000);
        for (level, frames) in [(0.0, 0), (1.0, 0), (0.2, 40), (2.4, 40), (0.6, 1_000)] {
            player.obey(Turn::load(score(level)));
            heard.extend(play(&mut player, frames));
        }
        assert!(heard.windows(2).all(|w| (w[0] - w[1]).abs() < 0.012));
        assert!((heard.last().unwrap() - 0.3).abs() < 1e-6, "and it ends up at the last");
        player.obey(Turn::load(score(2.4)));
        play(&mut player, 1_000);
        assert!(player.clipped() && player.place() > 0);
    }
}
