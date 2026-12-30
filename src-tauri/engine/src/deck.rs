//! Plays timelines one after another without a gap. The sound card's thread runs this,
//! so nothing here may wait for anything else.

use std::sync::{
    atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::Relaxed},
    mpsc::{channel, Receiver, Sender},
    Arc,
};

use crate::{
    booth::{Act, Booth, Shown, Taken, BEFORE, CHUNK},
    cable::{Pipe, Taps, PIPES},
    console::ENDS,
    eq::{self, Eq, Limiter},
    grab::Grabber,
    heard::Heard,
    mix::Timeline,
    pads::{Hit, Pads, SLOTS},
    rack::{Change, Rack},
    score::{Player, Turn},
    Frame, SAMPLE_RATE,
};

/// What the rest of the app can see and change while the sound thread runs.
pub struct Controls {
    /// The timeline's number in the top 24 bits, then the position in frames. They sit
    /// together so they can never be read out of step.
    place: AtomicU64,
    /// The last swap that came too late to use.
    refused: AtomicU32,
    pub playing: AtomicBool,
    /// The timeline ran out.
    pub ended: AtomicBool,
    volume: AtomicU32,
    eq: [AtomicU32; eq::BANDS.len()],
    /// The latest sound, before the volume is applied.
    heard: Heard,
    /// The last two minutes of it, or of what Windows is playing while that's listened to.
    pub grabber: Grabber,
    /// Windows' sound is being listened to, so that's what is kept.
    pub outside: AtomicBool,
    /// Samples are playing.
    pub sampling: AtomicBool,
    /// Samples may be played soon, so the sound device is kept ready.
    pub ready: AtomicBool,
    pads: [AtomicU32; SLOTS],
    studio: AtomicU32,
    /// `Beat::run` and `Beat::clock` for what's heard of the studio.
    runs: [AtomicU64; 2],
    /// How loud the studio's two buses and its master are, on the left and the right.
    meters: [[AtomicU32; 2]; ENDS],
    /// The studio's master has been too loud since the light was last put out.
    pub clipped: AtomicBool,
    /// The decks are being worked by hand.
    pub booth: AtomicBool,
    sides: [Side; 2],
    /// Sound from other apps, on its way through the equaliser and the volume.
    pub pipes: [Pipe; PIPES],
    /// The user's plugins are wanted.
    pub effects: AtomicBool,
    /// How many frames the sound device asked for last.
    pub asked: AtomicU32,
}

/// What's shown of one of those decks.
#[derive(Default)]
struct Side {
    /// The song's number and its place, as for `place`, but counted from a little before the song.
    place: AtomicU64,
    cue: AtomicU64,
    rate: AtomicU64,
    speed: AtomicU64,
    /// The ends of its loop, also counted from a little before the song, or 0 for none.
    ends: [AtomicU64; 2],
    playing: AtomicBool,
    synced: AtomicBool,
    locked: AtomicBool,
    peak: AtomicU32,
}

impl Default for Controls {
    fn default() -> Self {
        Self {
            place: AtomicU64::new(0),
            refused: AtomicU32::new(0),
            playing: AtomicBool::new(false),
            ended: AtomicBool::new(false),
            volume: AtomicU32::new(0.8f32.to_bits()),
            eq: [const { AtomicU32::new(0) }; eq::BANDS.len()],
            heard: Heard::default(),
            grabber: Grabber::default(),
            outside: AtomicBool::new(false),
            sampling: AtomicBool::new(false),
            ready: AtomicBool::new(false),
            pads: Default::default(),
            studio: AtomicU32::new(0),
            runs: Default::default(),
            meters: std::array::from_fn(|_| Default::default()),
            clipped: AtomicBool::new(false),
            booth: AtomicBool::new(false),
            sides: Default::default(),
            pipes: Default::default(),
            effects: AtomicBool::new(false),
            asked: AtomicU32::new(0),
        }
    }
}

const POSITION_BITS: u32 = 40;

