//! Plays samples over the music. The sound card's thread runs this, so nothing here may wait,
//! or be the last to let go of a sound, as freeing one takes time.

use std::sync::Arc;

use crate::{
    grab::{full, Small},
    Frame, SAMPLE_RATE,
};

/// Slot 0 is for listening to a sample while it's changed, and the rest are the pads.
pub const SLOTS: usize = 9;
/// What's shown for a slot that's waiting for the beat.
pub const WAITING: u32 = u32::MAX;

pub type Sample = Arc<Vec<Small>>;

pub enum Hit {
    /// Puts a sample in a slot, or takes it out. The caller has to keep a copy of the `Arc`.
    Load { slot: usize, sample: Option<Sample> },
    Loop { slot: usize, on: bool },
    Gain { slot: usize, gain: f32 },
    /// Plays from a frame of the sample. `when` is a timeline's number and a frame of it.
    Play { slot: usize, at: usize, when: Option<(u32, usize)> },
    Stop { slot: usize },
    StopAll,
}

/// Starting, stopping and changing take 3 ms, so they don't click.
const EASE: f32 = 1.0 / (0.003 * SAMPLE_RATE as f32);

#[derive(Clone, Copy)]
struct Start {
    at: usize,
    when: Option<(u32, usize)>,
}

#[derive(Default)]
struct Voice {
    sample: Option<Sample>,
    /// The sample to change to once it's quiet.
    change: Option<Option<Sample>>,
    start: Option<Start>,
    looped: bool,
    gain: f32,
    on: bool,
    at: usize,
    /// Goes between 0 and 1 to ease in and out, and `level` follows the gain.
    ease: f32,
    level: f32,
}

impl Voice {
    fn active(&self) -> bool {
        self.on || self.start.is_some() || self.ease > 0.0
    }

    /// Does what was waiting for quiet.
    fn settle(&mut self) {
        if let Some(sample) = self.change.take() {
            self.sample = sample;
            self.on = false;
        }
    }

    /// `playing` is the timeline that's playing, and where it is.
    fn next(&mut self, playing: Option<(u32, usize)>) -> Frame {
        let due = self.start.filter(|s| match (s.when, playing) {
            (Some((number, frame)), Some((now, at))) => number != now || at >= frame,
            _ => true,
        });
        let hold = self.on && due.is_none() && self.change.is_none();
        self.ease = if hold { (self.ease + EASE).min(1.0) } else { (self.ease - EASE).max(0.0) };
        if !hold && self.ease == 0.0 {
            self.settle();
            self.on = false;
            if let Some(start) = due {
                self.start = None;
                self.on = self.sample.as_ref().is_some_and(|s| start.at < s.len());
                self.at = start.at;
                self.level = self.gain;
                // The start of a sample is eased already.
                self.ease = if start.at == 0 { 1.0 } else { 0.0 };
            }
        }
        let Some(sample) = self.sample.as_ref().filter(|_| self.on || self.ease > 0.0) else { return [0.0; 2] };
        let Some(frame) = sample.get(self.at) else {
            (self.on, self.ease) = (false, 0.0);
            return [0.0; 2];
        };
        self.at += 1;
        if self.at >= sample.len() {
            if self.looped {
                self.at = 0;
            } else {
                (self.on, self.ease) = (false, 0.0);
            }
        }
        self.level += (self.gain - self.level) * EASE;
        let level = self.level * self.ease;
        full(*frame).map(|s| s * level)
    }
}

pub struct Pads {
    voices: [Voice; SLOTS],
    active: bool,
}

impl Default for Pads {
    fn default() -> Self {
        Self { voices: std::array::from_fn(|_| Voice { gain: 1.0, ..Voice::default() }), active: false }
    }
}

impl Pads {
    pub fn obey(&mut self, hit: Hit) {
        let voices = &mut self.voices;
        match hit {
            Hit::Load { slot, sample } => {
                let voice = &mut voices[slot];
                voice.start = None;
                voice.change = Some(sample);
                if !voice.active() {
                    voice.settle();
                }
            }
            Hit::Loop { slot, on } => voices[slot].looped = on,
            Hit::Gain { slot, gain } => voices[slot].gain = gain,
            Hit::Play { slot, at, when } => voices[slot].start = Some(Start { at, when }),
            Hit::Stop { slot } => (voices[slot].on, voices[slot].start) = (false, None),
            Hit::StopAll => voices.iter_mut().for_each(|v| (v.on, v.start) = (false, None)),
        }
        self.active = self.voices.iter().any(Voice::active);
    }

    /// Whether anything is playing or about to.
    pub fn active(&self) -> bool {
        self.active
    }

    /// The next sound from the pads, and from the slot that's for listening.
    pub fn next(&mut self, playing: Option<(u32, usize)>) -> (Frame, Frame) {
        if !self.active {
            return ([0.0; 2], [0.0; 2]);
        }
        let mut pads = [0.0; 2];
        for voice in self.voices[1..].iter_mut().filter(|v| v.active()) {
            let [l, r] = voice.next(playing);
            pads = [pads[0] + l, pads[1] + r];
        }
        let listening = self.voices[0].next(playing);
        self.active = self.voices.iter().any(Voice::active);
        (pads, listening)
    }

    /// Where each slot has got to: 0 when it's quiet, and otherwise its frame plus 1.
    pub fn places(&self) -> [u32; SLOTS] {
        std::array::from_fn(|i| {
            let voice = &self.voices[i];
            if voice.on { voice.at as u32 + 1 } else if voice.start.is_some() { WAITING } else { 0 }
        })
    }

    /// Stops everything at once, for when there's nothing to play through.
    pub fn hush(&mut self) {
        for voice in &mut self.voices {
            (voice.on, voice.start, voice.ease) = (false, None, 0.0);
            voice.settle();
        }
        self.active = false;
    }
}
