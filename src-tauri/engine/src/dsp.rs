//! Small audio building blocks.

use crate::{Frame, SAMPLE_RATE};

/// The bass part of a signal. It runs forwards then backwards, so nothing shifts
/// in time and `signal - bass` is exactly the rest of the signal.
pub fn bass(input: &[Frame], cutoff_hz: f64) -> Vec<Frame> {
    let mut out = input.to_vec();
    lowpass(out.iter_mut(), cutoff_hz);
    lowpass(out.iter_mut().rev(), cutoff_hz);
    out
}

/// Second-order Butterworth low-pass, in place.
fn lowpass<'a>(frames: impl Iterator<Item = &'a mut Frame>, cutoff_hz: f64) {
    let w = std::f64::consts::TAU * cutoff_hz / SAMPLE_RATE as f64;
    let alpha = w.sin() / std::f64::consts::SQRT_2;
    let a0 = 1.0 + alpha;
    let b0 = (1.0 - w.cos()) / 2.0 / a0;
    let (b1, b2) = (2.0 * b0, b0);
    let (a1, a2) = (-2.0 * w.cos() / a0, (1.0 - alpha) / a0);
    let mut z = [[0.0f64; 2]; 2];
    for frame in frames {
        for (sample, z) in frame.iter_mut().zip(&mut z) {
            let x = *sample as f64;
            let y = b0 * x + z[0];
            z[0] = b1 * x - a1 * y + z[1];
            z[1] = b2 * x - a2 * y;
            *sample = y as f32;
        }
    }
}

/// Turns down only the moments that would distort, easing in and out around them.
pub fn limit(frames: &mut [Frame], ceiling: f32) {
    let look = SAMPLE_RATE as usize / 200; // 5 ms
    let release = (-1.0 / (0.08 * SAMPLE_RATE as f32)).exp();
    let mut gain: Vec<f32> = frames
        .iter()
        .map(|f| (ceiling / f[0].abs().max(f[1].abs()).max(1e-9)).min(1.0))
        .collect();
    if gain.iter().all(|g| *g >= 1.0) {
        return;
    }
    // Recover slowly after a peak, and duck smoothly just before one.
    for i in 1..gain.len() {
        gain[i] = gain[i].min(1.0 - (1.0 - gain[i - 1]) * release);
    }
    let attack = (-4.0 / look as f32).exp();
    for i in (0..gain.len() - 1).rev() {
        gain[i] = gain[i].min(1.0 - (1.0 - gain[i + 1]) * attack);
    }
    for (frame, g) in frames.iter_mut().zip(gain) {
        frame[0] *= g;
        frame[1] *= g;
    }
}
