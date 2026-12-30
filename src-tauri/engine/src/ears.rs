//! Listens to a song for two things that help choose what goes with it: what key it's in,
//! and where someone is singing.

use std::{f32::consts::TAU, path::Path};

use anyhow::{anyhow, Result};
use beat_this::{Model as _, RtenRuntime, Runtime, Tensor};
use rustfft::{num_complex::Complex, FftPlanner};

use crate::{decode, Frame, SAMPLE_RATE};

/// How many seconds of a song each answer about singing covers.
pub const VOICE_STEP: f64 = 0.96;
/// Out of 255, how sure it has to be that someone is singing.
const SURE: u8 = 26;

/// Whether someone is singing at a time in the song, in seconds.
pub fn sings(voices: &[u8], at: f64) -> bool {
    at >= 0.0 && voices.get((at / VOICE_STEP) as usize).is_some_and(|v| *v >= SURE)
}

// ---- Singing ----

const VOICE_RATE: u32 = 16_000;
const WINDOW: usize = 400;
const HOP: usize = 160;
const FFT: usize = 512;
const BANDS: usize = 64;
/// Steps of 10 ms in each answer.
const STEPS: usize = 96;
/// Answers worked out at a time, which keeps the memory it takes small.
const BATCH: usize = 32;

/// Hears singing, rapping and talking.
pub struct Ears(<RtenRuntime as Runtime>::Model);

impl Ears {
    pub fn new(models: &Path) -> Result<Ears> {
        Ok(Ears(RtenRuntime.load_model(&models.join("voices.onnx"))?))
    }

    /// How sure it is that there's a voice, from 0 to 255, for each `VOICE_STEP` of the song.
    pub fn voices(&mut self, frames: &[Frame]) -> Result<Vec<u8>> {
        let mono: Vec<f32> = decode::resample(frames.to_vec(), SAMPLE_RATE, VOICE_RATE)?.iter().map(|f| (f[0] + f[1]) * 0.5).collect();
        let bands = mel_bands(&mono);
        let mut voices = Vec::new();
        for part in bands.chunks(BATCH * STEPS * BANDS) {
            let count = part.len() / (STEPS * BANDS);
            if count == 0 {
                break;
            }
            let input = Tensor { shape: vec![count, 1, STEPS, BANDS], data: part[..count * STEPS * BANDS].to_vec() };
            let found = self.0.run(&[("patches", &input)])?.remove("voices").ok_or_else(|| anyhow!("The singing finder gave no answer"))?;
            let kinds = found.data.len() / count;
            voices.extend(found.data.chunks(kinds).map(|sure| (sure.iter().copied().fold(0.0, f32::max) * 255.0) as u8));
        }
        Ok(voices)
    }
}

/// How loud each band of the sound is, on a log scale, every 10 ms.
fn mel_bands(mono: &[f32]) -> Vec<f32> {
    let mel = |hz: f32| 1127.0 * (1.0 + hz / 700.0).ln();
    let (low, high) = (mel(125.0), mel(7500.0));
    let edge = |i: usize| low + (high - low) * i as f32 / (BANDS + 1) as f32;
    let weights: Vec<Vec<(usize, f32)>> = (0..BANDS)
        .map(|band| {
            let (from, top, to) = (edge(band), edge(band + 1), edge(band + 2));
            let weight = |bin: usize| {
                let at = mel(bin as f32 * VOICE_RATE as f32 / FFT as f32);
                ((at - from) / (top - from)).min((to - at) / (to - top))
            };
            (1..=FFT / 2).map(|bin| (bin, weight(bin))).filter(|(_, w)| *w > 0.0).collect()
        })
        .collect();
    let window: Vec<f32> = (0..WINDOW).map(|i| 0.5 - 0.5 * (TAU * i as f32 / WINDOW as f32).cos()).collect();
    let fft = FftPlanner::new().plan_fft_forward(FFT);
    let mut spare = vec![Complex::default(); fft.get_inplace_scratch_len()];
    let mut work = vec![Complex::default(); FFT];
    let mut out = Vec::with_capacity(mono.len() / HOP * BANDS);
    for part in mono.windows(WINDOW).step_by(HOP) {
        work.fill(Complex::default());
        for ((w, s), x) in work.iter_mut().zip(part).zip(&window) {
            w.re = s * x;
        }
        fft.process_with_scratch(&mut work, &mut spare);
        out.extend(weights.iter().map(|band| (band.iter().map(|(bin, w)| work[*bin].norm() * w).sum::<f32>() + 0.001).ln()));
    }
    out
}

