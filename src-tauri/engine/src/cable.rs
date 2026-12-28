//! Brings sound from other apps to the deck. Each app has a pipe: one thread puts its sound
//! in, and the sound card's thread takes it out. Neither ever waits for the other.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::*};

use crate::{Frame, SAMPLE_RATE};

/// How many apps can come through at once.
pub const PIPES: usize = 6;
const LONG: usize = 16_384;
const MASK: u64 = LONG as u64 - 1;
/// Windows hands sound over in pieces of 10 ms.
const PIECE: f64 = SAMPLE_RATE as f64 * 0.01;
const FADE: f32 = 1.0 / (0.005 * SAMPLE_RATE as f32);

pub struct Pipe {
    frames: Box<[AtomicU64]>,
    /// How many frames have ever been put in.
    to: AtomicU64,
    /// Something is putting sound in.
    pub open: AtomicBool,
}

impl Default for Pipe {
    fn default() -> Self {
        Self { frames: (0..LONG).map(|_| AtomicU64::new(0)).collect(), to: AtomicU64::new(0), open: AtomicBool::new(false) }
    }
}

impl Pipe {
    pub fn give(&self, sound: impl Iterator<Item = Frame>) {
        let mut to = self.to.load(Relaxed);
        for [l, r] in sound {
            self.frames[(to & MASK) as usize].store((l.to_bits() as u64) << 32 | r.to_bits() as u64, Relaxed);
            to += 1;
        }
        self.to.store(to, Release);
    }

    fn get(&self, at: u64) -> Frame {
        let both = self.frames[(at & MASK) as usize].load(Relaxed);
        [f32::from_bits((both >> 32) as u32), f32::from_bits(both as u32)]
    }
}

/// Takes sound out of one pipe, a little behind where it's going in.
#[derive(Default)]
struct Tap {
    running: bool,
    at: f64,
    rate: f64,
    /// How far behind it stays: enough for each piece that's asked for, and to `spare`,
    /// which grows if sound comes late.
    behind: f64,
    spare: f64,
    asked: f64,
    /// How far behind it has really been lately.
    usual: f64,
    gain: f32,
    /// How many frames are left before it has to stop, once it's running dry.
    left: Option<usize>,
    /// How much there was to spare before it ran dry, and how long it's waited since.
    waited: (f64, f64),
}

/// All the pipes, as the deck hears them.
#[derive(Default)]
pub struct Taps([Tap; PIPES]);

impl Taps {
    /// Call once for each piece the sound card asks for, before `add`.
    pub fn ready(&mut self, pipes: &[Pipe; PIPES], frames: usize) {
        if frames == 0 {
            return;
        }
        for (tap, pipe) in self.0.iter_mut().zip(pipes) {
            tap.ready(pipe, frames as f64);
        }
    }

    pub fn sounding(&self) -> bool {
        self.0.iter().any(|t| t.running)
    }

    /// Adds what the apps are playing.
    pub fn add(&mut self, pipes: &[Pipe; PIPES], out: &mut [Frame]) {
        for (tap, pipe) in self.0.iter_mut().zip(pipes).filter(|(t, _)| t.running) {
            tap.add(pipe, out);
        }
    }
}

impl Tap {
    fn ready(&mut self, pipe: &Pipe, frames: f64) {
        let to = pipe.to.load(Acquire) as f64;
        if !pipe.open.load(Relaxed) {
            *self = Self::default();
            return;
        }
        if self.left.take().is_some() {
            // It ran dry, so it starts again a bit further behind.
            self.waited = (self.spare, 0.0);
            self.spare = (self.spare + 0.004 * SAMPLE_RATE as f64).min(0.1 * SAMPLE_RATE as f64);
            (self.running, self.at) = (false, to);
        }
        if !self.running {
            // Sound cards often start by asking for a lot at once, which isn't what they'll go on asking for.
            let steady = (std::mem::replace(&mut self.asked, frames) - frames).abs() < frames * 0.5;
            // It waits for new sound, not what was left from last time.
            if self.rate == 0.0 {
                (self.at, self.rate) = (to, 1.0);
            }
            self.waited.1 += frames;
            if self.waited.1 > 0.2 * SAMPLE_RATE as f64 {
                self.spare = self.waited.0; // it had stopped, and wasn't only late
            }
            // Enough for this piece, for one that's just about to come, and a little over.
            self.behind = frames + PIECE + 0.003 * SAMPLE_RATE as f64 + self.spare;
            if steady && to - self.at >= self.behind {
                self.waited = (self.spare, 0.0);
                (self.running, self.at, self.usual, self.gain, self.rate) = (true, to - self.behind, self.behind, 0.0, 1.0);
            }
            return;
        }
        let left = to - self.at;
        if left < frames + 3.0 {
            self.left = Some(((left - 3.0) / self.rate).max(0.0) as usize);
        } else if left > self.behind + 0.06 * SAMPLE_RATE as f64 {
            (self.at, self.usual, self.gain) = (to - self.behind, self.behind, 0.0);
        } else {
            // Two sound devices never run at quite the same speed.
            self.usual += (left - self.usual) * 0.02;
            let away = self.usual - self.behind;
            let near = PIECE * if self.rate == 1.0 { 0.75 } else { 0.1 };
            self.rate = if away.abs() < near { 1.0 } else { 1.0 + 0.002 * away.signum() };
        }
    }

