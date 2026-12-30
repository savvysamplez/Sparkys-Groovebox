//! Two decks and a mixer, worked by hand. Each deck reads its song live, at any speed, so unlike
//! a timeline nothing is worked out ahead. The sound card's thread runs this too.

use std::{
    f64::consts::{FRAC_1_SQRT_2, FRAC_PI_2, TAU},
    sync::Arc,
};

use serde::Deserialize;
use signalsmith_stretch::Stretch;

use crate::{analyse::Beats, mix::Timeline, song::Song, Frame, SAMPLE_RATE};

const RATE: f64 = SAMPLE_RATE as f64;
/// How much is worked out at a time.
pub const CHUNK: usize = 128;
/// Every jump, start and stop is faded over this many frames, about 6 ms.
const FADE: usize = 256;
/// A loop goes back this much before its end, so the fade is over by the time its first beat comes.
const LEAD: f64 = (FADE + CHUNK) as f64;
/// The shortest a loop can be, in seconds.
const SHORTEST: f64 = 0.05;
/// The slowest and fastest a song can go.
pub const SPEEDS: (f64, f64) = (0.5, 2.0);
/// Moving the record by hand can go this fast.
const FASTEST: f64 = 12.0;
/// A song can be pulled back to a little before it starts, in seconds.
pub const BEFORE: f64 = 2.0;
/// Where the low, middle and high parts of the sound meet.
const LOW: f64 = 250.0;
const HIGH: f64 = 2500.0;
/// A steady part of the way each frame, so the faders glide over about 5 ms.
const FOLLOW: f32 = 1.0 / (0.005 * SAMPLE_RATE as f32);

/// Where a song waits when it's put on a deck.
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum CueAt {
    /// Its first bar, if that's near the first sound.
    #[default]
    Bar,
    Sound,
    Start,
}

/// How the user likes the decks to work. The same names are in settings.ts.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Rules {
    pub cue_at: CueAt,
    /// A song starts as soon as it's on its deck.
    pub play_loaded: bool,
    /// A song that ends goes back to its cue.
    pub goes_back: bool,
    /// The cue button plays from the cue for as long as it's held.
    pub cue_holds: bool,
    /// How long a song takes to slow down when it's stopped, in seconds.
    pub brake: f64,
    /// Every song starts at its own speed.
    pub fresh_speed: bool,
    /// Sync matches the tempo, and leaves the beats alone.
    pub tempo_only: bool,
    /// Sync lines up the bars as well as the beats.
    pub bars: bool,
    /// Sync can go by half or double the tempo.
    pub half: bool,
    /// Whether key lock is on when the decks open.
    pub lock: bool,
    /// A hot cue that's pressed while the song is stopped carries on after it's let go.
    pub hot_plays: bool,
    /// What catches on the beat.
    pub hot_snap: bool,
    pub loop_snap: bool,
    pub ends_snap: bool,
    /// Where the low, middle and high parts meet, in Hz.
    pub low: f64,
    pub high: f64,
    /// The most a tone knob turns a part up, in decibels.
    pub boost: f32,
}

impl Default for Rules {
    fn default() -> Self {
        Self {
            cue_at: CueAt::Bar,
            play_loaded: false,
            goes_back: false,
            cue_holds: true,
            brake: 0.0,
            fresh_speed: true,
            tempo_only: false,
            bars: false,
            half: true,
            lock: true,
            hot_plays: false,
            hot_snap: true,
            loop_snap: true,
            ends_snap: true,
            low: LOW,
            high: HIGH,
            boost: 6.0,
        }
    }
}

/// One side of the mixer. Knobs go from -1 to 1 with 0 in the middle, and the fader from 0 to 1.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct Strip {
    pub gain: f32,
    /// Low, middle and high.
    pub eq: [f32; 3],
    /// Takes that part of the sound out altogether.
    pub kill: [bool; 3],
    pub fader: f32,
}

