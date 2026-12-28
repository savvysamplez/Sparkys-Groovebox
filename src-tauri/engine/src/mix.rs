//! Plans and renders the join between two songs.
//!
//! Only the join is rendered. Song A plays untouched up to it, and song B plays
//! untouched after it.

use std::{f64::consts::FRAC_PI_2, sync::Arc};

use serde::{Deserialize, Serialize};
use signalsmith_stretch::Stretch;

use crate::{analyse::Beats, dsp, song::Song, Frame, SAMPLE_RATE};

const RATE: f64 = SAMPLE_RATE as f64;
/// Everything below this is bass, which only one song plays at a time.
const BASS_HZ: f64 = 170.0;
/// Beats B takes to drift back to its own speed after the mix.
const EASE_BEATS: usize = 16;
/// The join starts a moment early so the first drum hit isn't clipped.
const LEAD: f64 = 0.04;
/// Length of the crossfade from the stretched B to the original B.
const REJOIN: f64 = 0.06;

/// What to do when the tempos are too far apart to beat match.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BigGap {
    EchoOut,
    ShortFade,
    Cut,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub mix_beats: usize,
    /// Largest speed change allowed for B, in percent.
    pub max_change: f64,
    pub big_gap: BigGap,
    /// Moves B's beats, in milliseconds. Plus is later.
    pub nudge_ms: f64,
    /// Moves the first beat of the bar, in beats.
    pub bar_shift_a: usize,
    pub bar_shift_b: usize,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            mix_beats: 16,
            max_change: 8.0,
            big_gap: BigGap::EchoOut,
            nudge_ms: 0.0,
            bar_shift_a: 0,
            bar_shift_b: 0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    BeatMatch,
    EchoOut,
    ShortFade,
    Cut,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub kind: Kind,
    /// Tempo of each song where they meet, before any change.
    pub bpm_a: Option<f64>,
    pub bpm_b: Option<f64>,
    /// How much B's speed would have to change to match A, in percent.
    pub change: Option<f64>,
    /// Times on the finished timeline, in seconds.
    pub mix_start: f64,
    pub mix_end: f64,
    /// When B is back at its own speed.
    pub settled: f64,
    pub total: f64,
    /// Where B comes in, on its own clock.
    pub b_start: f64,
}

/// The finished result: A, then the join, then the rest of B.
pub struct Timeline {
    a: Arc<Song>,
    b: Arc<Song>,
    a_until: usize,
    join: Vec<Frame>,
    b_from: usize,
    pub summary: Summary,
}

