//! Plays samples over the music. The sound card's thread runs this, so nothing here may wait,
//! or be the last to let go of a sound, as freeing one takes time.

use std::{f64::consts::PI, sync::Arc};

use serde::{Deserialize, Serialize};

use crate::{
    grab::{full, Small},
    Frame, SAMPLE_RATE,
};

/// Slot 0 is for listening to a sample while it's changed, and the rest are the pads.
pub const SLOTS: usize = 17;
/// What's shown for a slot that's waiting for the beat.
pub const WAITING: u32 = u32::MAX;

pub type Sample = Arc<Vec<Small>>;

/// What happens at the end of the part that's played.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Repeat {
    #[default]
    Off,
    Round,
    BackAndForth,
}

/// How a slot plays its sample. Several slots can play different parts of the same one.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shape {
    /// The part to play, in frames. It ends with the sample if `to` is past that.
    pub from: usize,
    pub to: usize,
    /// How fast to go through it. 2 is twice as fast and an octave higher.
    pub step: f64,
    pub gain: f32,
    pub reverse: bool,
    /// How long these take, in seconds.
    pub fade_in: f64,
    pub fade_out: f64,
    pub repeat: Repeat,
    /// How long the end takes to go over to the start each time round, in seconds.
    pub blend: f64,
}

impl Default for Shape {
    fn default() -> Self {
        Self { from: 0, to: usize::MAX, step: 1.0, gain: 1.0, reverse: false, fade_in: 0.0, fade_out: 0.0, repeat: Repeat::Off, blend: 0.0 }
    }
}

impl Shape {
    /// Changing any of these would make the sound jump.
    fn path(&self) -> (usize, usize, bool, Repeat) {
        (self.from, self.to, self.reverse, self.repeat)
    }
}

/// Every press has a number that's higher than the last, so that one can't start after it was let go,
/// however long it took to get here.
pub type Press = u64;

pub enum Hit {
    /// Puts a sample in a slot, or takes it out. The caller has to keep a copy of the `Arc`. With
    /// `carry`, a slot that's playing goes on from the same place in the new one.
    Load { slot: usize, sample: Option<Sample>, shape: Shape, carry: bool },
    Loop { slot: usize, on: bool },
    Gain { slot: usize, gain: f32 },
    /// Plays from a frame of the sample. `when` is a timeline's number and a frame of it.
    Play { slot: usize, at: usize, when: Option<(u32, usize)>, press: Press },
    /// Stops what was pressed up to now, over its fade out.
    LetGo { slot: usize, press: Press },
    Stop { slot: usize },
    StopAll { press: Press },
    /// Whether each pad cuts off the one before.
    Alone(bool),
}

const RATE: f64 = SAMPLE_RATE as f64;
/// Starting, stopping and changing take 3 ms, so they don't click.
const EASE_SECONDS: f64 = 0.003;
const EASE: f32 = 1.0 / (EASE_SECONDS * RATE) as f32;
/// A sound that begins quieter than this has no edge to click.
const QUIET: f32 = 0.01;

/// Reads between the frames of a sound without adding notes that weren't there.
struct Reader {
    /// Half of a windowed sinc, `FINE` steps to a frame.
    curve: Vec<f32>,
}

/// How many frames on each side are used.
const REACH: usize = 8;
const FINE: usize = 256;

impl Default for Reader {
    fn default() -> Self {
        let curve = (0..REACH * FINE + 2)
            .map(|i| {
                let x = i as f64 / FINE as f64;
                let window = if x < REACH as f64 { 0.42 + 0.5 * (PI * x / REACH as f64).cos() + 0.08 * (2.0 * PI * x / REACH as f64).cos() } else { 0.0 };
                (if i == 0 { 1.0 } else { (PI * x).sin() / (PI * x) } * window) as f32
            })
            .collect();
        Self { curve }
    }
}