impl Default for Strip {
    fn default() -> Self {
        Self { gain: 0.0, eq: [0.0; 3], kill: [false; 3], fader: 1.0 }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
pub struct Mixer {
    pub strips: [Strip; 2],
    /// From 0 on the left to 1 on the right.
    pub cross: f32,
    /// The crossfader cuts at its ends instead of blending all the way across.
    pub sharp: bool,
}

impl Default for Mixer {
    fn default() -> Self {
        Self { strips: [Strip::default(); 2], cross: 0.5, sharp: false }
    }
}

impl Mixer {
    /// How much of each deck gets past its fader and the crossfader.
    pub fn levels(&self) -> [f32; 2] {
        let cross = self.cross.clamp(0.0, 1.0);
        let through = |away: f32| {
            if self.sharp { ((1.0 - away) / 0.06).min(1.0) } else { (away as f64 * FRAC_PI_2).cos().max(0.0) as f32 }
        };
        let fader = |side: usize| self.strips[side].fader.clamp(0.0, 1.0).powi(2);
        [through(cross) * fader(0), through(1.0 - cross) * fader(1)]
    }

    /// The deck that gets the song that's playing when the booth opens, which is the one that'll be heard.
    pub fn front(&self) -> usize {
        let [first, second] = self.levels();
        usize::from(second > first)
    }
}

impl Strip {
    /// How much of the low, middle and high to let through.
    fn parts(&self, boost: f32) -> [f32; 3] {
        std::array::from_fn(|i| {
            let knob = self.eq[i].clamp(-1.0, 1.0);
            match (self.kill[i], knob > 0.0) {
                (true, _) => 0.0,
                (_, true) => 10f32.powf(knob * boost.clamp(0.0, 12.0) / 20.0),
                _ => (1.0 + knob).powi(2),
            }
        })
    }

    fn loudness(&self) -> f32 {
        10f32.powf(self.gain.clamp(-1.0, 1.0) * 12.0 / 20.0)
    }
}

/// Something to do in the booth. Times are in seconds of the song.
pub enum Act {
    /// The decks take over from the timeline. The song that's playing carries on, on the first
    /// deck. `shift` turns a place in the timeline into a place in the song, in frames.
    Open(Option<Taken>),
    /// The timeline takes over again, from where this deck has got to.
    Close(Option<(usize, u32, Arc<Timeline>)>),
    /// Puts a song on a deck, stopped at its first bar.
    Load { side: usize, number: u32, song: Arc<Song> },
    /// The same song, with its beats found or corrected.
    Renew { side: usize, song: Arc<Song> },
    Play { side: usize, on: bool },
    /// The cue button went down or came up.
    Cue { side: usize, down: bool },
    Seek { side: usize, at: f64 },
    /// A hot cue went down, or came up. While the song is stopped it plays for as long as it's held.
    Hot { side: usize, to: Option<f64> },
    /// Goes round this many beats, or changes how long the loop is. With `None` the song carries on.
    Loop { side: usize, beats: Option<f64> },
    /// Marks where a loop starts, and where it ends. They catch on the beat if the song is playing.
    LoopIn { side: usize },
    LoopOut { side: usize },
    /// A hand on the record moves it here, or lets go.
    Hold { side: usize, to: Option<f64> },
    /// Goes this much faster while a nudge button is held, or 0 once it's let go.
    Nudge { side: usize, by: f64 },
    Speed { side: usize, speed: f64 },
    /// Changes of speed leave the notes alone.
    Lock { side: usize, on: bool },
    /// This deck keeps to the other one's beat.
    Sync(Option<usize>),
    Mix(Mixer),
    Rules(Rules),
}

pub struct Taken {
    pub number: u32,
    pub song: Arc<Song>,
    pub shift: i64,
}

/// A second-order filter for both sides of the sound.
#[derive(Clone, Copy, Default)]
struct Filter {
    b: [f64; 3],
    a: [f64; 2],
    z: [[f64; 2]; 2],
}

enum Kind {
    Under,
    Over,
    /// Lets everything through, but shifts it as much as the other two do together.
    All,
}

impl Filter {
    fn new(kind: Kind, hz: f64) -> Self {
        let w = TAU * hz / RATE;
        let (cos, alpha) = (w.cos(), w.sin() * FRAC_1_SQRT_2);
        let b = match kind {
            Kind::Under => [(1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0],
            Kind::Over => [(1.0 + cos) / 2.0, -1.0 - cos, (1.0 + cos) / 2.0],
            Kind::All => [1.0 - alpha, -2.0 * cos, 1.0 + alpha],
        };
        let a0 = 1.0 + alpha;
        Self { b: b.map(|b| b / a0), a: [-2.0 * cos / a0, (1.0 - alpha) / a0], z: [[0.0; 2]; 2] }
    }

    fn run(&mut self, frame: [f64; 2]) -> [f64; 2] {
        std::array::from_fn(|i| {
            let (x, z) = (frame[i], &mut self.z[i]);
            let y = self.b[0] * x + z[0];
            z[0] = self.b[1] * x - self.a[0] * y + z[1];
            z[1] = self.b[2] * x - self.a[1] * y;
            y
        })
    }
}

/// Splits the sound into three. Put back together unchanged, they sound just like it did.
#[derive(Clone)]
struct Split {
    low: [Filter; 2],
    rest: [Filter; 2],
    middle: [Filter; 2],
    high: [Filter; 2],
    /// Keeps the low part in step with the other two.
    level: Filter,
}

impl Default for Split {
    fn default() -> Self {
        Self::at(LOW, HIGH)
    }
}

impl Split {
    fn at(low: f64, high: f64) -> Self {
        let two = |kind: fn() -> Kind, hz| [Filter::new(kind(), hz), Filter::new(kind(), hz)];
        Self {
            low: two(|| Kind::Under, low),
            rest: two(|| Kind::Over, low),
            middle: two(|| Kind::Under, high),
            high: two(|| Kind::Over, high),
            level: Filter::new(Kind::All, high),
        }
    }
}

impl Split {
    fn run(&mut self, frame: Frame) -> [[f64; 2]; 3] {
        let frame = frame.map(f64::from);
        let both = |filters: &mut [Filter; 2], frame| {
            let once = filters[0].run(frame);
            filters[1].run(once)
        };
        let low = both(&mut self.low, frame);
        let rest = both(&mut self.rest, frame);
        [self.level.run(low), both(&mut self.middle, rest), both(&mut self.high, rest)]
    }
}

/// The loudness of a song's low, middle and high parts, from 0 to 255, `rate` times a second.
pub fn picture(frames: &[Frame], rate: usize) -> Vec<u8> {
    let mut split = Split::default();
    let mut picture = Vec::with_capacity(frames.len() / (SAMPLE_RATE as usize / rate) * 3 + 3);
    for part in frames.chunks(SAMPLE_RATE as usize / rate) {
        let mut peaks = [0.0f64; 3];
        for frame in part {
            for (peak, [l, r]) in peaks.iter_mut().zip(split.run(*frame)) {
                *peak = peak.max(l.abs()).max(r.abs());
            }
        }
        picture.extend(peaks.map(|p| (p * 255.0).min(255.0) as u8));
    }
    picture
}

/// One deck.
struct Live {
    song: Option<Arc<Song>>,
    number: u32,
    /// What's heard now, in frames of the song.
    at: f64,
    cue: f64,
    playing: bool,
    /// It only plays for as long as the cue button, or a hot cue, is held. Then it goes back here.
    trying: bool,
    back: f64,
    /// Where a loop starts, until it has an end.
    mark: Option<f64>,
    /// The loop it's going round.
    round: Option<(f64, f64)>,
    /// What the tempo slider says.
    speed: f64,
    nudge: f64,
    /// A little faster or slower than that, to keep to the other deck's beat.
    bend: f64,
    /// The speed it's really going, on its way to what it should be.
    rate: f64,
    lock: bool,
    /// How much speed it loses each frame on its way to a stop, or 0.
    brake: f64,
    /// Where a hand is moving the record to, and how fast it's going.
    hold: Option<f64>,
    slide: f64,
    stretch: Stretch,
    stretching: bool,
    /// The next frame of the song that the stretcher needs.
    fed: i64,
    /// What would have been heard next, fading out under the new sound.
    tail: [Frame; FADE],
    tail_at: usize,
    split: Split,
    parts: [f32; 3],
    loud: f32,
    quiet_for: usize,
    /// The loudest since it was last asked, before the faders.
    peak: f32,
}

impl Default for Live {
    fn default() -> Self {
        Self {
            song: None,
            number: 0,
            at: 0.0,
            cue: 0.0,
            playing: false,
            trying: false,
            back: 0.0,
            mark: None,
            round: None,
            speed: 1.0,
            nudge: 0.0,
            bend: 1.0,
            rate: 1.0,
            lock: true,
            brake: 0.0,
            hold: None,
            slide: 0.0,
            stretch: Stretch::preset_default(2, SAMPLE_RATE),
            stretching: false,
            fed: 0,
            tail: [[0.0; 2]; FADE],
            tail_at: FADE,
            split: Split::default(),
            parts: [1.0; 3],
            loud: 1.0,
            quiet_for: usize::MAX,
            peak: 0.0,
        }
    }
}

/// The sound between two frames, on a smooth curve through the four around it.
fn between(frames: &[Frame], at: f64) -> Frame {
    let before = at.floor();
    let t = (at - before) as f32;
    let get = |i: i64| usize::try_from(before as i64 + i).ok().and_then(|i| frames.get(i)).copied().unwrap_or_default();
    if t == 0.0 {
        return get(0);
    }
    let [a, b, c, d] = [get(-1), get(0), get(1), get(2)];
    std::array::from_fn(|i| {
        let (a, b, c, d) = (a[i], b[i], c[i], d[i]);
        let one = (c - a) * 0.5;
        let two = a - 2.5 * b + 2.0 * c - 0.5 * d;
        let three = (d - a) * 0.5 + (b - c) * 1.5;
        ((three * t + two) * t + one) * t + b
    })
}

impl Live {
    fn sounding(&self) -> bool {
        self.song.is_some() && (self.playing || self.hold.is_some()) || self.tail_at < FADE
    }

    /// The speed it should be going.
    fn wanted(&self) -> f64 {
        (self.speed * self.bend * (1.0 + self.nudge)).clamp(SPEEDS.0, SPEEDS.1)
    }

    fn end(&self) -> f64 {
        self.song.as_ref().map_or(0.0, |s| s.frames.len() as f64)
    }

    fn within(&self, at: f64) -> f64 {
        at.clamp(-BEFORE * RATE, self.end())
    }

    fn beats(&self) -> Option<&Beats> {
        self.song.as_ref()?.beats.as_ref()
    }

    /// This place, or the beat nearest to it if the song is playing.
    fn on_beat(&self, snap: bool) -> f64 {
        match self.beats().filter(|_| snap && self.playing && self.hold.is_none()) {
            Some(b) => b.at(b.position(self.at / RATE).round()) * RATE,
            None => self.at,
        }
    }

    /// Goes round between two places from now on. If it's past the end it goes back in, keeping time.
    fn circle(&mut self, start: f64, end: f64) {
        let start = self.within(start);
        if end > self.end() || end - start < SHORTEST * RATE {
            return;
        }
        (self.mark, self.round) = (None, Some((start, end)));
        if self.at >= end {
            self.change(|live| live.at = start + (live.at - start) % (end - start));
        }
    }

    /// A jump to somewhere outside the loop leaves it.
    fn jumped(&mut self) {
        if self.round.is_some_and(|(start, end)| !(start - LEAD * SPEEDS.1..end).contains(&self.at)) {
            self.round = None;
        }
    }

    /// Going round doesn't move it off the beat.
    fn keeps_time(&self) -> bool {
        let (Some((start, end)), Some(b)) = (self.round, self.beats()) else { return true };
        let count = b.position(end / RATE) - b.position(start / RATE);
        count > 0.5 && (count - count.round()).abs() < 0.03
    }

    /// Makes a change that would click, fading from what would have been heard to what is now.
    fn change(&mut self, change: impl FnOnce(&mut Self)) {
        let at = self.at;
        let mut tail = [[0.0; 2]; FADE];
        for part in tail.chunks_mut(CHUNK) {
            self.next(part);
        }
        (self.at, self.tail, self.tail_at) = (at, tail, 0);
        change(self);
        self.at = self.within(self.at);
        self.stretching = self.should_stretch();
        if self.stretching {
            self.prime();
        }
    }

    /// Keeping the notes the same needs the stretcher, but only if they'd change, and it answers
    /// too late to follow a hand.
    fn should_stretch(&self) -> bool {
        self.lock && self.brake == 0.0 && self.playing && self.hold.is_none() && self.rate != 1.0
    }

    /// Fills the stretcher, so that the next thing out of it is what belongs at `at`.
    fn prime(&mut self) {
        let Some(song) = self.song.clone() else { return };
        const BACK: usize = 6656; // all that it looks back over
        let late = self.stretch.output_latency();
        let from = self.at.round() as i64 + self.stretch.input_latency() as i64;
        let mut input = [[0.0f32; 2]; BACK];
        read(&song.frames, from - BACK as i64, &mut input);
        self.stretch.reset();
        self.stretch.seek(input.as_flattened(), self.rate);
        self.fed = from;
        let at = self.at;
        self.at -= late as f64 * self.rate;
        let mut unheard = [[0.0; 2]; CHUNK];
        let first = late % CHUNK;
        self.stretched(&song.frames, &mut unheard[..first]);
        for _ in 0..late / CHUNK {
            self.stretched(&song.frames, &mut unheard);
        }
        self.at = at;
    }

    fn stretched(&mut self, frames: &[Frame], out: &mut [Frame]) {
        if out.is_empty() {
            return;
        }
        self.at += self.rate * out.len() as f64;
        let until = self.at + self.stretch.input_latency() as f64 + self.stretch.output_latency() as f64 * self.rate;
        let mut input = [[0.0f32; 2]; CHUNK * 8];
        let count = (until.round() as i64 - self.fed).clamp(0, input.len() as i64) as usize;
        read(frames, self.fed, &mut input[..count]);
        self.fed += count as i64;
        self.stretch.process(input[..count].as_flattened(), out.as_flattened_mut());
    }

    /// The next of the song, with nothing done to it. `out` is a chunk or less.
    fn next(&mut self, out: &mut [Frame]) {
        out.fill([0.0; 2]);
        if let Some(song) = self.song.take() {
            if let Some(to) = self.hold {
                const PULL: f64 = 1.0 / (0.016 * RATE);
                for frame in out.iter_mut() {
                    let want = ((to - self.at) * PULL).clamp(-FASTEST, FASTEST);
                    self.slide += (want - self.slide) * PULL * 4.0;
                    // As with a real record, there's no sound unless it moves.
                    let loud = (self.slide.abs() * 8.0).min(1.0) as f32;
                    *frame = between(&song.frames, self.at).map(|s| s * loud);
                    self.at += self.slide;
                }
                self.at = self.at.clamp(-BEFORE * RATE, song.frames.len() as f64);
            } else if self.playing && self.stretching {
                self.stretched(&song.frames, out);
            } else if self.playing {
                for frame in out.iter_mut() {
                    *frame = between(&song.frames, self.at);
                    self.at += self.rate;
                }
            }
            self.song = Some(song);
        }
        for (frame, tail) in out.iter_mut().zip(&self.tail[self.tail_at..]) {
            self.tail_at += 1;
            let new = self.tail_at as f32 / FADE as f32;
            *frame = std::array::from_fn(|i| frame[i] * new + tail[i] * (1.0 - new));
        }
    }

    /// The next of the song, through its side of the mixer.
    fn through(&mut self, strip: &Strip, level: f32, rules: &Rules, out: &mut [Frame]) {
        if self.sounding() {
            self.quiet_for = 0;
        } else {
            self.quiet_for = self.quiet_for.saturating_add(out.len());
        }
        let (parts, loud) = (strip.parts(rules.boost), strip.loudness() * level);
        if self.quiet_for > SAMPLE_RATE as usize {
            // Nothing is left ringing.
            if self.quiet_for < usize::MAX {
                (self.split, self.parts, self.loud, self.quiet_for) = (Split::at(rules.low, rules.high), parts, loud, usize::MAX);
            }
            return out.fill([0.0; 2]);
        }
        let want = self.wanted();
        self.rate = if self.brake > 0.0 { (self.rate - self.brake * out.len() as f64).max(0.0) } else if (want - self.rate).abs() < 2e-5 { want } else { self.rate + (want - self.rate) * 0.3 };
        if let Some((start, end)) = self.round.filter(|_| self.playing && self.hold.is_none()) {
            let past = self.at - (end - LEAD * self.rate);
            if past >= 0.0 {
                let long = end - start;
                self.change(|live| live.at -= ((past / long).floor() + 1.0) * long);
            }
        }
        if self.playing && self.at >= self.end() && self.hold.is_none() {
            self.change(|live| {
                live.stop();
                if rules.goes_back {
                    live.at = live.cue;
                }
            });
        } else if self.brake > 0.0 && self.rate < 0.02 && self.hold.is_none() {
            self.change(|live| live.stop());
        } else if self.should_stretch() != self.stretching {
            self.change(|_| {});
        }
        self.next(out);
        let gain = strip.loudness();
        for frame in out {
            let split = self.split.run(*frame);
            self.loud += (loud - self.loud) * FOLLOW;
            for (now, want) in self.parts.iter_mut().zip(parts) {
                *now += (want - *now) * FOLLOW;
            }
            let sound: Frame = std::array::from_fn(|i| (0..3).map(|p| split[p][i] as f32 * self.parts[p]).sum());
            self.peak = self.peak.max(sound[0].abs().max(sound[1].abs()) * gain);
            *frame = sound.map(|s| s * self.loud);
        }
    }

    fn stop(&mut self) {
        (self.playing, self.trying, self.brake) = (false, false, 0.0);
    }

    fn load(&mut self, number: u32, song: Arc<Song>, cue_at: CueAt) {
        self.stop();
        (self.number, self.hold, self.nudge) = (number, None, 0.0);
        (self.mark, self.round) = (None, None);
        let bar = song.beats.as_ref().and_then(|b| {
            let bars = b.times.iter().zip(&b.is_bar).filter(|(_, bar)| **bar).map(|(t, _)| *t);
            bars.into_iter().find(|t| *t >= song.starts - 0.1)
        });
        let first = match cue_at {
            CueAt::Bar => bar.filter(|t| *t < song.starts + 8.0).unwrap_or(song.starts),
            CueAt::Sound => song.starts,
            CueAt::Start => 0.0,
        };
        self.song = Some(song);
        self.cue = first * RATE;
        self.at = self.cue;
    }
}

/// How many beats into a bar this is, if the bar has four.
fn in_four(beats: &Beats, at: f64) -> Option<f64> {
    let beat = usize::try_from(at.floor() as i64).ok()?;
    let first = (0..=beat).rev().take(8).find(|i| beats.is_bar.get(*i) == Some(&true))?;
    let next = (beat + 1..).take(8).find(|i| beats.is_bar.get(*i) == Some(&true))?;
    (next - first == 4).then(|| at - first as f64)
}

/// Copies part of a song, which may be past either end of it.
fn read(frames: &[Frame], from: i64, out: &mut [Frame]) {
    for (i, frame) in out.iter_mut().enumerate() {
        *frame = usize::try_from(from + i as i64).ok().and_then(|i| frames.get(i)).copied().unwrap_or_default();
    }
}

/// What the screen shows of a deck.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Shown {
    pub number: u32,
    /// In frames.
    pub at: f64,
    pub cue: f64,
    /// How fast it's going, and what the tempo slider should say.
    pub rate: f64,
    pub speed: f64,
    pub playing: bool,
    pub synced: bool,
    /// Its notes stay the same whatever its speed.
    pub locked: bool,
    /// The ends of its loop. With only the first, it isn't going round yet.
    pub from: Option<f64>,
    pub to: Option<f64>,
}

#[derive(Default)]
pub struct Booth {
    pub open: bool,
    sides: [Live; 2],
    mixer: Mixer,
    rules: Rules,
    /// The deck that keeps to the other one's beat, and how far off it the user has nudged it.
    sync: Option<usize>,
    offset: f64,
}

impl Booth {
    /// Whether anything is moving.
    pub fn playing(&self) -> bool {
        self.sides.iter().any(|s| s.song.is_some() && (s.playing || s.hold.is_some()))
    }

    pub fn sounding(&self) -> bool {
        self.sides.iter().any(Live::sounding)
    }

    pub fn show(&self, side: usize) -> Shown {
        let s = &self.sides[side];
        let still = s.hold.is_some() || !s.playing;
        Shown { number: s.number, at: s.at, cue: s.cue, rate: if still { 0.0 } else { s.rate }, speed: s.speed, playing: s.playing && !s.trying && s.brake == 0.0, synced: self.sync == Some(side), locked: s.lock, from: s.round.map(|r| r.0).or(s.mark), to: s.round.map(|r| r.1) }
    }

    /// The loudest each deck has been since this was last asked.
    pub fn peak(&mut self, side: usize) -> f32 {
        std::mem::take(&mut self.sides[side].peak)
    }

    /// Stops both decks.
    pub fn hush(&mut self) {
        for side in &mut self.sides {
            if side.sounding() {
                side.change(|live| (live.stop(), live.hold = None).1);
            }
        }
    }

    /// Takes over with a song that's playing already, at `at` frames.
    pub fn take(&mut self, taken: Option<(u32, Arc<Song>, f64)>, playing: bool) {
        self.open = true;
        if let Some((number, song, at)) = taken {
            let on = self.mixer.front();
            let side = &mut self.sides[on];
            side.load(number, song, self.rules.cue_at);
            (side.speed, side.rate, side.at) = (1.0, 1.0, side.within(at));
            // It has to be heard straight away, so it doesn't glide from where its fader was.
            (side.parts, side.loud, side.quiet_for) = (self.mixer.strips[on].parts(self.rules.boost), self.mixer.levels()[on] * self.mixer.strips[on].loudness(), 0);
            side.change(|live| live.playing = playing);
        }
    }

    /// Hands over to the timeline, and says where a deck had got to and whether it was playing.
    pub fn leave(&mut self, side: usize) -> (f64, bool) {
        let was = (self.sides[side].at, self.sides[side].playing && self.sides[side].brake == 0.0);
        self.hush();
        self.open = false;
        self.sync = None;
        for side in &mut self.sides {
            (side.song, side.number, side.mark, side.round) = (None, 0, None, None);
        }
        was
    }

    pub fn obey(&mut self, act: Act) {
        let rules = self.rules;
        match act {
            Act::Open(_) | Act::Close(_) => {} // the deck sees to these
            Act::Load { side, number, song } => {
                let synced = self.sync == Some(side);
                self.sides[side].change(|live| {
                    live.load(number, song, rules.cue_at);
                    if !synced && rules.fresh_speed {
                        (live.speed, live.rate) = (1.0, 1.0);
                    }
                });
                self.offset = 0.0;
            }
            Act::Renew { side, song } => self.sides[side].song = Some(song),
            Act::Play { side, on } => {
                let live = &mut self.sides[side];
                if live.song.is_none() || live.at >= live.end() {
                    return;
                }
                if on && live.brake > 0.0 {
                    live.brake = 0.0; // it picks up speed again
                } else if !on && live.playing && !live.trying && live.brake == 0.0 && live.hold.is_none() && rules.brake > 0.0 {
                    live.brake = live.rate / (rules.brake * RATE);
                } else if on && live.trying {
                    live.trying = false; // it carries on after the cue button is let go
                } else if on != live.playing {
                    live.change(|live| {
                        live.stop();
                        (live.playing, live.rate) = (on, live.wanted());
                    });
                }
            }
            Act::Cue { side, down } => {
                let live = &mut self.sides[side];
                if live.song.is_none() {
                    return;
                }
                let there = (live.at - live.cue).abs() < 0.005 * RATE;
                match (down, live.playing) {
                    (true, true) if !live.trying => live.change(|live| (live.stop(), live.at = live.cue).1),
                    (true, false) if there && !rules.cue_holds => {}
                    (true, false) if there => live.change(|live| (live.at, live.back, live.rate, live.playing, live.trying) = (live.cue, live.cue, live.wanted(), true, true)),
                    (true, false) => live.cue = live.at,
                    (false, _) if live.trying => live.change(|live| (live.stop(), live.at = live.back).1),
                    _ => {}
                }
                live.jumped();
            }
            Act::Hot { side, to } => {
                let live = &mut self.sides[side];
                if live.song.is_none() {
                    return;
                }
                match to.map(|to| live.within(to * RATE)) {
                    Some(to) if live.playing && !live.trying => live.change(|live| live.at = to),
                    Some(to) => live.change(|live| (live.at, live.back, live.rate, live.playing, live.trying) = (to, to, live.wanted(), true, !rules.hot_plays)),
                    None if live.trying => live.change(|live| (live.stop(), live.at = live.back).1),
                    None => {}
                }
                live.jumped();
            }
            Act::Loop { side, beats: None } => (self.sides[side].mark, self.sides[side].round) = (None, None),
            Act::Loop { side, beats: Some(count) } => {
                let live = &mut self.sides[side];
                let Some(b) = live.beats() else { return };
                // Short ones can start between beats.
                let step = count.min(1.0);
                let here = b.position(live.at / RATE);
                let start = live.round.map_or_else(|| if rules.loop_snap { (here / step).round() * step } else { here }, |(start, _)| b.position(start / RATE));
                let (start, end) = (b.at(start) * RATE, b.at(start + count) * RATE);
                live.circle(start, end);
            }
            Act::LoopIn { side } => {
                let live = &mut self.sides[side];
                (live.mark, live.round) = (live.song.is_some().then(|| live.on_beat(rules.ends_snap)), None);
            }
            Act::LoopOut { side } => {
                let live = &mut self.sides[side];
                let Some(start) = live.round.map(|r| r.0).or(live.mark).filter(|start| live.at > start - 0.5 * RATE) else { return };
                let mut end = live.on_beat(rules.ends_snap);
                if let Some(b) = live.beats().filter(|_| rules.ends_snap && live.playing && end - start < SHORTEST * RATE) {
                    end = b.at(b.position(start / RATE) + 1.0) * RATE; // both went to the same beat
                }
                live.circle(start, end);
            }
            Act::Seek { side, at } => {
                self.sides[side].change(|live| live.at = at * RATE);
                self.sides[side].jumped();
            }
            Act::Hold { side, to } => {
                let live = &mut self.sides[side];
                let to = to.map(|to| live.within(to * RATE));
                if to.is_some() == live.hold.is_some() {
                    live.hold = to;
                } else {
                    live.change(|live| {
                        live.slide = if live.playing { live.rate } else { 0.0 };
                        // The hand may be a moment ahead of the sound, and it's the hand that's right.
                        if let Some(there) = std::mem::replace(&mut live.hold, to) {
                            live.at = there;
                        }
                    });
                    if to.is_none() {
                        live.jumped();
                    }
                }
            }
            Act::Nudge { side, by } => {
                let was = std::mem::replace(&mut self.sides[side].nudge, by.clamp(-0.3, 0.3));
                if by == 0.0 && was != 0.0 {
                    // It was put there by ear, so that's where it stays.
                    if let Some((_, away, _)) = self.sync.and_then(|side| self.apart(side)) {
                        self.offset += away;
                    }
                }
            }
            Act::Speed { side, speed } => {
                self.sides[side].speed = speed.clamp(SPEEDS.0, SPEEDS.1);
                if self.sync == Some(side) {
                    self.sync = None;
                }
            }
            Act::Lock { side, on } => self.sides[side].lock = on,
            Act::Sync(side) => {
                self.sync = side;
                self.offset = 0.0;
            }
            Act::Mix(mixer) => self.mixer = mixer,
            Act::Rules(new) => {
                for live in &mut self.sides {
                    if new.lock != rules.lock {
                        live.lock = new.lock;
                    }
                    if (new.low, new.high) != (rules.low, rules.high) {
                        live.split = Split::at(new.low, new.high);
                    }
                }
                self.rules = new;
            }
        }
    }

    /// How the deck that keeps to the other's beat is doing: how many of its beats go to one of
    /// the other's, how far off it is in beats, and how long one of its beats is, in frames.
    fn apart(&self, side: usize) -> Option<(f64, f64, f64)> {
        let (mine, other) = (&self.sides[side], &self.sides[1 - side]);
        let (a, b) = (other.beats()?, mine.beats()?);
        // Half or double time, if that's nearer.
        let near = |k: &f64| (k * other.speed * a.bpm / b.bpm).log2().abs();
        let k = [1.0, 0.5, 2.0].into_iter().take(if self.rules.half { 3 } else { 1 }).min_by(|x, y| near(x).total_cmp(&near(y)))?;
        let there = a.position(other.at / RATE) * k;
        let here = b.position(mine.at / RATE);
        let unit = k.min(1.0);
        let (mut away, mut unit) = (here - there - self.offset, unit);
        if let Some((first, other)) = in_four(b, here).zip(in_four(a, a.position(other.at / RATE))).filter(|_| self.rules.bars && k == 1.0) {
            (away, unit) = (first - other - self.offset, 4.0);
        }
        Some((k, away - (away / unit).round() * unit, b.gap(here) * RATE))
    }

    /// Keeps one deck to the other one's beat.
    fn follow(&mut self) {
        for live in &mut self.sides {
            live.bend = 1.0;
        }
        let Some(side) = self.sync else { return };
        let Some((k, away, beat)) = self.apart(side) else { return };
        let (other, mine) = (&self.sides[1 - side], &self.sides[side]);
        let (Some(a), Some(b)) = (other.beats(), mine.beats()) else { return };
        // A deck that's playing doesn't change for one that isn't.
        if mine.playing && !other.playing {
            return;
        }
        let steady = (k * other.speed * a.bpm / b.bpm).clamp(SPEEDS.0, SPEEDS.1);
        let free = |s: &Live| s.playing && s.brake == 0.0 && s.hold.is_none() && s.nudge == 0.0;
        // A loop of part of a beat can't stay in step, so it's put back once it's over.
        if self.rules.tempo_only || !(free(other) && free(mine) && other.keeps_time() && mine.keeps_time()) {
            self.sides[side].speed = steady;
            return;
        }
        // Real songs drift, so it goes by the beats around here, and leans towards them.
        let there = a.position(other.at / RATE);
        let local = k * other.rate * (beat / RATE) / a.gap(there);
        let lean = (-away * beat / (0.4 * RATE)).clamp(-0.015, 0.015);
        let drift = Some(local / steady).filter(|d| (d - 1.0).abs() < 0.1).unwrap_or(1.0);
        let live = &mut self.sides[side];
        (live.speed, live.bend) = (steady, drift * (1.0 + lean));
        let to = match (live.at - away * beat, live.round) {
            (to, Some((start, end))) if !(start - beat..end).contains(&to) => start + (to - start).rem_euclid(end - start),
            (to, _) => to,
        };
        if away.abs() > 0.06 && to == live.within(to) {
            live.rate = live.wanted();
            live.change(|live| live.at = to);
        }
    }

    /// The next of both decks, mixed. `out` is a chunk or less.
    pub fn next(&mut self, out: &mut [Frame]) {
        self.follow();
        out.fill([0.0; 2]);
        let levels = self.mixer.levels();
        for (side, live) in self.sides.iter_mut().enumerate() {
            let mut part = [[0.0; 2]; CHUNK];
            let part = &mut part[..out.len()];
            live.through(&self.mixer.strips[side], levels[side], &self.rules, part);
            for (sum, frame) in out.iter_mut().zip(part) {
                *sum = [sum[0] + frame[0], sum[1] + frame[1]];
            }
        }
    }
}
