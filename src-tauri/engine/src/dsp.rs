//! Small audio building blocks.

use signalsmith_stretch::Stretch;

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

/// Bends the timing of a sound, keeping its notes the same. `source` gives frames of it from
/// anywhere, and `at` says which second of it belongs at a second of the result.
pub fn stretch(source: impl Fn(i64, usize) -> Vec<Frame>, at: impl Fn(f64) -> f64, len: usize) -> Vec<Frame> {
    const RATE: f64 = SAMPLE_RATE as f64;
    let mut stretcher = Stretch::preset_default(2, SAMPLE_RATE);
    // The stretcher answers late, so it is fed that far ahead.
    let ahead_in = stretcher.input_latency() as f64;
    let ahead_out = stretcher.output_latency() as f64;
    let feed_until = |out: i64| (at((out as f64 + ahead_out) / RATE) * RATE + ahead_in).round() as i64;

    const BLOCK: usize = 256;
    let warm_up = 64 * BLOCK as i64;
    let mut result = Vec::with_capacity(len + BLOCK);
    let mut block = [[0.0f32; 2]; BLOCK];
    let mut out = -warm_up;
    let mut fed = feed_until(out);
    while out < len as i64 {
        let next = feed_until(out + BLOCK as i64);
        let input = source(fed, (next - fed) as usize);
        stretcher.process(input.as_flattened(), block.as_flattened_mut());
        if out >= 0 {
            result.extend_from_slice(&block);
        }
        fed = next;
        out += BLOCK as i64;
    }
    result.truncate(len);
    result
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