impl Reader {
    /// Going faster, more of the sound is used, as notes that would be too high have to be left out.
    fn read(&self, sound: &[Small], at: f64, step: f64) -> Frame {
        let last = sound.len() as i64 - 1;
        // Past either end is the same sound turned round, which joins on without a jump.
        let frame = |i: i64| full(sound[(if i < 0 { -i } else if i > last { 2 * last - i } else { i }).clamp(0, last) as usize]);
        if step <= 1.0 && at == at.floor() {
            return frame(at as i64);
        }
        let wide = step.max(1.0);
        let reach = REACH as f64 * wide;
        let (mut sum, mut total) = ([0.0; 2], 0.0);
        for i in (at - reach).ceil() as i64..=(at + reach).floor() as i64 {
            let far = (i as f64 - at).abs() / wide * FINE as f64;
            let k = (far as usize).min(REACH * FINE);
            let part = self.curve[k] + (self.curve[k + 1] - self.curve[k]) * (far - k as f64) as f32;
            let [l, r] = frame(i);
            sum = [sum[0] + l * part, sum[1] + r * part];
            total += part;
        }
        sum.map(|s| s / total)
    }
}

#[derive(Clone, Copy)]
struct Start {
    at: usize,
    when: Option<(u32, usize)>,
}

struct Change {
    sample: Option<Sample>,
    shape: Shape,
    carry: bool,
}

struct Voice {
    sample: Option<Sample>,
    shape: Shape,
    /// What to change to once it's quiet.
    change: Option<Change>,
    start: Option<Start>,
    on: bool,
    /// How far through the part it is, in frames of the sample. Back and forth, the way back is
    /// counted on from the way there.
    at: f64,
    /// It has been round at least once.
    round: bool,
    /// Goes between 0 and 1 to ease in and out, `fall` is how fast it goes out, and `level`
    /// follows the gain.
    ease: f32,
    fall: f32,
    level: f32,
    /// The latest press, and the latest that was let go.
    press: Press,
    gone: Press,
    /// It started with the last frame.
    began: bool,
}

impl Default for Voice {
    fn default() -> Self {
        Self { sample: None, shape: Shape::default(), change: None, start: None, on: false, at: 0.0, round: false, ease: 0.0, fall: EASE, level: 1.0, press: 0, gone: 0, began: false }
    }
}

fn blend(a: Frame, b: Frame, part: f64) -> Frame {
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * part as f32)
}

impl Voice {
    fn sounding(&self) -> bool {
        self.on || self.ease > 0.0
    }

    fn active(&self) -> bool {
        self.sounding() || self.start.is_some()
    }

    fn quit(&mut self, fall: f32) {
        (self.on, self.start, self.fall) = (false, None, fall);
    }

    /// Where the part begins in the sample, and how long it is.
    fn part(&self) -> (f64, f64) {
        let len = self.sample.as_ref().map_or(0, |s| s.len());
        let from = self.shape.from.min(len);
        (from as f64, self.shape.to.clamp(from, len) as f64 - from as f64)
    }

    /// How far it goes before it's back where it began.
    fn lap(&self) -> f64 {
        let (_, len) = self.part();
        if self.shape.repeat == Repeat::BackAndForth { len * 2.0 } else { len }
    }

    /// Does what was waiting for quiet.
    fn settle(&mut self) {
        let Some(Change { sample, shape, carry }) = self.change.take() else { return };
        let ((_, before), was) = (self.part(), self.shape.repeat);
        (self.sample, self.shape) = (sample, shape);
        let (_, len) = self.part();
        self.on &= carry && len >= 1.0 && before >= 1.0;
        if self.on {
            // On its way back, it either goes on back, or forwards from the same place.
            let back = was == Repeat::BackAndForth && self.at > before;
            let at = if back && shape.repeat != Repeat::BackAndForth { 2.0 * before - self.at } else { self.at };
            self.at = at / before * len;
        }
    }

    /// The sound where it has got to, without any fades.
    fn sound(&self, reader: &Reader, sample: &[Small]) -> Frame {
        let (from, len) = self.part();
        let Shape { step, reverse, repeat, blend: long, .. } = self.shape;
        let read = |place: f64| reader.read(sample, if reverse { from + len - 1.0 - place } else { from + place }, step);
        let long = (long * RATE * step).min(len / 2.0);
        let at = self.at;
        match repeat {
            // The end goes over to what comes just before the start, so the length stays the same.
            Repeat::Round if len - at < long => blend(read(at), read(at - len), 1.0 - (len - at) / long),
            Repeat::BackAndForth => {
                let (half, back) = (long / 2.0, len * 2.0 - at);
                if at < half && self.round {
                    blend(read(-at), read(at), 0.5 + at / long)
                } else if back < half {
                    blend(read(back), read(-back), 0.5 - back / long)
                } else if (at - len).abs() < half {
                    blend(read(at), read(back), 0.5 + (at - len) / long)
                } else {
                    read(if at < len { at } else { back })
                }
            }
            _ => read(at),
        }
    }

