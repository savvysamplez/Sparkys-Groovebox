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

/// How many parts of a song are listened to at first, and how long each is in seconds. The model takes three times
/// as long over something twice as long, so a few short parts are far quicker than one long one.
const PARTS: usize = 4;
const PART: f64 = 14.8;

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

/// Runs something on each of the threads that share the work of finding beats. They're separate
/// from the one that asks for it, and have settings of their own, such as how much they give way.
pub fn on_each_thread(what: impl Fn() + Sync) {
    rten::thread_pool().run(|| rayon::broadcast(|_| what()));
}

impl Analyser {
    pub fn new(models: &Path) -> Result<Self> {
        Ok(Self(BeatThis::new(
            &RtenRuntime,
            &models.join("mel_spectrogram.onnx"),
            &models.join("beat_this_small.onnx"),
        )?))
    }

    /// Finds the beats of a song, which is really playing from `starts` to `ends`.
    pub fn beats(&mut self, frames: &[Frame], starts: f64, ends: f64) -> Result<Option<Beats>> {
        match self.quick(frames, starts, ends)? {
            Some(beats) => Ok(Some(beats)),
            None => self.at_least(32, frames),
        }
    }

    /// Finds them by listening to only a few parts of the song, which is several times faster. `None` when they
    /// don't show one steady tempo all through, as with a live drummer, so all of it has to be listened to.
    pub fn quick(&mut self, frames: &[Frame], starts: f64, ends: f64) -> Result<Option<Beats>> {
        if ends - starts < PARTS as f64 * PART * 1.5 {
            return Ok(None);
        }
        let mono: Vec<f32> = frames.iter().map(|f| (f[0] + f[1]) * 0.5).collect();
        let share = (ends - starts) / PARTS as f64;
        let mut parts: Vec<Part> = Vec::new();
        for i in 0..PARTS {
            parts.push(self.hear(&mono, starts + share * i as f64 + (share - PART) / 2.0)?);
            if !enough(parts.iter().filter(|part| clear_beat(part).is_some()).count() + PARTS - parts.len(), PARTS) {
                return Ok(None); // the rest couldn't make up for the ones that weren't clear
            }
        }
        let onsets = onset_strength(&mono);
        let Some((beats, doubts)) = join_parts(&parts, &onsets, mono.len() as f64 / SAMPLE_RATE as f64) else {
            return Ok(None);
        };
        if doubts.len() > PARTS {
            return Ok(None);
        }
        for middle in doubts {
            if is_elsewhere(&beats, &self.hear(&mono, middle - PART / 2.0)?, &onsets) {
                return Ok(None);
            }
        }
        Ok(Some(beats))
    }

