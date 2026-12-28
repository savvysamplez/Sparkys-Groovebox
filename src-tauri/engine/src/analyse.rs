//! Finds the beats, accurately enough to line two songs up.
//!
//! The beat model says roughly where each beat is, to about 20 ms. That isn't tight
//! enough for two kick drums to sound like one, so the beats are smoothed into an
//! even grid, and the grid is then slid onto the actual drum hits.

use std::path::Path;

use anyhow::Result;
use beat_this::{BeatThis, RtenRuntime};

use crate::{Frame, SAMPLE_RATE};

type Model = <RtenRuntime as beat_this::Runtime>::Model;

pub struct Analyser(BeatThis<Model>);

/// An unbroken run of beats, as times in seconds.
#[derive(Clone, Debug, PartialEq)]
pub struct Beats {
    pub times: Vec<f64>,
    /// Beats in a bar: 3 or 4.
    pub per_bar: usize,
    /// `is_bar[i]` is true when beat `i` is the first of a bar.
    pub is_bar: Vec<bool>,
    pub bpm: f64,
}

impl Analyser {
    pub fn new(models: &Path) -> Result<Self> {
        Ok(Self(BeatThis::new(
            &RtenRuntime,
            &models.join("mel_spectrogram.onnx"),
            &models.join("beat_this_small.onnx"),
        )?))
    }

    pub fn beats(&mut self, frames: &[Frame]) -> Result<Option<Beats>> {
        self.at_least(32, frames)
    }

    /// The same for part of a song, where fewer beats have to do.
    pub fn beats_of_part(&mut self, frames: &[Frame]) -> Result<Option<Beats>> {
        self.at_least(12, frames)
    }

    fn at_least(&mut self, fewest: usize, frames: &[Frame]) -> Result<Option<Beats>> {
        let mono: Vec<f32> = frames.iter().map(|f| (f[0] + f[1]) * 0.5).collect();
        let onsets = onset_strength(&mono);
        let found = self.0.analyze_owned(mono, SAMPLE_RATE)?;
        Ok(build_grid(&found.beats, &found.downbeats, &onsets, fewest))
    }
}

fn build_grid(beats: &[f32], downbeats: &[f32], onsets: &[f32], fewest: usize) -> Option<Beats> {
    let raw: Vec<f64> = beats.iter().map(|b| *b as f64).collect();
    if raw.len() < fewest {
        return None;
    }
    let mut gaps: Vec<f64> = raw.windows(2).map(|w| w[1] - w[0]).collect();
    gaps.sort_by(f64::total_cmp);
    let typical = gaps[gaps.len() / 2];

    // Number the beats, leaving room for missed ones and dropping doubled ones.
    // `raw_at[i]` is where the model put beat `i`, if it found it.
    let mut raw_at: Vec<Option<f64>> = vec![Some(raw[0])];
    let mut last = raw[0];
    let mut gap = typical;
    for &t in &raw[1..] {
        let step = ((t - last) / gap).round() as usize;
        if step == 0 {
            continue;
        }
        let this_gap = (t - last) / step as f64;
        if step <= 2 && (this_gap / typical - 1.0).abs() < 0.2 {
            gap = 0.8 * gap + 0.2 * this_gap;
        }
        raw_at.resize(raw_at.len() + step - 1, None);
        raw_at.push(Some(t));
        last = t;
    }
    if raw_at.iter().flatten().count() * 10 < raw_at.len() * 7 {
        return None; // more than 30% of beats are guesses
    }

    // Music made to a click fits one straight line. Anything played by hand is
    // smoothed over a few bars instead, so the grid follows the drummer.
    let whole = fit_line(&raw_at, 0, raw_at.len());
    let misses: Vec<bool> = raw_at
        .iter()
        .enumerate()
        .filter_map(|(i, t)| t.map(|t| (t - whole.at(i)).abs() > 0.025))
        .collect();
    // A few stray beats are fine, mostly guesses made in a quiet intro or ending.
    // Several in a row mean the tempo really moved.
    let longest_run = misses.split(|m| !m).map(<[bool]>::len).max().unwrap_or(0);
    let steady = longest_run <= 4 && misses.iter().filter(|m| **m).count() * 20 <= misses.len();
    let mut times: Vec<f64> = (0..raw_at.len())
        .map(|i| {
            if steady {
                whole.at(i)
            } else {
                fit_line(&raw_at, i.saturating_sub(8), (i + 9).min(raw_at.len())).at(i)
            }
        })
        .collect();
    if steady {
        for _ in 0..2 {
            align_line(&mut times, onsets);
        }
    } else {
        let slides: Vec<f64> = (0..times.len())
            .map(|i| best_slide(&times[i.saturating_sub(12)..(i + 13).min(times.len())], onsets))
            .collect();
        for (i, t) in times.iter_mut().enumerate() {
            let near = &slides[i.saturating_sub(6)..(i + 7).min(slides.len())];
            *t += near.iter().sum::<f64>() / near.len() as f64;
        }
    }
    if times.windows(2).any(|w| w[1] <= w[0]) {
        return None;
    }

    let (per_bar, is_bar) = find_bars(&times, downbeats);
    let mut spans: Vec<f64> = times.windows(9).map(|w| w[8] - w[0]).collect();
    spans.sort_by(f64::total_cmp);
    let bpm = 60.0 * 8.0 / spans[spans.len() / 2];
    Some(Beats { times, per_bar, is_bar, bpm })
}