    fn fades(&self) -> f32 {
        let (_, len) = self.part();
        let step = self.shape.step * RATE;
        let whole = len / step;
        let once = self.shape.repeat == Repeat::Off;
        let mut fade_in = self.shape.fade_in.min(whole);
        // One that repeats has no end of its own, so it fades out when it's stopped.
        let mut fade_out = if once { self.shape.fade_out.max(EASE_SECONDS) } else { 0.0 };
        let both = fade_in + fade_out;
        if both > whole {
            (fade_in, fade_out) = (fade_in * whole / both, fade_out * whole / both);
        }
        let mut level = 1.0;
        if fade_in > 0.0 && !self.round {
            level *= (self.at / step / fade_in).min(1.0);
        }
        if fade_out > 0.0 {
            level *= ((len - self.at) / step / fade_out).clamp(0.0, 1.0);
        }
        level as f32
    }

    /// `playing` is the timeline that's playing, and where it is.
    fn next(&mut self, reader: &Reader, playing: Option<(u32, usize)>) -> Frame {
        self.began = false;
        let due = self.start.filter(|s| match (s.when, playing) {
            (Some((number, frame)), Some((now, at))) => number != now || at >= frame,
            _ => true,
        });
        let hurry = due.is_some() || self.change.is_some();
        if self.on && !hurry {
            self.ease = (self.ease + EASE).min(1.0);
        } else {
            self.ease = (self.ease - if hurry { EASE } else { self.fall }).max(0.0);
            if self.ease == 0.0 {
                self.settle();
                if let Some(start) = due {
                    (self.start, self.fall) = (None, EASE);
                    (self.at, self.round, self.level) = (start.at as f64, false, self.shape.gain);
                    self.on = self.at < self.part().1;
                    self.began = self.on;
                    let quiet = self.on && self.sample.as_ref().is_some_and(|s| self.sound(reader, s).iter().all(|s| s.abs() < QUIET));
                    self.ease = if quiet { 1.0 } else { 0.0 };
                }
            }
        }
        let Some(sample) = self.sample.as_ref().filter(|_| self.sounding()) else { return [0.0; 2] };
        let lap = self.lap();
        if self.at >= lap {
            (self.on, self.ease) = (false, 0.0);
            return [0.0; 2];
        }
        let sound = self.sound(reader, sample);
        self.level += (self.shape.gain - self.level) * EASE;
        let level = self.level * self.ease * self.fades();
        self.at += self.shape.step;
        if self.at >= lap {
            if self.shape.repeat == Repeat::Off {
                (self.on, self.ease) = (false, 0.0);
            } else {
                self.at %= lap;
                self.round = true;
            }
        }
        sound.map(|s| s * level)
    }
}

#[derive(Default)]
pub struct Pads {
    voices: [Voice; SLOTS],
    reader: Reader,
    active: bool,
    alone: bool,
    /// The latest press of any pad.
    newest: Press,
}

