//! The equalisers with 5 and 18 bands, and the limiter that stops boosted sound distorting.

use std::f64::consts::TAU;

use crate::{Frame, SAMPLE_RATE};

pub const FEW: usize = 5;
pub const MANY: usize = 18;
const ALL: usize = FEW + MANY;
/// The five bands and then the eighteen. Only one set is in use at a time.
pub const BANDS: [f64; ALL] = [
    60.0, 230.0, 910.0, 3600.0, 14000.0, //
    55.0, 77.0, 110.0, 156.0, 220.0, 311.0, 440.0, 622.0, 880.0, 1200.0, 1800.0, 2500.0, 3500.0, 5000.0, 7000.0, 10000.0, 14000.0, 20000.0,
];
/// The most a slider can turn its band up or down, in decibels.
pub const MOST: f32 = 12.0;
/// A filter may have to do more than its slider says, to make up for its neighbours.
const HARDEST: f32 = 24.0;

/// Each band covers about as much as there is between it and the next: two octaves, or half of one.
fn q(band: usize) -> f64 {
    if band < FEW { 0.7 } else { 2.6 }
}

#[derive(Clone, Copy, Default)]
struct Band {
    gain: f32,
    b: [f64; 3],
    a: [f64; 2],
    z: [[f64; 2]; 2],
}

impl Band {
    fn new(band: usize, gain: f32) -> Self {
        let mut new = Self::default();
        new.set(band, gain);
        new
    }

    fn set(&mut self, band: usize, gain: f32) {
        self.gain = gain;
        let amp = 10f64.powf(gain as f64 / 40.0);
        let w = TAU * BANDS[band] / SAMPLE_RATE as f64;
        let alpha = w.sin() / (2.0 * q(band));
        let a0 = 1.0 + alpha / amp;
        self.b = [(1.0 + alpha * amp) / a0, -2.0 * w.cos() / a0, (1.0 - alpha * amp) / a0];
        self.a = [-2.0 * w.cos() / a0, (1.0 - alpha / amp) / a0];
    }

    /// How much it changes a steady tone, in decibels.
    fn change(&self, hz: f64) -> f64 {
        let w = TAU * hz / SAMPLE_RATE as f64;
        let size = |[a, b, c]: [f64; 3]| (a + b * w.cos() + c * (2.0 * w).cos()).powi(2) + (b * w.sin() + c * (2.0 * w).sin()).powi(2);
        10.0 * (size(self.b) / size([1.0, self.a[0], self.a[1]])).log10()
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

/// What every filter has to do, for either set of sliders. The eighteen bands reach into each
/// other, so they're worked out together, until each slider gets what it says.
pub fn gains(few: &[f32; FEW], many: Option<&[f32; MANY]>) -> [f32; ALL] {
    let mut gains = [0.0; ALL];
    let Some(many) = many else {
        gains[..FEW].copy_from_slice(&few.map(|g| g.clamp(-MOST, MOST)));
        return gains;
    };
    let want = many.map(|g| g.clamp(-MOST, MOST));
    if want == [0.0; MANY] {
        return gains;
    }
    let mut bands: [Band; MANY] = std::array::from_fn(|i| Band::new(FEW + i, want[i]));
    for _ in 0..40 {
        for i in 0..MANY {
            let gets: f64 = bands.iter().map(|b| b.change(BANDS[FEW + i])).sum();
            let gain = bands[i].gain + want[i] - gets as f32;
            bands[i].set(FEW + i, gain.clamp(-HARDEST, HARDEST));
        }
    }
    for (gain, band) in gains[FEW..].iter_mut().zip(bands) {
        // What's too little to hear isn't worth a filter.
        *gain = if band.gain.abs() < 0.02 { 0.0 } else { band.gain };
    }
    gains
}

pub struct Eq([Band; ALL]);

impl Default for Eq {
    fn default() -> Self {
        Self(std::array::from_fn(|i| Band::new(i, 0.0)))
    }
}

impl Eq {
    /// Moves each band part of the way to `gains`. Called every few milliseconds, so
    /// dragging a slider is smooth.
    pub fn follow(&mut self, gains: [f32; ALL]) {
        for (i, (band, want)) in self.0.iter_mut().zip(gains).enumerate() {
            if band.gain != want {
                let gap = want - band.gain;
                band.set(i, if gap.abs() < 0.05 { want } else { band.gain + gap * 0.3 });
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

    fn few(gains: [f32; FEW]) -> [f32; ALL] {
        super::gains(&gains, None)
    }

    /// Loudness change in decibels for a steady tone.
    fn change(hz: f64, gains: [f32; ALL]) -> f64 {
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
        for (n, hz) in BANDS[..FEW].iter().copied().enumerate() {
            for gain in [12.0, -12.0] {
                let mut gains = [0.0; 5];
                gains[n] = gain;
                let moved = change(hz, few(gains));
                assert!((moved - gain as f64).abs() < 0.2, "{hz} Hz moved {moved:.1} dB");
                // Two bands away it is left almost alone.
                let far = change(BANDS[(n + 2) % 5], few(gains));
                assert!(far.abs() < 1.5, "{hz} Hz leaked {far:.1} dB");
            }
        }
    }

    #[test]
    fn each_of_the_eighteen_gives_what_it_says() {
        let slope: [f32; MANY] = std::array::from_fn(|i| 12.0 - i as f32 * 24.0 / 17.0);
        let wavy: [f32; MANY] = std::array::from_fn(|i| ((i as f32 * 0.8).sin() * 9.0).round());
        let mut one = [0.0; MANY];
        one[8] = 6.0;
        for want in [slope, wavy, one, [12.0; MANY], [-12.0; MANY]] {
            let gains = super::gains(&[12.0; FEW], Some(&want));
            assert_eq!(gains[..FEW], [0.0; FEW], "the five rest");
            for i in (0..MANY).step_by(3) {
                let moved = change(BANDS[FEW + i], gains);
                assert!((moved - want[i] as f64).abs() < 0.3, "{} Hz moved {moved:.1} and not {} dB", BANDS[FEW + i], want[i]);
            }
        }
        // Between two bands that are the same, it doesn't sag or bulge much.
        let between = change(1_000.0, super::gains(&[0.0; FEW], Some(&[12.0; MANY])));
        assert!((between - 12.0).abs() < 1.5, "{between:.1} dB");
        assert_eq!(super::gains(&[3.0; FEW], Some(&[0.0; MANY])), [0.0; ALL]);
        // Even the worst there could be stays within reason.
        let zigzag = super::gains(&[0.0; FEW], Some(&std::array::from_fn(|i| if i % 2 == 0 { 12.0 } else { -12.0 })));
        assert!(zigzag.iter().all(|g| g.is_finite() && g.abs() <= HARDEST));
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