impl Controls {
    /// The number of the timeline that's playing, and the position in it, in frames.
    pub fn place(&self) -> (u32, usize) {
        let place = self.place.load(Relaxed);
        ((place >> POSITION_BITS) as u32, (place & ((1 << POSITION_BITS) - 1)) as usize)
    }

    pub fn refused(&self) -> u32 {
        self.refused.load(Relaxed)
    }

    /// The sound that's playing now, for drawing. It isn't affected by the volume.
    pub fn heard(&self) -> Vec<u8> {
        if self.playing.load(Relaxed) || self.sampling.load(Relaxed) || self.piping() { self.heard.bytes() } else { Heard::silence() }
    }

    /// Another app's sound is coming through.
    pub fn piping(&self) -> bool {
        self.pipes.iter().any(|p| p.open.load(Relaxed))
    }

    /// Where each slot of the sampler has got to, as `Pads::places` says it.
    pub fn pads(&self) -> [u32; SLOTS] {
        std::array::from_fn(|i| self.pads[i].load(Relaxed))
    }

    /// Where the studio has got to, as `Player::place` says it.
    pub fn studio(&self) -> u32 {
        self.studio.load(Relaxed)
    }

    /// The beat that's heard of it, which goes on while there's still sound after it stops, and the seconds there have
    /// been any. Both stand still while it's silent.
    pub fn runs(&self) -> [f64; 2] {
        self.runs.each_ref().map(|r| f64::from_bits(r.load(Relaxed)))
    }

    /// How loud the studio's two buses and its master are. They fall by themselves. What the tracks are is in the
    /// `Levels` of the room they play in, as there can be any number of them.
    pub fn meters(&self) -> [Frame; ENDS] {
        std::array::from_fn(|i| std::array::from_fn(|side| f32::from_bits(self.meters[i][side].load(Relaxed))))
    }

    /// What one of the decks worked by hand is doing.
    pub fn side(&self, side: usize) -> Shown {
        let s = &self.sides[side];
        let place = s.place.load(Relaxed);
        let number = (place >> POSITION_BITS) as u32;
        let real = |of: &AtomicU64| f64::from_bits(of.load(Relaxed));
        let at = (place & ((1 << POSITION_BITS) - 1)) as f64 - BEFORE * SAMPLE_RATE as f64;
        let end = |i: usize| Some(real(&s.ends[i])).filter(|e| *e != 0.0).map(|e| e - BEFORE * SAMPLE_RATE as f64);
        Shown { number, at, from: end(0), to: end(1), cue: real(&s.cue), rate: real(&s.rate), speed: real(&s.speed), playing: s.playing.load(Relaxed), synced: s.synced.load(Relaxed), locked: s.locked.load(Relaxed) }
    }

    /// The loudest that deck has been since this was last asked.
    pub fn peak(&self, side: usize) -> f32 {
        f32::from_bits(self.sides[side].peak.swap(0, Relaxed))
    }

    pub fn set_volume(&self, volume: f32) {
        self.volume.store(volume.clamp(0.0, 1.0).to_bits(), Relaxed);
    }

    /// Uses the five bands, or the eighteen if there are any.
    pub fn set_eq(&self, few: &[f32; eq::FEW], many: Option<&[f32; eq::MANY]>) {
        for (band, gain) in self.eq.iter().zip(eq::gains(few, many)) {
            band.store(gain.to_bits(), Relaxed);
        }
    }
}

pub enum Command {
    /// Stop what's playing and play this from a position.
    Start { number: u32, timeline: Arc<Timeline>, at: usize },
    /// Carry on with exactly the same sound, but from another timeline. `shift` turns a
    /// position in timeline `from` into a position in this one.
    Swap { number: u32, timeline: Arc<Timeline>, from: u32, shift: i64 },
    /// Move within timeline `on`.
    Seek { on: u32, at: usize },
    /// Something for the sampler's pads.
    Pads(Hit),
    /// Something for the studio.
    Studio(Turn),
    /// Something for the decks worked by hand.
    Booth(Act),
    /// Other plugins, or none.
    Effects(Change),
}

struct Jump {
    /// `None` stays on the same timeline.
    to: Option<(u32, Arc<Timeline>)>,
    at: usize,
}