// ---- Keys ----

/// How much each note belongs in a major and a minor key, from its first note up. These are
/// Krumhansl and Kessler's, from asking people how well each one fitted.
const MAJOR: [f32; 12] = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR: [f32; 12] = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/// The key a song is in: 0 is C major, going up to 11 for B major, and then 12 is C minor and 23 is
/// B minor. `None` when there are hardly any notes in it, or they don't point to a key.
pub fn key(frames: &[Frame]) -> Option<u8> {
    const SIZE: usize = 16_384;
    let fft = FftPlanner::new().plan_fft_forward(SIZE);
    let window: Vec<f32> = (0..SIZE).map(|i| 0.5 - 0.5 * (TAU * i as f32 / SIZE as f32).cos()).collect();
    let bin = SAMPLE_RATE as f32 / SIZE as f32;
    let (low, high) = ((100.0 / bin) as usize, (2000.0 / bin) as usize);
    let mut spare = vec![Complex::default(); fft.get_inplace_scratch_len()];
    let mut work = vec![Complex::default(); SIZE];
    // How strong each tenth of a semitone is, counting from C, in every octave together.
    let mut tenths = [0.0f32; 120];
    for part in frames.chunks_exact(SIZE) {
        for ((w, f), x) in work.iter_mut().zip(part).zip(&window) {
            *w = Complex::new((f[0] + f[1]) * 0.5 * x, 0.0);
        }
        fft.process_with_scratch(&mut work, &mut spare);
        let level: Vec<f32> = work[..high + 2].iter().map(|c| c.norm()).collect();
        let loudest = level[low..high].iter().copied().fold(1e-3, f32::max);
        // Only the peaks are notes. Drums are spread out between them.
        for i in low..high {
            let (before, here, after) = (level[i - 1], level[i], level[i + 1]);
            if here <= before || here < after || here < loudest * 0.05 {
                continue;
            }
            let aside = 0.5 * (before - after) / (before - 2.0 * here + after).min(-1e-9);
            let note = 12.0 * ((i as f32 + aside) * bin / 261.6256).log2();
            tenths[(note * 10.0).round().rem_euclid(120.0) as usize % 120] += (here / loudest).sqrt();
        }
    }
    if tenths.iter().sum::<f32>() <= 0.0 {
        return None;
    }
    // Not every record is tuned the same, so first find how sharp or flat this one is.
    let (x, y) = tenths.iter().enumerate().fold((0.0, 0.0), |(x, y), (i, s)| {
        let turn = TAU * i as f32 / 10.0;
        (x + s * turn.cos(), y + s * turn.sin())
    });
    let sharp = (y.atan2(x) / TAU * 10.0).round() as i32;
    let mut notes = [0.0f32; 12];
    for (i, s) in tenths.iter().enumerate() {
        notes[((i as i32 - sharp + 5).rem_euclid(120) / 10) as usize] += s;
    }
    let fits = |key: usize| {
        let shape = if key < 12 { &MAJOR } else { &MINOR };
        alike(&std::array::from_fn(|i| notes[(i + key) % 12]), shape)
    };
    let best = (0..24).max_by(|a, b| fits(*a).total_cmp(&fits(*b)))?;
    (fits(best) > 0.4).then_some(best as u8)
}

/// How alike two shapes are, from -1 to 1.
fn alike(a: &[f32; 12], b: &[f32; 12]) -> f32 {
    let mean = |x: &[f32; 12]| x.iter().sum::<f32>() / 12.0;
    let (ma, mb) = (mean(a), mean(b));
    let sum = |f: &dyn Fn(usize) -> f32| (0..12).map(f).sum::<f32>();
    let size = (sum(&|i| (a[i] - ma).powi(2)) * sum(&|i| (b[i] - mb).powi(2))).sqrt();
    sum(&|i| (a[i] - ma) * (b[i] - mb)) / size.max(1e-9)
}