struct Line {
    start: f64,
    slope: f64,
}

impl Line {
    fn at(&self, i: usize) -> f64 {
        self.start + self.slope * i as f64
    }
}

/// Least-squares line through beats `from..to`, refitted once without the outliers.
fn fit_line(raw_at: &[Option<f64>], from: usize, to: usize) -> Line {
    let mut points: Vec<(f64, f64)> =
        (from..to).filter_map(|i| raw_at[i].map(|t| (i as f64, t))).collect();
    let fit = |p: &[(f64, f64)]| {
        let n = p.len() as f64;
        let (mx, my) = (p.iter().map(|p| p.0).sum::<f64>() / n, p.iter().map(|p| p.1).sum::<f64>() / n);
        let slope = p.iter().map(|p| (p.0 - mx) * (p.1 - my)).sum::<f64>()
            / p.iter().map(|p| (p.0 - mx).powi(2)).sum::<f64>().max(1e-9);
        Line { start: my - slope * mx, slope }
    };
    let first = fit(&points);
    let error = |l: &Line, p: &(f64, f64)| (p.1 - l.start - l.slope * p.0).abs();
    let mut errors: Vec<f64> = points.iter().map(|p| error(&first, p)).collect();
    errors.sort_by(f64::total_cmp);
    let allowed = (errors[errors.len() / 2] * 3.0).max(0.015);
    points.retain(|p| error(&first, p) <= allowed);
    if points.len() >= 4 { fit(&points) } else { first }
}

/// Onset strength is measured this often.
const HOP: usize = 64;
const HOP_SECONDS: f64 = HOP as f64 / SAMPLE_RATE as f64;

/// How sharply the sound gets louder at each moment. Drum hits stand out as spikes.
fn onset_strength(mono: &[f32]) -> Vec<f32> {
    let energy: Vec<f32> = (0..mono.len() / HOP)
        .map(|h| {
            let from = h * HOP;
            let window = &mono[from..(from + HOP * 2).min(mono.len())];
            (window.iter().map(|s| s * s).sum::<f32>() / window.len() as f32 + 1e-6).ln()
        })
        .collect();
    (0..energy.len())
        .map(|i| {
            let before = energy[i.saturating_sub(4)..i].iter().copied().fold(f32::MIN, f32::max);
            if i < 4 { 0.0 } else { (energy[i] - before).clamp(0.0, 4.0) }
        })
        .collect()
}

/// How far to move `times` (up to 30 ms either way) so they sit on the drum hits.
fn best_slide(times: &[f64], onsets: &[f32]) -> f64 {
    let reach = (0.030 / HOP_SECONDS) as i64;
    let score = |slide: i64| -> f32 {
        times
            .iter()
            .map(|t| {
                let at = (t / HOP_SECONDS).round() as i64 + slide;
                (-1..=1)
                    .filter_map(|k| onsets.get(usize::try_from(at + k).ok()?))
                    .copied()
                    .fold(0.0, f32::max)
            })
            .sum::<f32>()
    };
    let scores: Vec<f32> = (-reach..=reach).map(score).collect();
    let best = scores.iter().copied().fold(0.0, f32::max);
    let average = scores.iter().sum::<f32>() / scores.len() as f32;
    if best < average * 1.5 {
        return 0.0; // no clear hits here, so trust the model
    }
    // The middle of the flat top around the best score.
    let top: Vec<f64> = (-reach..=reach)
        .zip(&scores)
        .filter(|(_, s)| **s > best * 0.97)
        .map(|(slide, _)| slide as f64)
        .collect();
    top.iter().sum::<f64>() / top.len() as f64 * HOP_SECONDS
}

/// Slides each part of a steady song onto its hits, then refits one straight line,
/// which corrects the tempo as well as the position.
fn align_line(times: &mut [f64], onsets: &[f32]) {
    let moved: Vec<Option<f64>> = times
        .chunks(16)
        .flat_map(|part| {
            let slide = best_slide(part, onsets);
            part.iter().map(move |t| Some(t + slide)).collect::<Vec<_>>()
        })
        .collect();
    let line = fit_line(&moved, 0, moved.len());
    for (i, t) in times.iter_mut().enumerate() {
        *t = line.at(i);
    }
}

