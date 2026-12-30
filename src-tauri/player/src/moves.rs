//! What moves the knobs of the plugins on the studio's tracks, such as a wave that goes up and down in time with the
//! song. It's worked out along with the sound, and the plugins are told where each knob is every so many frames. The
//! user's own setting is what it all starts from, and only the user changes that.

use std::sync::{
    atomic::{AtomicU32, Ordering::Relaxed},
    Arc, Mutex,
};

use groovebox_engine::{rack::Beat, SAMPLE_RATE};
use plughost::{AutomationEvent, ParameterChange};
use serde::Deserialize;

/// How many frames there are from one place that a knob is put at to the next.
const STEP: usize = 64;
/// As many as can be said about one block. With a great many knobs they're told less often.
const MOST: usize = 2048;
/// How much of a jump is left after each step, when something has been turned. It's nearly over after 30 ms.
const LEFT: f64 = 0.865;
/// Nobody hears less than this.
const SMALL: f64 = 1e-5;
/// Everything is said again after this many blocks, in case some of it never got there.
const AGAIN: u32 = 16;

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Shape {
    #[default]
    Smooth,
    Pointed,
    Rising,
    Falling,
    Square,
}

impl Shape {
    /// From -1 to 1, for a place in it from 0 to 1. The screen draws the same, in `movers.ts`.
    pub fn at(self, place: f64) -> f64 {
        match self {
            Self::Smooth => (place * std::f64::consts::TAU).sin(),
            Self::Pointed if place < 0.25 => place * 4.0,
            Self::Pointed if place < 0.75 => 2.0 - place * 4.0,
            Self::Pointed => place * 4.0 - 4.0,
            Self::Rising => place * 2.0 - 1.0,
            Self::Falling => 1.0 - place * 2.0,
            Self::Square => if place < 0.5 { 1.0 } else { -1.0 },
        }
    }
}

/// What it is that moves a knob.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum How {
    /// Goes round once in every so many beats, or if it's `free`, seconds.
    Wave {
        #[serde(default)]
        shape: Shape,
        every: f64,
        #[serde(default)]
        free: bool,
        /// It only goes one way from where the knob is.
        #[serde(default)]
        up: bool,
    },
    /// Stays where it's put, from 0 to 1.
    Still { at: f64 },
}

impl How {
    fn at(self, beats: f64, seconds: f64) -> f64 {
        match self {
            Self::Still { at } => at,
            Self::Wave { shape, every, free, up } => {
                let height = shape.at((if free { seconds } else { beats } / every.max(1e-3)).rem_euclid(1.0));
                if up { (height + 1.0) / 2.0 } else { height }
            }
        }
    }
}

/// One of those, and how far it goes: 1 is all the way that a knob can turn, and less than 0 is the other way.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct By {
    pub amount: f64,
    pub how: How,
}

/// A knob that's moved, by one thing or by several at once.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Moved {
    /// Its plugin's.
    pub key: u32,
    pub knob: u64,
    pub by: Vec<By>,
}

/// Those in one place, as `inserts::Wanted` has it.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Moves {
    pub id: u32,
    pub moves: Vec<Moved>,
}

#[derive(Debug)]
struct Target {
    slot: usize,
    knob: u64,
    /// Where the user has it.
    own: f64,
    by: Vec<By>,
    /// Where it was put last.
    last: f64,
    /// How far it still is from where it should be, after something was turned.
    lag: f64,
    /// What the plugin was told last, if that's known to have got there.
    told: Option<f64>,
}

impl Target {
    fn at(&self, beats: f64, seconds: f64) -> f64 {
        (self.own + self.by.iter().map(|b| b.amount * b.how.at(beats, seconds)).sum::<f64>()).clamp(0.0, 1.0)
    }
}

/// All the knobs that are moved in one row of plugins.
#[derive(Debug, Default)]
pub struct Program(Vec<Target>);