impl Timeline {
    pub fn len(&self) -> usize {
        self.a_until + self.join.len() + (self.b.frames.len() - self.b_from)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn frame(&self, i: usize) -> Frame {
        if i < self.a_until {
            return self.a.frames[i];
        }
        let i = i - self.a_until;
        if let Some(frame) = self.join.get(i) {
            return *frame;
        }
        self.b.frames.get(self.b_from + i - self.join.len()).copied().unwrap_or_default()
    }

    fn new(a: Arc<Song>, b: Arc<Song>, a_until: usize, mut join: Vec<Frame>, b_from: usize, mut summary: Summary) -> Self {
        dsp::limit(&mut join, 0.98);
        let b_from = b_from.min(b.frames.len());
        let mut timeline = Self { a, b, a_until, join, b_from, summary: summary.clone() };
        summary.total = timeline.len() as f64 / RATE;
        timeline.summary = summary;
        timeline
    }
}

fn frames(seconds: f64) -> usize {
    (seconds.max(0.0) * RATE).round() as usize
}

fn slice(song: &Song, from: i64, len: usize) -> Vec<Frame> {
    (from..from + len as i64)
        .map(|i| usize::try_from(i).ok().and_then(|i| song.frames.get(i)).copied().unwrap_or_default())
        .collect()
}

fn mix_into(out: &mut [Frame], at: usize, audio: &[Frame], gain: impl Fn(usize) -> f32) {
    for (i, (o, s)) in out.iter_mut().skip(at).zip(audio).enumerate() {
        let g = gain(i);
        o[0] += s[0] * g;
        o[1] += s[1] * g;
    }
}

pub fn mix(a: Arc<Song>, b: Arc<Song>, options: &Options) -> Timeline {
    let beats_a = a.beats.as_ref().map(|x| x.adjusted(0.0, options.bar_shift_a));
    let beats_b = b.beats.as_ref().map(|x| x.adjusted(options.nudge_ms, options.bar_shift_b));
    let (Some(beats_a), Some(beats_b)) = (beats_a, beats_b) else {
        return short_fade(a, b, None, None);
    };

    let count = options.mix_beats.clamp(4, 64);
    let start_b = find_in_point(&b, &beats_b, count);
    let start_a = find_out_point(&a, &beats_a, count);
    let bpm_a = beats_a.bpm_over(start_a, count);
    let bpm_b = beats_b.bpm_over(start_b, count);

    // Half and double time also line up: 64 against 128 is a match, two beats to one.
    let step = [1.0, 0.5, 2.0]
        .into_iter()
        .min_by(|x, y| {
            let far = |s: f64| (bpm_a * s / bpm_b).ln().abs();
            far(*x).total_cmp(&far(*y))
        })
        .unwrap_or(1.0);
    let change = (bpm_a * step / bpm_b - 1.0) * 100.0;
    let plan = Plan { beats_a, beats_b, start_a, start_b, bpm_a, bpm_b, change };

    let b_has_room = plan.start_b as f64 + step * (count + EASE_BEATS) as f64 + 8.0
        < plan.beats_b.times.len() as f64;
    if change.abs() <= options.max_change && b_has_room {
        beat_match(a, b, &plan, count, step)
    } else {
        match options.big_gap {
            BigGap::EchoOut => echo_out(a, b, &plan),
            BigGap::Cut => cut(a, b, &plan),
            BigGap::ShortFade => {
                short_fade(a, b, Some(&plan), Some(plan.beats_b.times[plan.start_b]))
            }
        }
    }
}

struct Plan {
    beats_a: Beats,
    beats_b: Beats,
    /// The beat in each song where the join starts. Both are the first of a bar.
    start_a: usize,
    start_b: usize,
    bpm_a: f64,
    bpm_b: f64,
    change: f64,
}

impl Plan {
    fn summary(&self, kind: Kind, mix_start: f64, mix_end: f64, settled: f64) -> Summary {
        Summary {
            kind,
            bpm_a: Some(self.bpm_a),
            bpm_b: Some(self.bpm_b),
            change: Some(self.change),
            mix_start,
            mix_end,
            settled,
            total: 0.0,
            b_start: self.beats_b.times[self.start_b],
        }
    }
}

/// The latest bar in A that leaves room for the whole mix before the song winds down,
/// keeping to groups of four bars, since that's how most music is built.
fn find_out_point(song: &Song, beats: &Beats, count: usize) -> usize {
    let end = beats.times.partition_point(|t| *t <= song.ends + 0.1).max(1) - 1;
    let latest = end.saturating_sub(count);
    let bars: Vec<usize> = (0..beats.times.len()).filter(|i| beats.is_bar[*i]).collect();
    let fits = bars.partition_point(|i| *i <= latest);
    if fits == 0 {
        return latest.min(beats.times.len() - 2);
    }
    let begin = bars.partition_point(|i| beats.times[*i] < song.starts - 0.1).min(fits - 1);
    let in_fours = |i: &usize| (*i - begin) % 4 == 0;
    let mut choices = (begin..fits).rev().filter(in_fours).take(8).map(|i| bars[i]);
    let first_choice = bars[fits - 1 - (fits - 1 - begin) % 4];
    choices.find(|i| beats.is_steady(*i, count)).unwrap_or(first_choice)
}

/// The first bar in B once the song has properly started and its beat has settled.
fn find_in_point(song: &Song, beats: &Beats, count: usize) -> usize {
    let bars = || {
        (0..beats.times.len() / 2)
            .filter(|i| beats.is_bar[*i] && beats.times[*i] >= (song.starts - 0.1).max(0.0))
    };
    let first = bars().next().unwrap_or(0);
    // Don't skip more than about half a minute of the song to find a steady part.
    let soon = |i: &usize| beats.times[*i] < beats.times[first] + 30.0;
    bars().take_while(soon).find(|i| beats.is_steady(*i, count)).unwrap_or(first)
}

/// Pairs of (time in the join, time in song B), in order. Between pairs it's a straight line.
struct TimeMap(Vec<(f64, f64)>);

impl TimeMap {
    fn at(&self, t: f64) -> f64 {
        let i = self.0.partition_point(|p| p.0 <= t).clamp(1, self.0.len() - 1);
        let (p, q) = (self.0[i - 1], self.0[i]);
        p.1 + (t - p.0) * (q.1 - p.1) / (q.0 - p.0)
    }
}

/// Song B with its timing bent to follow `map`, keeping its pitch.
fn stretch(song: &Song, map: &TimeMap, len: usize) -> Vec<Frame> {
    let mut stretcher = Stretch::preset_default(2, SAMPLE_RATE);
    // The stretcher answers late, so it is fed that far ahead.
    let ahead_in = stretcher.input_latency() as f64;
    let ahead_out = stretcher.output_latency() as f64;
    let feed_until = |out: i64| (map.at((out as f64 + ahead_out) / RATE) * RATE + ahead_in).round() as i64;

    const BLOCK: usize = 256;
    let warm_up = 64 * BLOCK as i64;
    let mut result = Vec::with_capacity(len + BLOCK);
    let mut block = [[0.0f32; 2]; BLOCK];
    let mut out = -warm_up;
    let mut fed = feed_until(out);
    while out < len as i64 {
        let next = feed_until(out + BLOCK as i64);
        let input = slice(song, fed, (next - fed) as usize);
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

/// B's side of a beat match: its audio, and where the untouched song takes over.
fn matched_b(b: &Song, plan: &Plan, count: usize, step: f64, origin: f64) -> (Vec<Frame>, usize, f64) {
    // While both play, every beat of B lands on a beat of A.
    let mut points: Vec<(f64, f64)> = (0..=count)
        .map(|i| {
            let out = plan.beats_a.at((plan.start_a + i) as f64) - origin;
            (out, plan.beats_b.at(plan.start_b as f64 + i as f64 * step))
        })
        .collect();
    // Then B eases back to its own speed.
    let (from, to) = (points[count - 1], points[count]);
    let speed = (to.1 - from.1) / (to.0 - from.0);
    let ease = EASE_BEATS as f64 * (to.0 - from.0);
    let steps = 200;
    let (mut out, mut src) = to;
    for i in 0..steps {
        let x = (i as f64 + 0.5) / steps as f64;
        let smooth = x * x * (3.0 - 2.0 * x);
        let dt = ease / steps as f64;
        out += dt;
        src += dt * (speed + (1.0 - speed) * smooth);
        points.push((out, src));
    }
    let settled = out;
    points.push((out + 1.0, src + 1.0));
    let map = TimeMap(points);

    let len = frames(settled + 0.2 + REJOIN);
    let mut audio = stretch(b, &map, len);

    // Hand over to the original recording.
    let fade = frames(REJOIN);
    let first = len - fade;
    let original = (map.at(first as f64 / RATE) * RATE).round() as i64;
    for (i, raw) in slice(b, original, fade).into_iter().enumerate() {
        let x = (i as f32 + 0.5) / fade as f32;
        for c in 0..2 {
            audio[first + i][c] = audio[first + i][c] * (1.0 - x) + raw[c] * x;
        }
    }
    (audio, original as usize + fade, settled)
}

fn beat_match(a: Arc<Song>, b: Arc<Song>, plan: &Plan, count: usize, step: f64) -> Timeline {
    let time_a = |i: usize| plan.beats_a.at((plan.start_a + i) as f64);
    let begin = time_a(0);
    let a_until = frames(begin - LEAD);
    let origin = a_until as f64 / RATE;
    let (from, to) = (begin - origin, time_a(count) - origin);
    let swap = time_a(count / 2) - origin;
    let swap_length = (time_a(1) - time_a(0)) / 2.0;

    let (song_b, b_from, settled) = matched_b(&b, plan, count, step, origin);
    let mut join = vec![[0.0f32; 2]; song_b.len()];

    // Split each song into bass and the rest. The margin lets the filter settle.
    let margin = frames(0.5);
    let len_a = frames(to) + 1;
    let song_a = slice(&a, a_until as i64 - margin as i64, len_a + 2 * margin);
    let bass_a = dsp::bass(&song_a, BASS_HZ);
    let bass_b = dsp::bass(&song_b, BASS_HZ);

    let progress = |i: usize, from: f64, to: f64| ((i as f64 / RATE - from) / (to - from)).clamp(0.0, 1.0);
    for (i, out) in join.iter_mut().enumerate() {
        let across = progress(i, from, to) * FRAC_PI_2;
        // Over the half beat before the swap, the bass changes hands.
        let swapped = progress(i, swap - swap_length, swap) * FRAC_PI_2;
        let (top_a, top_b) = (across.cos() as f32, across.sin() as f32);
        let (low_a, low_b) = (swapped.cos() as f32, swapped.sin() as f32);
        for c in 0..2 {
            out[c] = (song_b[i][c] - bass_b[i][c]) * top_b + bass_b[i][c] * low_b;
            if i < len_a {
                let (whole, bass) = (song_a[i + margin][c], bass_a[i + margin][c]);
                out[c] += (whole - bass) * top_a + bass * low_a;
            }
        }
    }

    let summary = plan.summary(Kind::BeatMatch, begin, origin + to, origin + settled);
    Timeline::new(a, b, a_until, join, b_from, summary)
}

/// A's last beat repeats and fades away, then B drops in at its own speed.
fn echo_out(a: Arc<Song>, b: Arc<Song>, plan: &Plan) -> Timeline {
    let stop = plan.beats_a.times[plan.start_a];
    let beat = stop - plan.beats_a.at(plan.start_a as f64 - 1.0);
    let a_until = frames(stop - LEAD / 4.0);
    let drop = 2.0 * beat;
    let repeats = 7;
    let mut join = vec![[0.0f32; 2]; frames(beat * (repeats + 1) as f64)];

    // The echo has no bass, so it can't muddy B's first beats.
    let beat_len = frames(beat);
    let margin = frames(0.25);
    let last = slice(&a, a_until as i64 - (beat_len + margin) as i64, beat_len + 2 * margin);
    let bass = dsp::bass(&last, 300.0);
    let echo: Vec<Frame> = (margin..margin + beat_len)
        .map(|i| [last[i][0] - bass[i][0], last[i][1] - bass[i][1]])
        .collect();
    let edge = frames(0.004) as f32;
    let soft = |i: usize| (i as f32 / edge).min((beat_len - i) as f32 / edge).min(1.0);
    for n in 0..repeats {
        let level = 0.62f32.powi(n as i32 + 1);
        mix_into(&mut join, n * beat_len, &echo, |i| level * soft(i));
    }
    // A stops over a few milliseconds rather than with a click.
    let tail = slice(&a, a_until as i64, frames(0.01));
    let tail_len = tail.len() as f32;
    mix_into(&mut join, 0, &tail, |i| 1.0 - i as f32 / tail_len);

    let b_begin = frames((plan.beats_b.times[plan.start_b] - LEAD).max(0.0));
    let b_at = frames(drop);
    let song_b = slice(&b, b_begin as i64, join.len() - b_at);
    let fade = frames(0.01) as f32;
    mix_into(&mut join, b_at, &song_b, |i| (i as f32 / fade).min(1.0));
    let b_from = b_begin + song_b.len();

    let origin = a_until as f64 / RATE;
    let end = origin + join.len() as f64 / RATE;
    let summary = plan.summary(Kind::EchoOut, origin, end, origin + drop);
    Timeline::new(a, b, a_until, join, b_from, summary)
}

/// B's first beat lands exactly where A's next bar would have started.
fn cut(a: Arc<Song>, b: Arc<Song>, plan: &Plan) -> Timeline {
    let fade = frames(0.012);
    let a_until = frames(plan.beats_a.times[plan.start_a] - 0.015);
    let b_begin = frames(plan.beats_b.times[plan.start_b] - 0.015);
    let mut join = vec![[0.0f32; 2]; fade];
    mix_into(&mut join, 0, &slice(&a, a_until as i64, fade), |i| 1.0 - i as f32 / fade as f32);
    mix_into(&mut join, 0, &slice(&b, b_begin as i64, fade), |i| i as f32 / fade as f32);
    let at = a_until as f64 / RATE;
    let summary = plan.summary(Kind::Cut, at, at + 0.012, at + 0.012);
    Timeline::new(a, b, a_until, join, b_begin + fade, summary)
}

/// An ordinary crossfade, also used when a song has no steady beat to match.
fn short_fade(a: Arc<Song>, b: Arc<Song>, plan: Option<&Plan>, b_start: Option<f64>) -> Timeline {
    let length = 4.0;
    let a_until = frames(plan.map_or(a.ends - length, |p| p.beats_a.times[p.start_a]));
    let b_begin = frames(b_start.unwrap_or(b.starts) - 0.02);
    let mut join = vec![[0.0f32; 2]; frames(length)];
    let len = join.len() as f64;
    let turn = |i: usize| i as f64 / len * FRAC_PI_2;
    mix_into(&mut join, 0, &slice(&a, a_until as i64, len as usize), |i| turn(i).cos() as f32);
    mix_into(&mut join, 0, &slice(&b, b_begin as i64, len as usize), |i| turn(i).sin() as f32);
    let at = a_until as f64 / RATE;
    let summary = match plan {
        Some(p) => p.summary(Kind::ShortFade, at, at + length, at + length),
        None => Summary {
            kind: Kind::ShortFade,
            bpm_a: a.beats.as_ref().map(|x| x.bpm),
            bpm_b: b.beats.as_ref().map(|x| x.bpm),
            change: None,
            mix_start: at,
            mix_end: at + length,
            settled: at + length,
            total: 0.0,
            b_start: b_begin as f64 / RATE,
        },
    };
    Timeline::new(a, b, a_until, join, b_begin + len as usize, summary)
}