/// Decides which beats start a bar by a vote among the nearby downbeats.
fn find_bars(times: &[f64], downbeats: &[f32]) -> (usize, Vec<bool>) {
    let nearest = |t: f64| {
        let after = times.partition_point(|b| *b < t);
        match after {
            0 => 0,
            n if n == times.len() => n - 1,
            n if t - times[n - 1] < times[n] - t => n - 1,
            n => n,
        }
    };
    let bars: Vec<usize> = downbeats.iter().map(|d| nearest(*d as f64)).collect();
    let count = |gap: usize| bars.windows(2).filter(|w| w[1] - w[0] == gap).count();
    let per_bar = if count(3) + count(6) > count(4) + count(2) + count(8) { 3 } else { 4 };

    let is_bar = (0..times.len())
        .map(|i| {
            let mut votes = [0usize; 4];
            let from = bars.partition_point(|b| *b + 32 < i);
            for b in bars[from..].iter().take_while(|b| **b <= i + 32) {
                votes[b % per_bar] += 1;
            }
            let winner = (0..per_bar).max_by_key(|p| (votes[*p], per_bar - p)).unwrap_or(0);
            i % per_bar == winner
        })
        .collect();
    (per_bar, is_bar)
}

impl Beats {
    /// Packs the beats up small, to save them.
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut bytes = vec![self.per_bar as u8];
        bytes.extend(self.bpm.to_le_bytes());
        for (time, is_bar) in self.times.iter().zip(&self.is_bar) {
            bytes.extend(time.to_le_bytes());
            bytes.push(*is_bar as u8);
        }
        bytes
    }

    /// `None` when the saved beats are damaged, so they need finding again.
    pub fn from_bytes(bytes: &[u8]) -> Option<Beats> {
        let number = |b: &[u8]| Some(f64::from_le_bytes(b.try_into().ok()?));
        let (per_bar, rest) = bytes.split_first()?;
        let (bpm, rest) = (number(rest.get(..8)?)?, rest.get(8..)?);
        let times: Vec<f64> = rest.chunks_exact(9).map(|b| number(&b[..8])).collect::<Option<_>>()?;
        let is_bar = rest.chunks_exact(9).map(|b| b[8] != 0).collect();
        let sound = rest.len() % 9 == 0
            && times.len() >= 32
            && times.windows(2).all(|w| w[0] < w[1])
            && matches!(per_bar, 3 | 4)
            && bpm > 0.0;
        sound.then_some(Beats { times, per_bar: *per_bar as usize, is_bar, bpm })
    }

    /// The time of a beat position, which can fall between two beats or past either end.
    pub fn at(&self, position: f64) -> f64 {
        let last = self.times.len() - 1;
        let i = (position.floor().max(0.0) as usize).min(last - 1);
        self.times[i] + (position - i as f64) * (self.times[i + 1] - self.times[i])
    }

    /// The beat position at a time, which is the opposite of `at`.
    pub fn position(&self, time: f64) -> f64 {
        let i = self.times.partition_point(|t| *t <= time).clamp(1, self.times.len() - 1) - 1;
        i as f64 + (time - self.times[i]) / (self.times[i + 1] - self.times[i])
    }

    /// How long the beat at a beat position is, in seconds.
    pub fn gap(&self, position: f64) -> f64 {
        let i = (position.floor().max(0.0) as usize).min(self.times.len() - 2);
        self.times[i + 1] - self.times[i]
    }

    /// Average tempo over `count` beats from beat `from`.
    pub fn bpm_over(&self, from: usize, count: usize) -> f64 {
        let to = (from + count).min(self.times.len() - 1);
        let from = from.min(to - 1);
        60.0 * (to - from) as f64 / (self.times[to] - self.times[from])
    }

    /// True when `count` beats from beat `from` are even, and near the song's usual tempo.
    /// Loose intros and endings fail this, and mixing over them sounds wrong.
    pub fn is_steady(&self, from: usize, count: usize) -> bool {
        let Some(times) = self.times.get(from..=from + count) else {
            return false;
        };
        let usual = (times[count] - times[0]) / count as f64;
        (60.0 / usual / self.bpm - 1.0).abs() < 0.03
            && times.windows(2).all(|w| ((w[1] - w[0]) / usual - 1.0).abs() < 0.04)
    }

    /// The user's corrections: move every beat, and move the start of the bar.
    pub fn adjusted(&self, nudge_ms: f64, bar_shift: usize) -> Beats {
        let mut beats = self.clone();
        beats.times.iter_mut().for_each(|t| *t += nudge_ms / 1000.0);
        let n = beats.is_bar.len();
        beats.is_bar.rotate_right(bar_shift % beats.per_bar);
        for i in 0..bar_shift.min(n) {
            beats.is_bar[i] = i + beats.per_bar < n && beats.is_bar[i + beats.per_bar];
        }
        beats
    }
}