    /// Listens to one part of a song, from about this many seconds in.
    fn hear(&mut self, mono: &[f32], from: f64) -> Result<Part> {
        let long = ((PART * SAMPLE_RATE as f64) as usize).min(mono.len());
        let first = ((from.max(0.0) * SAMPLE_RATE as f64) as usize).min(mono.len() - long);
        let found = self.0.analyze_owned(mono[first..first + long].to_vec(), SAMPLE_RATE)?;
        let placed = |times: &[f32]| times.iter().map(|t| *t as f64 + first as f64 / SAMPLE_RATE as f64).collect::<Vec<f64>>();
        Ok((placed(&found.beats), placed(&found.downbeats)))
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

/// Numbers the beats, leaving room for missed ones and dropping doubled ones.
/// The answer has where the model put each beat, if it found it.
fn number(raw: &[f64]) -> Vec<Option<f64>> {
    let mut gaps: Vec<f64> = raw.windows(2).map(|w| w[1] - w[0]).collect();
    gaps.sort_by(f64::total_cmp);
    let typical = gaps[gaps.len() / 2];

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
    raw_at
}

fn build_grid(beats: &[f32], downbeats: &[f32], onsets: &[f32], fewest: usize) -> Option<Beats> {
    let raw: Vec<f64> = beats.iter().map(|b| *b as f64).collect();
    if raw.len() < fewest {
        return None;
    }
    let raw_at = number(&raw);
    if raw_at.iter().flatten().count() * 10 < raw_at.len() * 7 {
        return None; // more than 30% of beats are guesses
    }

    // Music made to a click fits one straight line. Anything played by hand is
    // smoothed over a few bars instead, so the grid follows the drummer.
    let whole = fit_line(&raw_at, 0, raw_at.len());
    let steady = fits(&whole, &raw_at);
    let mut times: Vec<f64> = (0..raw_at.len())
        .map(|i| {
            if steady {
                whole.at(i)
            } else {
                // Reaches further where nothing was heard for a while, as in a long breakdown.
                let around = |reach: usize| (i.saturating_sub(reach), (i + reach + 1).min(raw_at.len()));
                let heard = |(from, to): (usize, usize)| raw_at[from..to].iter().flatten().count() >= 4;
                let (from, to) = (3..).map(|n| around(1 << n)).find(|&near| heard(near) || near == (0, raw_at.len())).unwrap();
                fit_line(&raw_at, from, to).at(i)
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

/// Whether beats are all on one straight line, as they are in music made to a click.
fn fits(line: &Line, raw_at: &[Option<f64>]) -> bool {
    let misses: Vec<bool> = raw_at.iter().enumerate().filter_map(|(i, t)| t.map(|t| (t - line.at(i)).abs() > 0.025)).collect();
    // A few stray beats are fine, mostly guesses made in a quiet intro or ending.
    // Several in a row mean the tempo really moved.
    let longest_run = misses.split(|m| !m).map(<[bool]>::len).max().unwrap_or(0);
    longest_run <= 4 && misses.iter().filter(|m| **m).count() * 20 <= misses.len()
}

/// The beats and downbeats that were heard in one part of a song, in seconds from its start.
type Part = (Vec<f64>, Vec<f64>);

/// The even beat that most of these are on, however many stray ones there are, and how many are on it.
fn even_beat(raw: &[f64]) -> Option<(Line, usize)> {
    let mut gaps: Vec<f64> = raw.windows(2).map(|w| w[1] - w[0]).collect();
    gaps.sort_by(f64::total_cmp);
    let typical = *gaps.get(gaps.len() / 2)?;
    let usual: Vec<f64> = gaps.iter().copied().filter(|g| (g - typical).abs() < (typical * 0.08).max(0.03)).collect();
    let slope = usual.iter().sum::<f64>() / usual.len() as f64;
    // Each beat is taken in turn as the one to count from, as any of them could be a stray.
    let on = |line: &Line, reach: f64| -> Vec<(f64, f64)> {
        raw.iter().map(|t| (((t - line.start) / line.slope).round(), *t)).filter(|(i, t)| (t - line.start - line.slope * i).abs() < reach).collect()
    };
    let mut line = raw.iter().map(|t| Line { start: *t, slope }).max_by_key(|line| on(line, 0.04).len())?;
    for reach in [0.04, 0.03, 0.03] {
        let points = on(&line, reach);
        if points.len() < 8 {
            return None;
        }
        line = least_squares(&points);
    }
    let count = on(&line, 0.03).len();
    Some((line, count))
}

/// The even beat in a part of a song, if nearly all of what was heard is on it.
fn clear_beat(part: &Part) -> Option<Line> {
    let (line, count) = even_beat(&part.0)?;
    let whole = ((part.0[part.0.len() - 1] - part.0[0]) / line.slope).round() + 1.0;
    (count as f64 >= whole * 0.75 && count * 4 >= part.0.len() * 3).then_some(line)
}

/// A part may be a quiet one, but most of them have to have a clear beat.
fn enough(clear: usize, parts: usize) -> bool {
    clear >= 2 && clear * 4 >= parts * 3
}

/// Whether the beat in one part turned out to be somewhere other than on the grid. When there's hardly a beat to hear,
/// as in a breakdown, that says nothing against it.
fn is_elsewhere(grid: &Beats, part: &Part, onsets: &[f32]) -> bool {
    let mut off: Vec<f64> = part.0.iter().map(|t| t - grid.at(grid.position(*t).round())).collect();
    off.sort_by(f64::total_cmp);
    // Where most of the beats are, within 40 ms of each other.
    let together = |from: usize| off[from..].iter().take_while(|o| **o <= off[from] + 0.04).count();
    let Some(from) = (0..off.len()).max_by_key(|i| together(*i)) else {
        return false;
    };
    let most = &off[from..from + together(from)];
    if most.len() < 8 || most.len() * 2 < off.len() {
        return false;
    }
    let middle = most[most.len() / 2];
    // The model can be this late on soft sounds, so for a small move the drums have to say the same.
    let inside: Vec<f64> = grid.times.iter().copied().filter(|t| (part.0[0]..=part.0[part.0.len() - 1]).contains(t)).collect();
    let drums = best_slide(&inside, onsets);
    middle.abs() > 0.045 || drums.abs() > 0.012 && (drums - middle).abs() < 0.012
}

/// Where the drums seem to move off the grid, as they do after an edit that cuts a beat short. The answer has one
/// for each 16 beats. The model only heard some parts, where the grid is known to be right. The sound between two beats there is compared with the
/// sound between beats everywhere else, which finds a move of any size, and isn't fooled by loud hits off the beat.
fn drums_move(times: &[f64], onsets: &[f32], heard: &[(f64, f64)]) -> Vec<bool> {
    let gap = (times[times.len() - 1] - times[0]) / (times.len() - 1) as f64;
    let size = (gap / HOP_SECONDS).round() as usize;
    // The usual loudness of hits at each moment between one beat and the next, with the average taken off.
    let shape = |times: &[f64]| -> Vec<f32> {
        let loudest = |at: i64| (at - 2..=at + 2).filter_map(|i| onsets.get(usize::try_from(i).ok()?)).copied().fold(0.0, f32::max);
        let sums: Vec<f32> = (0..size as i64).map(|k| times.iter().map(|t| loudest((t / HOP_SECONDS).round() as i64 + k)).sum()).collect();
        let average = sums.iter().sum::<f32>() / size as f32;
        sums.iter().map(|s| s - average).collect()
    };
    let known: Vec<f64> = times.iter().copied().filter(|t| heard.iter().any(|(from, to)| (from..=to).contains(&t))).collect();
    let known = shape(&known);
    let length = |s: &[f32]| s.iter().map(|x| x * x).sum::<f32>().sqrt();
    times
        .chunks(16)
        .map(|part| {
            let here = shape(part);
            let alike = |slide: usize| (0..size).map(|k| here[(k + slide) % size] * known[k]).sum::<f32>();
            let is_near = |slide: usize| slide.min(size - slide) as f64 * HOP_SECONDS <= 0.015;
            let best = |near: bool| (0..size).filter(|s| is_near(*s) == near).map(alike).fold(0.0, f32::max);
            let (near, far) = (best(true), best(false));
            far > near * 1.15 && far > 0.5 * length(&here) * length(&known)
        })
        .collect()
}

/// Joins up the beats from a few parts of a song into one grid for all of it, which is `seconds` long.
/// That only works if it keeps the same tempo all through, so `None` means that all of it has to be listened to.
/// The times that come with it are where it sounds as if it might not, which need listening to as well.
fn join_parts(parts: &[Part], onsets: &[f32], seconds: f64) -> Option<(Beats, Vec<f64>)> {
    let clear: Vec<(Line, &Part)> = parts.iter().filter_map(|part| Some((clear_beat(part)?, part))).collect();
    if !enough(clear.len(), parts.len()) {
        return None;
    }
    // Counts the beats from each part to the next, which come out whole if nothing changed in between.
    let mut points: Vec<(f64, f64)> = Vec::new();
    let mut from: Option<(f64, &Line)> = None;
    for (line, (beats, _)) in &clear {
        let mid = beats[beats.len() / 2];
        let near = |line: &Line, t: f64| line.start + line.slope * ((t - line.start) / line.slope).round();
        let here = near(line, mid);
        let number = match from {
            None => 0.0,
            Some((number, before)) => {
                let (_, there) = points[points.len() - 1];
                let there = near(before, there);
                let count = (here - there) / ((before.slope + line.slope) / 2.0);
                let doubt = (before.slope / line.slope - 1.0).abs() * count / 2.0;
                // The beat isn't where it would be if nothing had changed in between.
                if doubt > 0.35 || (count - count.round()).abs() > 0.2 {
                    return None;
                }
                number + count.round()
            }
        };
        for t in beats {
            let i = ((t - here) / line.slope).round();
            if (t - here - line.slope * i).abs() < 0.03 {
                points.push((number + i, *t));
            }
        }
        let (last, _) = points[points.len() - 1];
        from = Some((last, line));
    }
    let line = least_squares(&points);
    let off = points.iter().filter(|(i, t)| (t - line.start - line.slope * i).abs() > 0.03).count();
    if off * 10 > points.len() {
        return None;
    }
    let first = (-line.start / line.slope).ceil();
    let mut times: Vec<f64> = (0..).map(|i| line.start + line.slope * (first + i as f64)).take_while(|t| *t < seconds).collect();
    if times.len() < 32 {
        return None;
    }
    for _ in 0..2 {
        align_line(&mut times, onsets);
    }
    // The drums in between have to be on the grid too, wherever they can be heard.
    let slides: Vec<f64> = times.chunks(16).map(|part| best_slide(part, onsets)).collect();
    let off: Vec<bool> = slides.iter().map(|s| s.abs() > 0.012).collect();
    let heard: Vec<(f64, f64)> = clear.iter().map(|(_, (beats, _))| (beats[0], beats[beats.len() - 1])).collect();
    if off.iter().filter(|o| **o).count() * 6 > off.len() {
        return None;
    }
    // One odd place is only a drum fill or a pause, but two together could be a change.
    let odd: Vec<bool> = off.iter().zip(drums_move(&times, onsets, &heard)).map(|(slid, moved)| *slid || moved).collect();
    let mut doubts = Vec::new();
    let mut i = 0;
    for run in odd.chunk_by(|a, b| a == b) {
        if run[0] && run.len() >= 2 {
            doubts.push(times[((i + run.len() / 2) * 16).min(times.len() - 1)]);
        }
        i += run.len();
    }
    // Most of the bars have to start on the same beat.
    let gap = (times[times.len() - 1] - times[0]) / (times.len() - 1) as f64;
    let bars: Vec<Vec<i64>> = clear.iter().map(|(_, (_, down))| down.iter().map(|t| ((t - times[0]) / gap).round() as i64).collect()).collect();
    let count = |gap: i64| bars.iter().flat_map(|b| b.windows(2)).filter(|w| w[1] - w[0] == gap).count();
    let per_bar = if count(3) + count(6) > count(4) + count(2) + count(8) { 3 } else { 4 };
    let count = |bars: &[i64]| -> Vec<usize> { (0..per_bar).map(|p| bars.iter().filter(|b| b.rem_euclid(per_bar as i64) as usize == p).count()).collect() };
    // Most parts have to be sure of it, and none of them can be sure of something else, as after an extra beat.
    let sure: Vec<usize> = bars
        .iter()
        .map(|b| count(b))
        .filter_map(|votes| (0..per_bar).find(|p| votes[*p] >= 3 && votes[*p] * 10 >= votes.iter().sum::<usize>() * 7))
        .collect();
    if sure.len() < 2 || sure.len() * 2 <= clear.len() || sure.iter().any(|p| *p != sure[0]) {
        return None;
    }
    let winner = sure[0];
    let is_bar = (0..times.len()).map(|i| i % per_bar == winner).collect();
    Some((Beats { bpm: 60.0 / gap, times, per_bar, is_bar }, doubts))
}

fn least_squares(points: &[(f64, f64)]) -> Line {
    let n = points.len() as f64;
    let (mx, my) = (points.iter().map(|p| p.0).sum::<f64>() / n, points.iter().map(|p| p.1).sum::<f64>() / n);
    let slope = points.iter().map(|p| (p.0 - mx) * (p.1 - my)).sum::<f64>() / points.iter().map(|p| (p.0 - mx).powi(2)).sum::<f64>().max(1e-9);
    Line { start: my - slope * mx, slope }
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
    let first = least_squares(&points);
    let error = |l: &Line, p: &(f64, f64)| (p.1 - l.start - l.slope * p.0).abs();
    let mut errors: Vec<f64> = points.iter().map(|p| error(&first, p)).collect();
    errors.sort_by(f64::total_cmp);
    let allowed = (errors[errors.len() / 2] * 3.0).max(0.015);
    points.retain(|p| error(&first, p) <= allowed);
    if points.len() >= 4 { least_squares(&points) } else { first }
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
    if best <= average * 1.5 {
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

#[cfg(test)]
mod tests {
    use super::*;

    const LENGTH: f64 = 240.0;

    /// What four parts of a song would sound like, if its beats are at these times.
    fn heard(beats: &[f64], per_bar: usize) -> (Vec<Part>, Vec<f32>) {
        let mut onsets = vec![0.0; (LENGTH / HOP_SECONDS) as usize];
        for t in beats {
            onsets[(t / HOP_SECONDS).round() as usize] = 3.0;
        }
        ((0..4).map(|i| hear(beats, per_bar, 22.0 + 60.0 * i as f64)).collect(), onsets)
    }

    fn hear(beats: &[f64], per_bar: usize, from: f64) -> Part {
        let inside: Vec<(usize, f64)> = beats.iter().copied().enumerate().filter(|(_, t)| (from..from + PART).contains(t)).collect();
        // The model is up to 10 ms out, and this is always the same.
        let rough = |(n, t): &(usize, f64)| t + ((n * 7) % 5) as f64 * 0.005 - 0.01;
        (inside.iter().map(rough).collect(), inside.iter().filter(|(n, _)| n % per_bar == 1).map(rough).collect())
    }

    fn even(bpm: f64) -> Vec<f64> {
        (0..).map(|i| 0.2 + i as f64 * 60.0 / bpm).take_while(|t| *t < LENGTH - 1.0).collect()
    }

    fn join(beats: &[f64], per_bar: usize) -> Option<Beats> {
        let (parts, onsets) = heard(beats, per_bar);
        let (found, doubts) = join_parts(&parts, &onsets, LENGTH)?;
        let wrong = |middle: &f64| is_elsewhere(&found, &hear(beats, per_bar, (middle - PART / 2.0).clamp(0.0, LENGTH - PART)), &onsets);
        (!doubts.iter().any(wrong)).then_some(found)
    }

    #[test]
    fn a_few_parts_are_enough_for_a_steady_song() {
        for (bpm, per_bar) in [(63.0, 4), (92.5, 3), (120.0, 4), (127.97, 4), (174.0, 4), (200.0, 4)] {
            let beats = even(bpm);
            let found = join(&beats, per_bar).unwrap_or_else(|| panic!("{bpm} wasn't found"));
            assert!((found.bpm - bpm).abs() < 0.01, "{} for {bpm}", found.bpm);
            assert_eq!(found.per_bar, per_bar);
            assert!(beats.iter().zip(&found.times).all(|(a, b)| (a - b).abs() < 0.004), "{bpm}");
            assert!(found.is_bar.iter().enumerate().all(|(i, bar)| *bar == (i % per_bar == 1)), "{bpm}");
        }
    }

    #[test]
    fn stray_and_missing_beats_dont_matter() {
        let beats = even(126.0);
        let (mut parts, onsets) = heard(&beats, 4);
        parts[0].0.remove(5);
        let between = (parts[1].0[8] + parts[1].0[9]) / 2.0;
        parts[1].0.insert(9, between);
        parts[2] = (vec![150.0, 151.3, 153.1], Vec::new()); // a quiet part
        let (found, _) = join_parts(&parts, &onsets, LENGTH).unwrap();
        assert!((found.bpm - 126.0).abs() < 0.01 && (found.times[300] - beats[300]).abs() < 0.004);
    }

    #[test]
    fn songs_that_change_need_all_of_it_heard() {
        let steady = even(125.0);
        let after = |from: f64, change: &dyn Fn(f64) -> f64| steady.iter().map(|t| if *t < from { *t } else { change(*t) }).filter(|t| *t < LENGTH - 1.0).collect::<Vec<_>>();
        let changes = [
            ("a new tempo half way", after(120.0, &|t| 120.0 + (t - 120.0) * 1.03)),
            ("half a beat skipped", after(120.0, &|t| t + 0.24)),
            ("two beats skipped", steady.iter().enumerate().filter(|(i, _)| !(250..252).contains(i)).map(|(_, t)| *t).collect()),
            ("a late stretch in the middle", steady.iter().map(|t| if (100.0..140.0).contains(t) { t + 0.125 } else { *t }).collect()),
            ("a slightly late stretch", steady.iter().map(|t| if (100.0..140.0).contains(t) { t + 0.02 } else { *t }).collect()),
            ("a late ending", after(219.0, &|t| t + 0.125)),
            ("an early beginning", steady.iter().map(|t| if *t < 21.0 { t + 0.125 } else { *t }).collect()),
            ("an extra beat near the end", after(190.0, &|t| t + 0.48)),
            ("a drummer who slowly speeds up", steady.iter().map(|t| t - t * t * 0.00005).collect()),
            ("a drummer who wanders", steady.iter().map(|t| t + (t / 9.0).sin() * 0.06).collect()),
        ];
        for (what, beats) in changes {
            let found = join(&beats, 4);
            assert!(found.is_none(), "{what}: {:?}", found.map(|f| f.bpm));
        }
    }
    #[test]
    fn hits_off_the_beat_dont_look_like_a_move() {
        let beats = even(125.0);
        let (parts, mut onsets) = heard(&beats, 4);
        // Louder hits half way between, which go on by themselves for a while.
        for t in &beats {
            onsets[((t + 0.24) / HOP_SECONDS).round() as usize] = 4.0;
            if (100.0..125.0).contains(t) {
                onsets[(t / HOP_SECONDS).round() as usize] = 0.0;
            }
        }
        assert!(join_parts(&parts, &onsets, LENGTH).is_some_and(|(_, doubts)| doubts.len() < 2));
    }

    #[test]
    fn a_long_silence_is_got_over() {
        let raw: Vec<f32> = (0..160).filter(|n| !(60..90).contains(n)).map(|n| n as f32 * 0.5 + if n >= 90 { 0.1 } else { 0.0 }).collect();
        let found = build_grid(&raw, &[], &[], 32).unwrap();
        assert!((found.times[20] - 10.0).abs() < 0.01 && (found.times[140] - 70.1).abs() < 0.01);
    }
}