    fn add(&mut self, pipe: &Pipe, out: &mut [Frame]) {
        for frame in out {
            let mut end = 1.0;
            if let Some(left) = &mut self.left {
                if *left == 0 {
                    return;
                }
                *left -= 1;
                end = (*left as f32 * FADE).min(1.0);
            }
            let whole = self.at.floor();
            let (part, i) = ((self.at - whole) as f32, whole as u64);
            let sound = if part == 0.0 {
                pipe.get(i)
            } else {
                let [a, b, c, d] = [pipe.get(i.saturating_sub(1)), pipe.get(i), pipe.get(i + 1), pipe.get(i + 2)];
                std::array::from_fn(|s| {
                    let (up, down) = ((c[s] - a[s]) * 0.5, (d[s] - b[s]) * 0.5);
                    let gap = c[s] - b[s];
                    b[s] + part * (up + part * (3.0 * gap - 2.0 * up - down + part * (up + down - 2.0 * gap)))
                })
            };
            self.gain += (1.0 - self.gain) * FADE;
            *frame = [frame[0] + sound[0] * self.gain * end, frame[1] + sound[1] * self.gain * end];
            self.at += self.rate;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Puts a tone in on one clock and takes it out on another, and gives back what came out.
    fn through(ask: usize, speed: f64, seconds: f64, late: impl Fn(usize) -> f64) -> (Vec<f32>, f64) {
        let pipes: [Pipe; PIPES] = Default::default();
        pipes[2].open.store(true, Relaxed);
        let (mut taps, mut out, mut put) = (Taps::default(), Vec::new(), 0usize);
        let mut most = 0.0f64;
        for turn in 0..(seconds * SAMPLE_RATE as f64 / ask as f64) as usize {
            let now = (turn * ask) as f64 * speed;
            while (put as f64 + 1.0) * PIECE + late(put) <= now {
                pipes[2].give((0..441).map(|i| { let s = ((put * 441 + i) as f64 * 0.05).sin() as f32 * 0.5; [s, -s] }));
                put += 1;
            }
            let mut piece = vec![[0.0; 2]; ask];
            taps.ready(&pipes, ask);
            for part in piece.chunks_mut(64) {
                taps.add(&pipes, part);
            }
            if taps.sounding() {
                most = most.max(put as f64 * PIECE - taps.0[2].at);
            }
            out.extend(piece.iter().map(|f| { assert_eq!(f[0], -f[1]); f[0] }));
        }
        (out, most)
    }

    fn steps(sound: &[f32]) -> f32 {
        sound.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f32::max)
    }

    #[test]
    fn sound_comes_through_whole_and_soon() {
        for ask in [128, 441, 480, 1024] {
            let (out, behind) = through(ask, 1.0, 4.0, |_| 0.0);
            let half = &out[out.len() / 2..];
            assert!(half.iter().any(|s| s.abs() > 0.499) && steps(half) < 0.0252, "{ask}: {}", steps(half));
            assert!(steps(&out) < 0.03, "{ask}: it comes in without a click");
            assert!(behind / SAMPLE_RATE as f64 <= 0.024 + ask as f64 / SAMPLE_RATE as f64, "{ask}: {behind}");
        }
    }

    #[test]
    fn it_keeps_up_with_a_device_that_runs_fast_or_slow() {
        for speed in [0.9992, 1.0008] {
            let (out, behind) = through(480, speed, 60.0, |_| 0.0);
            assert!(steps(&out[20_000..]) < 0.0254, "{speed}: {}", steps(&out[20_000..]));
            assert!(behind < 0.05 * SAMPLE_RATE as f64, "{speed}: {behind}");
        }
    }

    #[test]
    fn late_sound_makes_one_gap_and_then_it_allows_for_it() {
        // Every so often a piece is 12 ms late.
        let (out, _) = through(480, 1.0, 20.0, |n| if n % 50 == 49 { 0.012 * SAMPLE_RATE as f64 } else { 0.0 });
        let gaps = |sound: &[f32]| sound.windows(40).filter(|w| w.iter().all(|s| *s == 0.0)).count();
        assert!(gaps(&out[10_000..out.len() / 2]) > 0 && steps(&out) < 0.03, "it fades out and in, without a click: {}", steps(&out));
        assert_eq!(gaps(&out[out.len() / 2..]), 0);
        assert!(steps(&out[out.len() / 2..]) < 0.0252);
    }

    #[test]
    fn a_big_first_request_and_a_pause_dont_leave_it_further_behind() {
        let pipes: [Pipe; PIPES] = Default::default();
        pipes[0].open.store(true, Relaxed);
        let mut taps = Taps::default();
        taps.ready(&pipes, 1036);
        let mut turn = |sound: bool| {
            if sound {
                pipes[0].give((0..441).map(|_| [0.5; 2]));
            }
            taps.ready(&pipes, 441);
            taps.add(&pipes, &mut [[0.0; 2]; 441]);
            taps.0[0].behind
        };
        let first = (0..20).map(|_| turn(true)).last().unwrap();
        assert!(first < 0.024 * SAMPLE_RATE as f64, "{first}");
        for _ in 0..5 {
            (0..80).for_each(|i| assert!(turn(i >= 60) > 0.0));
        }
        assert_eq!(turn(true), first);
    }

    #[test]
    fn a_closed_pipe_is_silent() {
        let pipes: [Pipe; PIPES] = Default::default();
        let mut taps = Taps::default();
        pipes[0].give((0..5000).map(|_| [0.5; 2]));
        let mut out = [[0.0; 2]; 64];
        taps.ready(&pipes, 64);
        taps.add(&pipes, &mut out);
        assert!(!taps.sounding() && out == [[0.0; 2]; 64]);
        pipes[0].open.store(true, Relaxed);
        taps.ready(&pipes, 64);
        assert!(!taps.sounding(), "what was left from before isn't played");
    }
}