/// A swap has to land at least this many frames before the next mix starts.
const GUARD: usize = 512;
/// Fades of about 5 ms hide the click when the sound stops, starts or jumps.
const FOLLOW: f32 = 1.0 / (0.005 * SAMPLE_RATE as f32);

pub struct Deck {
    controls: Arc<Controls>,
    commands: Receiver<Command>,
    /// Finished timelines go back to be freed elsewhere, since freeing one takes time.
    finished: Sender<Arc<Timeline>>,
    timeline: Option<Arc<Timeline>>,
    number: u32,
    at: usize,
    jump: Option<Jump>,
    gain: f32,
    volume: f32,
    eq: Eq,
    limiter: Limiter,
    quiet_for: usize,
    pads: Pads,
    studio: Player,
    /// The music was playing the last time it looked.
    playing: bool,
    /// Keeps a sample that's being listened to from distorting.
    listening: Limiter,
    booth: Booth,
    taps: Taps,
    rack: Rack,
    /// What a grab takes, which is without the equaliser unless the plugins are on.
    kept: Frame,
    plain: Limiter,
    /// How much of that comes from after the plugins, from 0 to 1.
    after: f32,
}

/// The deck, and the ends the rest of the app keeps.
pub fn deck() -> (Deck, Arc<Controls>, Sender<Command>, Receiver<Arc<Timeline>>) {
    let controls = Arc::new(Controls::default());
    let (send, commands) = channel();
    let (finished, returned) = channel();
    let deck = Deck {
        controls: controls.clone(),
        commands,
        finished,
        timeline: None,
        number: 0,
        at: 0,
        jump: None,
        gain: 0.0,
        volume: 0.0,
        eq: Eq::default(),
        limiter: Limiter::default(),
        quiet_for: 0,
        pads: Pads::default(),
        studio: Player::default(),
        playing: false,
        listening: Limiter::default(),
        booth: Booth::default(),
        taps: Taps::default(),
        rack: Rack::default(),
        kept: [0.0; 2],
        plain: Limiter::default(),
        after: 0.0,
    };
    (deck, controls, send, returned)
}

impl Deck {
    /// Fills `out` with the next sound. Give it an empty slice to only take commands.
    pub fn render(&mut self, out: &mut [Frame]) {
        while let Ok(command) = self.commands.try_recv() {
            self.obey(command);
        }
        let c = self.controls.clone();
        // The studio gives way when the music starts.
        let playing = c.playing.load(Relaxed);
        if playing && !self.playing {
            self.studio.obey(Turn::Stop);
        }
        self.playing = playing;
        let volume = f32::from_bits(c.volume.load(Relaxed));
        self.taps.ready(&c.pipes, out.len());
        if !out.is_empty() {
            c.asked.store(out.len() as u32, Relaxed);
        }
        // Small steps, so the equaliser and volume glide instead of jumping.
        for part in out.chunks_mut(CHUNK) {
            let mut booth = [[0.0; 2]; CHUNK];
            self.booth.next(&mut booth[..part.len()]);
            self.taps.add(&c.pipes, &mut booth[..part.len()]);
            self.eq.follow(std::array::from_fn(|i| f32::from_bits(c.eq[i].load(Relaxed))));
            for (frame, booth) in part.iter_mut().zip(booth) {
                self.volume += (volume - self.volume) * FOLLOW;
                let place = (self.gain > 0.0).then_some((self.number, self.at));
                let (pads, listening) = self.pads.next(place);
                let studio = self.studio.next();
                let click = self.studio.click();
                let sound = self.next(&c, booth, [pads[0] + studio[0], pads[1] + studio[1]]);
                if !c.outside.load(Relaxed) {
                    // A sample that's only being listened to isn't kept, or it would push out what was playing.
                    c.grabber.hear(self.kept);
                }
                let extra = if self.quiet_for <= SAMPLE_RATE as usize { self.listening.run(listening) } else { [0.0; 2] };
                let both = [sound[0] + extra[0], sound[1] + extra[1]];
                c.heard.hear(both);
                // The metronome isn't part of the music, so it isn't grabbed and the visuals don't move to it.
                *frame = both.map(|s| ((s + click) * self.volume).clamp(-1.0, 1.0));
            }
        }
        if out.is_empty() && self.gain == 0.0 {
            self.land();
        }
        if out.is_empty() {
            self.rack.land();
        }
        self.show();
    }