impl Program {
    /// `slot` says where a plugin is in the row, and `own` where the user has a knob. Those that aren't known are left out.
    pub fn new(moves: &[Moved], slot: impl Fn(u32) -> Option<usize>, own: impl Fn(u32, u64) -> Option<f64>) -> Self {
        let sane = |by: &By| by.amount.is_finite() && match by.how { How::Still { at } => at.is_finite(), How::Wave { every, .. } => every.is_finite() };
        Self(
            moves
                .iter()
                .filter_map(|m| {
                    let own = own(m.key, m.knob)?;
                    Some(Target { slot: slot(m.key)?, knob: m.knob, own, by: m.by.iter().filter(|b| sane(b)).copied().collect(), last: own, lag: 0.0, told: None })
                })
                .take(MOST)
                .collect(),
        )
    }
}

/// Where the next program waits until the sound thread takes it, and the last one until it's let go of.
#[derive(Default)]
pub struct Shelf {
    /// The next, and the old one.
    both: Mutex<(Option<Box<Program>>, Option<Box<Program>>)>,
    put: AtomicU32,
    taken: AtomicU32,
}

impl Shelf {
    pub fn put(&self, program: Program) {
        let missed = {
            let mut both = self.both.lock().unwrap_or_else(|e| e.into_inner());
            self.put.fetch_add(1, Relaxed);
            std::mem::replace(&mut *both, (Some(Box::new(program)), None))
        };
        drop(missed); // which takes time, and the sound thread may want to look
    }

    /// Whether the last one that was put here is in use.
    pub fn is_taken(&self) -> bool {
        self.taken.load(Relaxed) == self.put.load(Relaxed)
    }
}

/// What has the plugins' knobs turned, along with their sound. Nothing here waits or makes room for anything.
pub struct Hand {
    shelf: Arc<Shelf>,
    now: Option<Box<Program>>,
    points: Vec<AutomationEvent>,
    blocks: u32,
    /// The plugins wouldn't have it, so they're left alone until there's another.
    refused: bool,
}

impl Hand {
    pub fn new(shelf: Arc<Shelf>, program: Program) -> Self {
        Self { shelf, now: Some(Box::new(program)), points: Vec::with_capacity(MOST), blocks: 0, refused: false }
    }

    /// The next `size` frames, from where the music is.
    pub fn next(&mut self, size: usize, beat: Option<Beat>) -> &[AutomationEvent] {
        self.points.clear();
        let Beat { tempo, run, clock, .. } = beat.unwrap_or(Beat { tempo: 120.0, ..Beat::default() });
        if let Ok(mut both) = self.shelf.both.try_lock() {
            if let Some(mut next) = both.0.take() {
                for t in &mut next.0 {
                    let before = self.now.as_ref().and_then(|now| now.0.iter().find(|b| (b.slot, b.knob) == (t.slot, t.knob)));
                    let last = before.map_or(t.own, |b| b.last);
                    (t.last, t.lag, t.told) = (last, last - t.at(run, clock), before.and_then(|b| b.told));
                }
                both.1 = self.now.replace(next);
                self.refused = false;
                self.shelf.taken.store(self.shelf.put.load(Relaxed), Relaxed);
            }
        }
        let Some(program) = self.now.as_mut().filter(|p| !p.0.is_empty() && !self.refused) else { return &[] };
        self.blocks = self.blocks.wrapping_add(1);
        if self.blocks % AGAIN == 0 {
            program.0.iter_mut().for_each(|t| t.told = None);
        }
        let steps = size.div_ceil(STEP).min(MOST / program.0.len()).max(1);
        for step in 0..steps {
            let offset = step * size / steps;
            let seconds = offset as f64 / f64::from(SAMPLE_RATE);
            for t in &mut program.0 {
                let to = t.at(run + seconds * tempo / 60.0, clock + seconds);
                t.last = (to + t.lag).clamp(0.0, 1.0);
                t.lag = if t.lag.abs() < SMALL { 0.0 } else { t.lag * LEFT };
                if t.told.is_none_or(|told| (told - t.last).abs() > SMALL) && self.points.len() < MOST {
                    self.points.push(AutomationEvent::new(t.slot, ParameterChange::new(t.knob, offset, t.last)));
                    t.told = Some(t.last);
                }
            }
        }
        &self.points
    }