/// Whether two keys sound right together. They do when they're the same, when they share all their
/// notes, or when all but one is shared, which is one step round the wheel that DJs use.
pub fn keys_match(a: u8, b: u8) -> bool {
    let minor = |key: u8| key >= 12;
    let place = |key: u8| (u32::from(key % 12) + if minor(key) { 3 } else { 0 }) * 7 % 12;
    let apart = (place(a) + 12 - place(b)) % 12;
    apart == 0 || (minor(a) == minor(b) && (apart == 1 || apart == 11))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Chords, each a second long, given as semitones above C, `sharp` semitones out of tune.
    fn chords(chords: &[[i32; 3]], sharp: f32) -> Vec<Frame> {
        let rate = SAMPLE_RATE as usize;
        let mut noise = 1u32;
        (0..rate * 24)
            .map(|i| {
                let (t, chord) = (i as f32 / rate as f32, chords[i / rate % chords.len()]);
                let bass = chord[0] - 12;
                let tone = |note: i32, level: f32| {
                    let hz = 261.6256 * ((note as f32 + sharp) / 12.0).exp2();
                    (1..5).map(|h| level / h as f32 * (TAU * (hz * h as f32 * t).fract()).sin()).sum::<f32>()
                };
                noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let drum = (noise as f32 / u32::MAX as f32 - 0.5) * (-(t % 0.5) * 30.0).exp();
                let s = chord.iter().map(|n| tone(*n, 0.1)).sum::<f32>() + tone(bass, 0.15) + 0.5 * drum;
                [s, s]
            })
            .collect()
    }

    const IN_C: [[i32; 3]; 4] = [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]];
    const IN_A_MINOR: [[i32; 3]; 4] = [[9, 12, 16], [2, 5, 9], [4, 7, 11], [9, 12, 16]];

    fn up(song: [[i32; 3]; 4], by: i32) -> [[i32; 3]; 4] {
        song.map(|c| c.map(|n| n + by))
    }

    #[test]
    fn finds_the_key() {
        for by in 0..12 {
            assert_eq!(key(&chords(&up(IN_C, by), 0.0)), Some(by as u8), "major, up {by}");
            assert_eq!(key(&chords(&up(IN_A_MINOR, by), 0.0)), Some(12 + (9 + by as u8) % 12), "minor, up {by}");
        }
        assert_eq!(key(&chords(&IN_C, 0.3)), Some(0), "a sharp record");
        assert_eq!(key(&chords(&IN_C, -0.3)), Some(0), "a flat one");
        assert_eq!(key(&vec![[0.0; 2]; SAMPLE_RATE as usize * 10]), None, "silence has no key");
    }

    #[test]
    fn keys_that_go_together() {
        let (c, g, d, f, a_minor, e_minor, c_minor) = (0, 7, 2, 5, 21, 16, 12);
        for other in [c, g, f, a_minor] {
            assert!(keys_match(c, other) && keys_match(other, c), "{other}");
        }
        assert!(keys_match(a_minor, e_minor));
        for other in [d, e_minor, c_minor, 1, 6] {
            assert!(!keys_match(c, other), "{other}");
        }
        for key in 0..24 {
            assert_eq!((0..24).filter(|other| keys_match(key, *other)).count(), 4);
        }
    }

    #[test]
    fn singing_is_looked_up_by_time() {
        let voices = [0, 200, SURE - 1];
        assert!(!sings(&voices, 0.5) && sings(&voices, 1.0) && !sings(&voices, 2.0));
        assert!(!sings(&voices, 9.0) && !sings(&voices, -1.0), "nobody sings outside the song");
    }

    #[test]
    fn drums_and_chords_are_not_singing() {
        let mut ears = Ears::new(Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../models"))).unwrap();
        let voices = ears.voices(&chords(&IN_C, 0.0)).unwrap();
        assert_eq!(voices.len(), 24, "one for each {VOICE_STEP} seconds that are complete");
        assert!(voices.iter().all(|v| *v < SURE), "{voices:?}");
    }
}
