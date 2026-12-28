//! Plays timelines one after another without a gap. The sound card's thread runs this,
//! so nothing here may wait for anything else.

use std::sync::{
    atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::Relaxed},
    mpsc::{channel, Receiver, Sender},
    Arc,
};

use crate::{
    eq::{Eq, Limiter},
    mix::Timeline,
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
    eq: [AtomicU32; 5],
}

impl Default for Controls {
    fn default() -> Self {
        Self {
            place: AtomicU64::new(0),
            refused: AtomicU32::new(0),
            playing: AtomicBool::new(false),
            ended: AtomicBool::new(false),
            volume: AtomicU32::new(0.8f32.to_bits()),
            eq: Default::default(),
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

    pub fn set_volume(&self, volume: f32) {
        self.volume.store(volume.clamp(0.0, 1.0).to_bits(), Relaxed);
    }

    pub fn set_eq(&self, gains: [f32; 5]) {
        for (band, gain) in self.eq.iter().zip(gains) {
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
        let volume = f32::from_bits(c.volume.load(Relaxed));
        // Small steps, so the equaliser and volume glide instead of jumping.
        for part in out.chunks_mut(128) {
            self.eq.follow(std::array::from_fn(|i| f32::from_bits(c.eq[i].load(Relaxed))));
            for frame in part {
                self.volume += (volume - self.volume) * FOLLOW;
                *frame = self.next(&c).map(|s| s * self.volume);
            }
        }
        if out.is_empty() && self.gain == 0.0 {
            self.land();
        }
        self.show();
    }

    /// The sound device vanished, so there's nothing to fade out. Call before `render`.
    pub fn hush(&mut self) {
        self.gain = 0.0;
    }

    fn next(&mut self, c: &Controls) -> Frame {
        let wanted = self.timeline.is_some() && self.jump.is_none() && c.playing.load(Relaxed);
        self.gain += (wanted as u8 as f32 - self.gain) * FOLLOW;
        let mut frame = [0.0; 2];
        if !wanted && self.gain < 1e-3 {
            self.gain = 0.0;
            self.land();
            self.quiet_for = self.quiet_for.saturating_add(1);
            if self.quiet_for > SAMPLE_RATE as usize {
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
                    if self.jump.is_none() {
                        c.playing.store(false, Relaxed);
                        c.ended.store(true, Relaxed);
                    }
                }
            }
        }
        self.eq.run(&mut frame);
        self.limiter.run(frame)
    }

    fn obey(&mut self, command: Command) {
        match command {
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
        }
    }

    fn show(&self) {
        let place = (self.number as u64) << POSITION_BITS | self.at as u64;
        self.controls.place.store(place, Relaxed);
    }
}