    /// How that went.
    pub fn went(&mut self, played: bool, wrong: bool) {
        self.refused |= wrong && !self.points.is_empty();
        if !played {
            // It may never have got there.
            self.now.iter_mut().flat_map(|p| &mut p.0).for_each(|t| t.told = None);
        }
    }
}

// ---- Where the user has them, in what's saved ----

/// A plugin that's saved in the middle of a sweep says where its knobs are just then. So the user's own setting of each
/// that's moved goes after what it says, as in `…;12=0.5`.
pub(crate) fn with_own(said: &str, own: impl Iterator<Item = (u64, f64)>) -> String {
    let mut own: Vec<_> = own.collect();
    own.sort_by_key(|(knob, _)| *knob);
    own.into_iter().fold(said.to_owned(), |text, (knob, at)| format!("{text};{knob}={at}"))
}

/// What the plugin said itself.
pub(crate) fn said(text: &str) -> &str {
    text.split_once(';').map_or(text, |(said, _)| said)
}

/// The knobs that were moved, and where the user had them.
pub(crate) fn own_of(text: &str) -> Vec<(u64, f64)> {
    let one = |part: &str| {
        let (knob, at) = part.split_once('=')?;
        Some((knob.parse().ok()?, at.parse().ok().filter(|at| (0.0..=1.0).contains(at))?))
    };
    text.split(';').skip(1).filter_map(one).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: usize = 256;
    fn wave(every: f64, amount: f64) -> By {
        By { amount, how: How::Wave { shape: Shape::Smooth, every, free: false, up: false } }
    }
    fn still(at: f64, amount: f64) -> By {
        By { amount, how: How::Still { at } }
    }
    fn moves(by: Vec<By>) -> Vec<Moved> {
        vec![Moved { key: 5, knob: 12, by }, Moved { key: 6, knob: 1, by: vec![still(1.0, 1.0)] }]
    }
    /// Only the first of those plugins is there.
    fn program(by: Vec<By>, own: f64) -> Program {
        Program::new(&moves(by), |key| (key == 5).then_some(2), |_, _| Some(own))
    }
    fn beat(block: usize) -> Option<Beat> {
        let clock = (block * SIZE) as f64 / f64::from(SAMPLE_RATE);
        Some(Beat { at: 0.0, tempo: 120.0, playing: true, run: clock * 2.0, clock })
    }
    fn values(points: &[AutomationEvent]) -> Vec<f64> {
        points.iter().map(|p| p.change.value).collect()
    }

    #[test]
    fn a_wave_goes_round_the_users_own_setting() {
        let mut hand = Hand::new(Arc::default(), program(vec![wave(1.0, 0.2)], 0.5));
        let mut all = Vec::new();
        for block in 0..200 {
            let points = hand.next(SIZE, beat(block));
            assert!(points.windows(2).all(|p| p[0].change.offset < p[1].change.offset) && points.iter().all(|p| p.slot == 2 && p.change.offset < SIZE));
            all.extend(values(points));
            hand.went(true, false);
        }
        let (low, high) = all.iter().fold((1.0f64, 0.0f64), |(l, h), v| (l.min(*v), h.max(*v)));
        assert!((low - 0.3).abs() < 1e-3 && (high - 0.7).abs() < 1e-3, "{low} to {high}");
        // A beat takes half a second here, and it's at its highest after a quarter of that.
        let at = all.iter().position(|v| *v > 0.6999).unwrap() * STEP;
        assert!(at.abs_diff(SAMPLE_RATE as usize / 8) < 400, "{at}");
        assert!(all.windows(2).all(|v| (v[0] - v[1]).abs() < 0.01));
    }

    #[test]
    fn it_stays_on_the_knob_and_says_nothing_that_is_not_new() {
        let mut hand = Hand::new(Arc::default(), program(vec![still(1.0, 0.9), still(0.5, -0.1)], 0.5));
        assert_eq!(values(hand.next(SIZE, None)), [1.0]);
        hand.went(true, false);
        assert!(hand.next(SIZE, None).is_empty());
        hand.went(false, false);
        assert_eq!(values(hand.next(SIZE, None)), [1.0], "it's said again if it may have been missed");
        hand.went(false, true);
        assert!(hand.next(SIZE, None).is_empty(), "it isn't given again what it wouldn't have");
    }

    #[test]
    fn turning_something_glides_there() {
        let shelf = Arc::new(Shelf::default());
        let mut hand = Hand::new(shelf.clone(), program(vec![still(0.0, 0.5)], 0.2));
        assert_eq!(values(hand.next(SIZE, None)), [0.2]);
        hand.went(true, false);
        shelf.put(program(vec![still(1.0, 0.5)], 0.2));
        assert!(!shelf.is_taken());
        let mut all = vec![0.2];
        for _ in 0..30 {
            all.extend(values(hand.next(SIZE, None)));
            hand.went(true, false);
        }
        assert!(shelf.is_taken());
        assert!(all.windows(2).all(|v| (-1e-9..0.08).contains(&(v[1] - v[0]))), "{all:?}");
        assert!((all.last().unwrap() - 0.7).abs() < 1e-4);
        // With none left it says nothing.
        shelf.put(Program::default());
        assert!(hand.next(SIZE, None).is_empty());
    }

    #[test]
    fn a_great_many_knobs_are_told_less_often() {
        let many: Vec<Moved> = (0..900).map(|knob| Moved { key: 1, knob, by: vec![wave(0.25, 0.3)] }).collect();
        let mut hand = Hand::new(Arc::default(), Program::new(&many, |_| Some(0), |_, _| Some(0.5)));
        for block in 1..20 {
            let points = hand.next(1024, beat(block));
            assert!((900..=MOST).contains(&points.len()));
        }
    }

    #[test]
    fn every_shape_goes_all_the_way() {
        for shape in [Shape::Smooth, Shape::Pointed, Shape::Rising, Shape::Falling, Shape::Square] {
            let all: Vec<f64> = (0..1000).map(|i| shape.at(f64::from(i) / 1000.0)).collect();
            assert!(all.iter().all(|v| (-1.0..=1.0).contains(v)) && all.iter().any(|v| *v > 0.99) && all.iter().any(|v| *v < -0.99), "{shape:?}");
        }
        assert_eq!(How::Wave { shape: Shape::Falling, every: 1.0, free: true, up: true }.at(9.5, 3.25), 0.75, "one way, by the clock");
    }

    #[test]
    fn the_users_own_settings_are_kept_beside_the_plugins() {
        let text = with_own("QUJD", [(34, 0.25), (12, 0.123456789012345)].into_iter());
        assert_eq!(text, "QUJD;12=0.123456789012345;34=0.25");
        assert_eq!((said(&text), own_of(&text)), ("QUJD", vec![(12, 0.123456789012345), (34, 0.25)]));
        assert_eq!((said("QUJD"), own_of("QUJD;x=1;3;4=7;5=0.5")), ("QUJD", vec![(5, 0.5)]));
    }

    #[test]
    fn it_reads_what_the_screen_sends() {
        let text = r#"{"id":7,"moves":[{"key":5,"knob":12,"by":[{"amount":0.2,"how":{"kind":"wave","shape":"square","every":0.5}},{"amount":-0.3,"how":{"kind":"still","at":0.6}}]}]}"#;
        let moves: Moves = serde_json::from_str(text).unwrap();
        assert_eq!(moves.moves[0].by, [By { amount: 0.2, how: How::Wave { shape: Shape::Square, every: 0.5, free: false, up: false } }, still(0.6, -0.3)]);
    }
}
