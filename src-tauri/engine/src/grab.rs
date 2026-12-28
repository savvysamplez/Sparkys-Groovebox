//! Keeps the last two minutes of sound, so something good can be saved after it was heard.

use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering::Relaxed};

use crate::{Frame, SAMPLE_RATE};

/// Sound as it's kept in memory and in files, which is half the size of a `Frame`.
pub type Small = [i16; 2];

/// The most that can be taken, in seconds.
pub const LONGEST: usize = 120;
/// A little more is kept, so the oldest part isn't written over while it's being copied.
const KEPT: usize = (LONGEST + 1) * SAMPLE_RATE as usize;
/// Nothing more is kept after this much silence, so what was playing isn't pushed out by it.
const GAP: usize = SAMPLE_RATE as usize;
const SILENCE: f32 = 1.0 / LOUDEST;
const LOUDEST: f32 = 32_768.0;

pub fn small(frame: Frame) -> Small {
    frame.map(|s| (s * LOUDEST).round() as i16) // too loud is kept as the loudest there is
}

pub fn full(small: Small) -> Frame {
    small.map(|s| s as f32 / LOUDEST)
}

/// Sound going round and round. One thread puts it in, and any can take a copy.
pub struct Grabber {
    /// Left is in the top half of each number and right in the bottom half.
    frames: Box<[AtomicU32]>,
    to: AtomicUsize,
    /// How many of the latest are silence.
    quiet: AtomicUsize,
}

impl Default for Grabber {
    fn default() -> Self {
        Self { frames: (0..KEPT).map(|_| AtomicU32::new(0)).collect(), to: AtomicUsize::new(0), quiet: AtomicUsize::new(0) }
    }
}

impl Grabber {
    pub fn hear(&self, frame: Frame) {
        if frame.iter().all(|s| s.abs() < SILENCE) {
            let quiet = self.quiet.load(Relaxed);
            if quiet >= GAP {
                return;
            }
            self.quiet.store(quiet + 1, Relaxed);
        } else {
            self.quiet.store(0, Relaxed);
        }
        let to = self.to.load(Relaxed);
        let [l, r] = small(frame);
        self.frames[to % KEPT].store((l as u16 as u32) << 16 | r as u16 as u32, Relaxed);
        self.to.store(to + 1, Relaxed);
    }

    /// A copy of the last so many seconds, up to when it went quiet. It's shorter if there
    /// hasn't been that much yet.
    pub fn take(&self, seconds: usize) -> Vec<Small> {
        let to = self.to.load(Relaxed).saturating_sub(self.quiet.load(Relaxed));
        let count = (seconds.min(LONGEST) * SAMPLE_RATE as usize).min(to);
        (to - count..to)
            .map(|i| {
                let both = self.frames[i % KEPT].load(Relaxed);
                [(both >> 16) as u16 as i16, both as u16 as i16]
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: usize = SAMPLE_RATE as usize;

    #[test]
    fn the_latest_sound_is_kept_and_silence_is_not() {
        let grabber = Grabber::default();
        assert!(grabber.take(60).is_empty());
        let play = |from: usize, count: usize| {
            for i in from..from + count {
                grabber.hear(full([(i % 30_000) as i16 + 1, -((i % 30_000) as i16) - 1]));
            }
        };
        play(0, RATE * 3);
        assert_eq!(grabber.take(60).len(), RATE * 3, "all there is");
        let last = grabber.take(1);
        assert_eq!(last.len(), RATE);
        assert_eq!(last[RATE - 1], [((RATE * 3 - 1) % 30_000) as i16 + 1, -(((RATE * 3 - 1) % 30_000) as i16) - 1]);

        // A long pause doesn't push it out.
        (0..RATE * 300).for_each(|_| grabber.hear([0.0; 2]));
        assert_eq!(grabber.take(1), last);

        play(0, RATE * 130);
        let all = grabber.take(500);
        assert_eq!(all.len(), RATE * LONGEST);
        assert_eq!(all[0][0], ((RATE * 10) % 30_000) as i16 + 1);
        assert!(all.windows(2).all(|w| w[1][0] == w[0][0] % 30_000 + 1), "in order, with nothing missing");
    }
}