    /// There's nothing to play samples through.
    pub fn stop_samples(&mut self) {
        self.pads.hush();
        self.studio.hush();
        self.booth.hush();
    }

    /// The sound device vanished, so there's nothing to fade out. Call before `render`.
    pub fn hush(&mut self) {
        self.gain = 0.0;
    }

    fn sampling(&self) -> bool {
        self.pads.active() || self.studio.sounding()
    }

    /// `booth` is music too, with any from other apps, and `pads` is added to the music.
    fn next(&mut self, c: &Controls, booth: Frame, pads: Frame) -> Frame {
        let wanted = !self.booth.open && self.timeline.is_some() && self.jump.is_none() && c.playing.load(Relaxed);
        self.gain += (wanted as u8 as f32 - self.gain) * FOLLOW;
        let mut frame = [0.0; 2];
        if !wanted && self.gain < 1e-3 {
            self.gain = 0.0;
            self.land();
            self.quiet_for = if self.sampling() || self.booth.sounding() || self.taps.sounding() { 0 } else { self.quiet_for.saturating_add(1) };
            if self.quiet_for > SAMPLE_RATE as usize && !self.rack.active() {
                self.kept = frame;
                return frame; // nothing left ringing
            }
        } else {
            self.quiet_for = 0;
            let timeline = self.timeline.as_ref();
            match timeline.filter(|t| self.at < t.len()) {
                Some(t) => {
                    frame = t.frame(self.at).map(|s| s * self.gain);
                    self.at += 1;
                }
                None => {
                    self.gain = 0.0;
                    if self.jump.is_none() && !self.booth.open {
                        c.playing.store(false, Relaxed);
                        c.ended.store(true, Relaxed);
                    }
                }
            }
        }
        frame = [frame[0] + booth[0], frame[1] + booth[1]];
        // The equaliser and the plugins are for the music. Pads and the studio go without them, and so does what's
        // grabbed, unless the plugins are on. They work on what comes out of the equaliser, so then it has both.
        let plain = self.plain.run([frame[0] + pads[0], frame[1] + pads[1]]);
        self.eq.run(&mut frame);
        let effects = c.effects.load(Relaxed);
        let music = self.rack.next(frame, effects);
        let pads = self.rack.beside(pads);
        let sound = self.limiter.run([music[0] + pads[0], music[1] + pads[1]]);
        self.after += ((effects && self.rack.active()) as u8 as f32 - self.after) * FOLLOW;
        self.kept = std::array::from_fn(|i| plain[i] + (sound[i] - plain[i]) * self.after);
        sound
    }

