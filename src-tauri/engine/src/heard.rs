//! Keeps the latest moment of sound, for the visuals to draw.

use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering::Relaxed};

use crate::Frame;

/// How many frames of sound are handed over for drawing.
pub const HEARD: usize = 1024;

/// Sound going round and round. One thread puts it in, and any can look. Left is in the
/// top half of each number and right in the bottom half.
pub struct Heard {
    frames: [AtomicU32; 2 * HEARD],
    to: AtomicUsize,
}

impl Default for Heard {
    fn default() -> Self {
        Self { frames: std::array::from_fn(|_| AtomicU32::new(0)), to: AtomicUsize::new(0) }
    }
}

impl Heard {
    pub fn hear(&self, [l, r]: Frame) {
        let to = self.to.load(Relaxed);
        let pack = |s: f32| (s.clamp(-1.0, 1.0) * 32_767.0) as i16 as u16 as u32;
        self.frames[to % self.frames.len()].store(pack(l) << 16 | pack(r), Relaxed);
        self.to.store(to.wrapping_add(1), Relaxed);
    }

    /// All of the left side then all of the right, as bytes where 128 is silence.
    pub fn bytes(&self) -> Vec<u8> {
        let from = self.to.load(Relaxed).wrapping_sub(HEARD);
        let read = |shift: u32| {
            (0..HEARD).map(move |i| {
                let both = self.frames[from.wrapping_add(i) % self.frames.len()].load(Relaxed);
                (((both >> shift) as u16 as i16 >> 8) + 128) as u8
            })
        };
        read(16).chain(read(0)).collect()
    }

    pub fn silence() -> Vec<u8> {
        vec![128; 2 * HEARD]
    }
}
