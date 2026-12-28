//! The five-band equaliser, and the limiter that stops boosted sound distorting.

use std::f64::consts::TAU;

use crate::{Frame, SAMPLE_RATE};

pub const BANDS: [f64; 5] = [60.0, 230.0, 910.0, 3600.0, 14000.0];
/// The most a band can be turned up or down, in decibels.
pub const MOST: f32 = 12.0;
/// The bands are two octaves apart, so each one covers about that much.
const Q: f64 = 0.7;

#[derive(Clone, Copy, Default)]
struct Band {
    gain: f32,
    b: [f64; 3],
    a: [f64; 2],
    z: [[f64; 2]; 2],
}

impl Band {
    fn set(&mut self, hz: f64, gain: f32) {
        self.gain = gain;
        let amp = 10f64.powf(gain as f64 / 40.0);
        let w = TAU * hz / SAMPLE_RATE as f64;
        let alpha = w.sin() / (2.0 * Q);
        let a0 = 1.0 + alpha / amp;
        self.b = [(1.0 + alpha * amp) / a0, -2.0 * w.cos() / a0, (1.0 - alpha * amp) / a0];
        self.a = [-2.0 * w.cos() / a0, (1.0 - alpha / amp) / a0];
    }

    fn run(&mut self, frame: &mut Frame) {
        for (s, z) in frame.iter_mut().zip(&mut self.z) {
            let x = *s as f64;
            let y = self.b[0] * x + z[0];
            z[0] = self.b[1] * x - self.a[0] * y + z[1];
            z[1] = self.b[2] * x - self.a[1] * y;
            *s = y as f32;
        }
    }
}

pub struct Eq([Band; 5]);

impl Default for Eq {
    fn default() -> Self {
        let mut bands = [Band::default(); 5];
        for (band, hz) in bands.iter_mut().zip(BANDS) {
            band.set(hz, 0.0);
        }
        Self(bands)
    }
}

impl Eq {
    /// Moves each band part of the way to `gains`. Called every few milliseconds, so
    /// dragging a slider is smooth.
    pub fn follow(&mut self, gains: [f32; 5]) {
        for ((band, hz), want) in self.0.iter_mut().zip(BANDS).zip(gains) {
            let want = want.clamp(-MOST, MOST);
            if band.gain != want {
                let gap = want - band.gain;
                band.set(hz, if gap.abs() < 0.05 { want } else { band.gain + gap * 0.3 });
            }
        }
    }

    pub fn run(&mut self, frame: &mut Frame) {
        for band in &mut self.0 {
            // A flat band changes nothing, so it only needs to run while it settles.
            if band.gain != 0.0 || band.z != [[0.0; 2]; 2] {
                band.run(frame);
                if band.gain == 0.0 && band.z.as_flattened().iter().all(|z| z.abs() < 1e-9) {
                    band.z = [[0.0; 2]; 2];
                }
            }
        }
    }
}

const LOOK: usize = SAMPLE_RATE as usize / 200; // 5 ms
const CEILING: f32 = 0.98;

/// Turns the sound down just before a peak that would distort. It hears 5 ms ahead by
/// holding the sound back that long.
pub struct Limiter {
    held: [Frame; LOOK],
    at: usize,
    gain: f32,
    /// The gain the loudest recent peak needs, and how long it still matters.
    need: f32,
    for_frames: usize,
}

impl Default for Limiter {
    fn default() -> Self {
        Self { held: [[0.0; 2]; LOOK], at: 0, gain: 1.0, need: 1.0, for_frames: 0 }
    }
}

impl Limiter {
    pub fn run(&mut self, frame: Frame) -> Frame {
        let need = (CEILING / frame[0].abs().max(frame[1].abs()).max(1e-9)).min(1.0);
        if need <= self.need {
            self.need = need;
            self.for_frames = LOOK;
        } else if self.for_frames > 0 {
            self.for_frames -= 1;
        } else {
            self.need = need;
        }
        let speed = if self.need < self.gain { 5.0 / LOOK as f32 } else { 1.0 / (0.08 * SAMPLE_RATE as f32) };
        self.gain += (self.need - self.gain) * speed;
        if self.need == 1.0 && self.gain > 0.9999 {
            self.gain = 1.0;
        }
        let out = std::mem::replace(&mut self.held[self.at], frame);
        self.at = (self.at + 1) % LOOK;
        out.map(|s| (s * self.gain).clamp(-1.0, 1.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Loudness change in decibels for a steady tone.
    fn change(hz: f64, gains: [f32; 5]) -> f64 {
        let mut eq = Eq::default();
        for _ in 0..200 {
            eq.follow(gains);
        }
        let (mut before, mut after) = (0.0, 0.0);
        for i in 0..SAMPLE_RATE as usize {
            let s = (TAU * hz * i as f64 / SAMPLE_RATE as f64).sin() as f32 * 0.1;
            let mut frame = [s, s];
            eq.run(&mut frame);
            if i > SAMPLE_RATE as usize / 2 {
                before += (s * s) as f64;
                after += (frame[0] * frame[0]) as f64;
            }
        }
        10.0 * (after / before).log10()
    }

    #[test]
    fn flat_changes_nothing() {
        let mut eq = Eq::default();
        for i in 0..1000 {
            let s = (i as f32 * 0.37).sin() * 0.9;
            let mut frame = [s, -s];
            eq.run(&mut frame);
            assert_eq!(frame, [s, -s]);
        }
    }

    #[test]
    fn each_band_moves_its_own_sound() {
        for (n, hz) in BANDS.into_iter().enumerate() {
            for gain in [12.0, -12.0] {
                let mut gains = [0.0; 5];
                gains[n] = gain;
                let moved = change(hz, gains);
                assert!((moved - gain as f64).abs() < 0.2, "{hz} Hz moved {moved:.1} dB");
                // Two bands away it is left almost alone.
                let far = change(BANDS[(n + 2) % 5], gains);
                assert!(far.abs() < 1.5, "{hz} Hz leaked {far:.1} dB");
            }
        }
    }

    #[test]
    fn boosted_sound_does_not_distort() {
        let mut limiter = Limiter::default();
        let mut loudest = 0.0f32;
        let mut jump = 0.0f32;
        let mut last = 0.0f32;
        for i in 0..SAMPLE_RATE as usize {
            // The level changes where the tone crosses zero, so the test adds no clicks itself.
            let burst = if (i / 8820) % 2 == 0 { 3.5 } else { 0.4 };
            let s = (TAU * 100.0 * i as f64 / SAMPLE_RATE as f64).sin() as f32 * burst;
            let out = limiter.run([s, s])[0];
            loudest = loudest.max(out.abs());
            jump = jump.max((out - last).abs());
            last = out;
        }
        assert!(loudest <= 1.0);
        assert!(jump < 0.06, "a click of {jump}");
    }

    #[test]
    fn quiet_sound_passes_through_the_limiter() {
        let mut limiter = Limiter::default();
        let sound: Vec<f32> = (0..2000).map(|i| (i as f32 * 0.21).sin() * 0.9).collect();
        let out: Vec<f32> = sound.iter().map(|s| limiter.run([*s, *s])[0]).collect();
        assert_eq!(&out[LOOK..], &sound[..2000 - LOOK]);
    }
}