    fn obey(&mut self, command: Command) {
        match command {
            Command::Pads(hit) => self.pads.obey(hit),
            Command::Studio(turn) => self.studio.obey(turn),
            Command::Effects(change) => self.rack.change(change),
            Command::Booth(Act::Open(taken)) => {
                let playing = self.controls.playing.load(Relaxed);
                let at = self.jump.take().filter(|j| j.to.is_none()).map_or(self.at, |j| j.at) as i64;
                self.booth.take(taken.map(|Taken { number, song, shift }| (number, song, (at + shift) as f64)), playing);
                self.controls.booth.store(true, Relaxed);
            }
            Command::Booth(Act::Close(to)) => {
                let (at, playing) = self.booth.leave(to.as_ref().map_or(0, |(side, ..)| *side));
                self.controls.booth.store(false, Relaxed);
                self.controls.playing.store(playing && to.is_some(), Relaxed);
                self.controls.ended.store(false, Relaxed);
                if let Some((_, number, timeline)) = to {
                    self.jump = Some(Jump { to: Some((number, timeline)), at: at.max(0.0) as usize });
                }
            }
            Command::Booth(act) => self.booth.obey(act),
            Command::Start { number, timeline, at } => {
                if let Some(Jump { to: Some((_, old)), .. }) = self.jump.replace(Jump { to: Some((number, timeline)), at }) {
                    let _ = self.finished.send(old);
                }
                self.controls.ended.store(false, Relaxed);
            }
            Command::Seek { on, at } => {
                let to = match self.jump.take() {
                    Some(Jump { to: Some(to), .. }) if to.0 == on => Some(to),
                    None if on == self.number => None,
                    other => {
                        self.jump = other;
                        return;
                    }
                };
                self.jump = Some(Jump { to, at });
                self.controls.ended.store(false, Relaxed);
            }
            Command::Swap { number, timeline, from, shift } => {
                let to = self.at as i64 + shift;
                let same_sound = self.timeline.as_ref().is_some_and(|old| {
                    let clear = self.at < old.join_from() || self.at >= old.b_alone_from();
                    clear && to >= 0 && to as usize + GUARD < timeline.join_from()
                });
                if from == self.number && self.jump.is_none() && same_sound {
                    self.at = to as usize;
                    self.number = number;
                    if let Some(old) = self.timeline.replace(timeline) {
                        let _ = self.finished.send(old);
                    }
                } else {
                    self.controls.refused.store(number, Relaxed);
                    let _ = self.finished.send(timeline);
                }
            }
        }
    }

    /// Makes a waiting jump, now that the sound has faded.
    fn land(&mut self) {
        if let Some(jump) = self.jump.take() {
            self.at = jump.at;
            if let Some((number, timeline)) = jump.to {
                self.number = number;
                if let Some(old) = self.timeline.replace(timeline) {
                    let _ = self.finished.send(old);
                }
            }
        } else if self.booth.open {
            if let Some(old) = self.timeline.take() {
                let _ = self.finished.send(old);
            }
        }
    }

    fn show(&mut self) {
        let place = (self.number as u64) << POSITION_BITS | self.at as u64;
        self.controls.place.store(place, Relaxed);
        self.controls.sampling.store(self.sampling(), Relaxed);
        self.controls.studio.store(self.studio.place(), Relaxed);
        let sounding = self.studio.sounding();
        let runs = self.studio.runs();
        self.controls.runs[0].store(runs.0.to_bits(), Relaxed);
        self.controls.runs[1].store(runs.1.to_bits(), Relaxed);
        for (shown, now) in self.controls.meters.iter().flatten().zip(self.studio.meters().iter().flatten()) {
            shown.store(if sounding { now.to_bits() } else { 0 }, Relaxed);
        }
        self.studio.show();
        if self.studio.clipped() {
            self.controls.clipped.store(true, Relaxed);
        }
        if self.booth.open {
            self.controls.playing.store(self.booth.playing(), Relaxed);
        }
        for (i, side) in self.controls.sides.iter().enumerate() {
            let s = self.booth.show(i);
            let at = (s.at + BEFORE * SAMPLE_RATE as f64).max(0.0) as u64;
            side.place.store((s.number as u64) << POSITION_BITS | at, Relaxed);
            for (shown, now) in [(&side.cue, s.cue), (&side.rate, s.rate), (&side.speed, s.speed)] {
                shown.store(now.to_bits(), Relaxed);
            }
            for (shown, end) in side.ends.iter().zip([s.from, s.to]) {
                shown.store(end.map_or(0.0, |e| (e + BEFORE * SAMPLE_RATE as f64).max(1.0)).to_bits(), Relaxed);
            }
            side.playing.store(s.playing, Relaxed);
            side.synced.store(s.synced, Relaxed);
            side.locked.store(s.locked, Relaxed);
            // For sounds, which aren't below 0, the bits are in the same order as the numbers.
            side.peak.fetch_max(self.booth.peak(i).to_bits(), Relaxed);
        }
        for (shown, place) in self.controls.pads.iter().zip(self.pads.places()) {
            shown.store(place, Relaxed);
        }
    }
}