impl Pads {
    pub fn obey(&mut self, hit: Hit) {
        let voices = &mut self.voices;
        match hit {
            Hit::Load { slot, sample, shape, carry } => {
                let voice = &mut voices[slot];
                let same = matches!((&voice.sample, &sample), (Some(a), Some(b)) if Arc::ptr_eq(a, b));
                if same && voice.change.is_none() && voice.shape.path() == shape.path() {
                    voice.shape = shape;
                } else {
                    let carry = carry && voice.change.as_ref().is_none_or(|c| c.carry);
                    if !carry {
                        voice.start = None;
                    }
                    voice.change = Some(Change { sample, shape, carry });
                    if !voice.sounding() {
                        voice.settle();
                    }
                }
            }
            Hit::Loop { slot, on } => {
                let repeat = if on { Repeat::Round } else { Repeat::Off };
                let voice = &mut voices[slot];
                voice.change.as_mut().map_or(&mut voice.shape, |c| &mut c.shape).repeat = repeat;
            }
            Hit::Gain { slot, gain } => {
                let voice = &mut voices[slot];
                voice.change.as_mut().map_or(&mut voice.shape, |c| &mut c.shape).gain = gain;
            }
            Hit::Play { slot, at, when, press } => {
                // One at a time, a press that took longer to get here can't cut off a later one.
                if press <= voices[slot].gone || press < voices[slot].press || (self.alone && slot > 0 && press < self.newest) {
                    return;
                }
                if slot > 0 {
                    self.newest = self.newest.max(press);
                }
                voices[slot].press = press;
                voices[slot].start = Some(Start { at, when });
                if self.alone && slot > 0 {
                    // Of the pads that are waiting for the beat, only the last one plays.
                    voices.iter_mut().enumerate().filter(|(i, _)| *i > 0 && *i != slot).for_each(|(_, v)| v.start = None);
                }
            }
            Hit::LetGo { slot, press } => {
                let voice = &mut voices[slot];
                voice.gone = voice.gone.max(press);
                if voice.press <= press {
                    let fall = 1.0 / (voice.shape.fade_out.max(EASE_SECONDS) * RATE) as f32;
                    // Letting go of one that's fading already doesn't cut it short.
                    if voice.on || voice.start.is_some() {
                        voice.quit(fall);
                    }
                }
            }
            Hit::Stop { slot } => voices[slot].quit(EASE),
            Hit::StopAll { press } => {
                for voice in voices.iter_mut() {
                    voice.gone = voice.gone.max(press);
                    voice.quit(EASE);
                }
            }
            Hit::Alone(on) => {
                self.alone = on;
                let last = voices[1..].iter().filter(|v| v.start.is_some()).map(|v| v.press).max();
                voices[1..].iter_mut().filter(|v| on && Some(v.press) != last).for_each(|v| v.start = None);
            }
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
        let mut began = None;
        for (i, voice) in self.voices.iter_mut().enumerate().skip(1).filter(|(_, v)| v.active()) {
            let [l, r] = voice.next(&self.reader, playing);
            pads = [pads[0] + l, pads[1] + r];
            if voice.began {
                began = Some(i);
            }
        }
        if let Some(new) = began.filter(|_| self.alone) {
            for (_, voice) in self.voices.iter_mut().enumerate().filter(|(i, v)| *i > 0 && *i != new && v.sounding()) {
                (voice.on, voice.fall) = (false, EASE);
            }
        }
        let listening = self.voices[0].next(&self.reader, playing);
        self.active = self.voices.iter().any(Voice::active);
        (pads, listening)
    }

    /// Where each slot has got to: 0 when it's quiet, and otherwise how many frames it is into its
    /// part, plus 1.
    pub fn places(&self) -> [u32; SLOTS] {
        std::array::from_fn(|i| {
            let voice = &self.voices[i];
            let (_, len) = voice.part();
            let at = if voice.at > len { len * 2.0 - voice.at } else { voice.at };
            if voice.on { at as u32 + 1 } else if voice.start.is_some() { WAITING } else { 0 }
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

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(hz: f64, frames: usize) -> Sample {
        Arc::new((0..frames).map(|i| [((i as f64 * hz / RATE * PI * 2.0).sin() * 16_000.0) as i16; 2]).collect())
    }

    fn steady(frames: usize) -> Sample {
        Arc::new(vec![[16_384; 2]; frames])
    }

    fn load(pads: &mut Pads, slot: usize, sample: &Sample, shape: Shape) {
        pads.obey(Hit::Load { slot, sample: Some(sample.clone()), shape, carry: true });
    }

    fn play(pads: &mut Pads, slot: usize, press: Press) {
        pads.obey(Hit::Play { slot, at: 0, when: None, press });
    }

    fn run(pads: &mut Pads, frames: usize) -> Vec<f32> {
        (0..frames).map(|_| pads.next(None).0[0]).collect()
    }

    fn jump(sound: &[f32]) -> f32 {
        sound.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f32::max)
    }

    #[test]
    fn pitch_changes_the_note_and_the_length() {
        for (step, frames) in [(0.25, 40_000), (0.5, 20_000), (1.5, 6_666), (2.0, 5_000), (4.0, 2_500)] {
            let mut pads = Pads::default();
            load(&mut pads, 1, &tone(441.0, 10_000), Shape { step, ..Shape::default() });
            play(&mut pads, 1, 1);
            let out = run(&mut pads, 45_000);
            let len = out.iter().rposition(|s| *s != 0.0).unwrap();
            assert!((len as i64 - frames).abs() < 20, "{len} frames at {step}");
            let middle = &out[len / 4..len * 3 / 4];
            let hz = middle.windows(2).filter(|w| (w[0] < 0.0) != (w[1] < 0.0)).count() as f64 / 2.0 / (middle.len() as f64 / RATE);
            assert!((hz / (441.0 * step) - 1.0).abs() < 0.05, "{hz} Hz at {step}");
        }
        // Notes that would end up too high to exist are left out, or they'd come back as wrong ones.
        let mut pads = Pads::default();
        load(&mut pads, 1, &tone(9_000.0, 20_000), Shape { step: 4.0, ..Shape::default() });
        play(&mut pads, 1, 1);
        let loudest = run(&mut pads, 4_000)[200..].iter().fold(0.0f32, |a, s| a.max(s.abs()));
        assert!(loudest < 0.01, "{loudest}");
    }

    #[test]
    fn a_part_plays_either_way_with_its_fades() {
        let ramp: Sample = Arc::new((0..10_000).map(|i| [i as i16 * 3; 2]).collect());
        let shape = Shape { from: 2_000, to: 6_000, ..Shape::default() };
        let mut pads = Pads::default();
        load(&mut pads, 1, &ramp, shape);
        play(&mut pads, 1, 1);
        let out = run(&mut pads, 5_000);
        assert!((out[2_000] * 32_768.0 - 12_000.0).abs() < 2.0 && out[4_000..].iter().all(|s| *s == 0.0));
        load(&mut pads, 1, &ramp, Shape { reverse: true, ..shape });
        play(&mut pads, 1, 2);
        let back = run(&mut pads, 5_000);
        assert!((back[1_000] * 32_768.0 - 14_997.0).abs() < 2.0, "{}", back[1_000] * 32_768.0);

        let steady = steady(44_100);
        load(&mut pads, 1, &steady, Shape { fade_in: 0.25, fade_out: 0.5, ..Shape::default() });
        play(&mut pads, 1, 3);
        let out = run(&mut pads, 44_100);
        for (at, want) in [(5_512, 0.25), (15_000, 0.5), (33_075, 0.25)] {
            assert!((out[at] - want).abs() < 0.01, "{} at {at}", out[at]);
        }
        assert!(jump(&out) < 0.01);
    }

    #[test]
    fn loops_join_without_a_jump_and_keep_their_length() {
        // Its end and its start are nothing like each other.
        let sound = tone(100.0, 44_100);
        for (repeat, reverse, from) in [(Repeat::Round, false, 0), (Repeat::Round, false, 1_000), (Repeat::Round, true, 1_000), (Repeat::BackAndForth, false, 1_000), (Repeat::BackAndForth, true, 0)] {
            for step in [1.0, 0.7, 2.0] {
                let mut pads = Pads::default();
                load(&mut pads, 1, &sound, Shape { from, to: from + 4_510, repeat, reverse, step, blend: 0.005, ..Shape::default() });
                play(&mut pads, 1, 1);
                let out = run(&mut pads, 30_000);
                assert!(jump(&out) < 0.025, "{repeat:?} {reverse} {from} {step}: {}", jump(&out));
                assert!(out[25_000..].iter().any(|s| s.abs() > 0.3), "it goes on");
                let lap = (4_510.0 / step * if repeat == Repeat::Round { 1.0 } else { 2.0 }) as usize;
                if step == 1.0 {
                    assert!((0..2_000).all(|i| (out[lap + 1_000 + i] - out[2 * lap + 1_000 + i]).abs() < 1e-4), "every time round is as long");
                }
            }
        }
    }

    #[test]
    fn one_at_a_time_and_letting_go() {
        let sound = steady(44_100);
        let mut pads = Pads::default();
        for slot in 1..=3 {
            load(&mut pads, slot, &sound, Shape::default());
        }
        play(&mut pads, 1, 1);
        play(&mut pads, 2, 2);
        assert!(run(&mut pads, 1_000)[900] > 0.9, "both play");
        pads.obey(Hit::Alone(true));
        play(&mut pads, 3, 3);
        let out = run(&mut pads, 1_000);
        assert!((out[900] - 0.5).abs() < 0.01 && jump(&out) < 0.02);
        assert_eq!(pads.places().iter().filter(|p| **p > 0).count(), 1);
        // Both wait for the beat, and only the later one gets to play.
        pads.obey(Hit::Play { slot: 1, at: 0, when: Some((1, 500)), press: 4 });
        pads.obey(Hit::Play { slot: 2, at: 0, when: Some((1, 500)), press: 5 });
        assert_eq!((pads.places()[1], pads.places()[2]), (0, WAITING));
        for i in 0..1_000 {
            pads.next(Some((1, i)));
        }
        assert!(pads.places()[2] > 0 && pads.places()[3] == 0);

        play(&mut pads, 1, 4);
        assert_eq!(pads.places()[1], 0, "an earlier press that got here late");
        // The same goes for those that were waiting when it was switched on.
        pads.obey(Hit::Alone(false));
        pads.obey(Hit::Play { slot: 3, at: 0, when: Some((1, 9_000)), press: 5 });
        pads.obey(Hit::Play { slot: 1, at: 0, when: Some((1, 9_000)), press: 6 });
        pads.obey(Hit::Alone(true));
        assert_eq!((pads.places()[1], pads.places()[3]), (WAITING, 0));
        pads.obey(Hit::LetGo { slot: 1, press: 6 });

        // Letting go stops it, even if that gets here before the press does.
        pads.obey(Hit::LetGo { slot: 2, press: 5 });
        run(&mut pads, 200);
        assert!(!pads.active());
        pads.obey(Hit::LetGo { slot: 2, press: 7 });
        play(&mut pads, 2, 7);
        assert!(!pads.active());
        play(&mut pads, 2, 8);
        pads.obey(Hit::LetGo { slot: 2, press: 7 });
        assert!(pads.active(), "that was for an earlier press");
        pads.obey(Hit::StopAll { press: 9 });
        play(&mut pads, 1, 9);
        run(&mut pads, 200);
        assert!(!pads.active());

        // One that repeats fades out when it's stopped.
        load(&mut pads, 1, &sound, Shape { repeat: Repeat::Round, fade_out: 0.1, ..Shape::default() });
        play(&mut pads, 1, 10);
        run(&mut pads, 1_000);
        pads.obey(Hit::LetGo { slot: 1, press: 10 });
        let out = run(&mut pads, 5_000);
        assert!((out[2_205] - 0.25).abs() < 0.01 && out[4_500] == 0.0);
    }

    #[test]
    fn changes_while_it_plays_carry_on_from_the_same_place() {
        let (long, short) = (steady(40_000), steady(20_000));
        let mut pads = Pads::default();
        let shape = Shape { repeat: Repeat::Round, ..Shape::default() };
        load(&mut pads, 1, &long, shape);
        play(&mut pads, 1, 1);
        let mut out = run(&mut pads, 20_000);
        load(&mut pads, 1, &long, Shape { step: 1.5, gain: 0.5, ..shape });
        out.extend(run(&mut pads, 100));
        assert!(pads.places()[1] > 20_100, "these don't need it to stop");
        load(&mut pads, 1, &short, shape);
        out.extend(run(&mut pads, 1_000));
        let at = pads.places()[1];
        assert!((10_900..11_200).contains(&at), "{at}");
        assert!(jump(&out[200..]) < 0.02);
        assert_eq!(Arc::strong_count(&long), 1, "it lets go of the old one");
        // On its way back, it goes on back.
        let shape = Shape { repeat: Repeat::BackAndForth, ..shape };
        load(&mut pads, 1, &long, shape);
        play(&mut pads, 1, 2);
        run(&mut pads, 60_000);
        load(&mut pads, 1, &short, shape);
        run(&mut pads, 1_000);
        let at = pads.places()[1];
        assert!((8_900..9_300).contains(&at), "{at}");
        pads.obey(Hit::Load { slot: 1, sample: Some(long.clone()), shape, carry: false });
        run(&mut pads, 200);
        assert!(!pads.active());
    }
}
