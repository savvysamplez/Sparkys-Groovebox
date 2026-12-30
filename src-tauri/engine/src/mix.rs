//! Plans and renders the join between two songs.
//!
//! Only the join is rendered. Song A plays untouched up to it, and song B plays
//! untouched after it.

use std::{f64::consts::FRAC_PI_2, sync::Arc};

use serde::{Deserialize, Serialize};

use crate::{analyse::Beats, dsp, ears::sings, song::Song, Frame, SAMPLE_RATE};

const RATE: f64 = SAMPLE_RATE as f64;
/// Everything below this is bass, which only one song plays at a time.
const BASS_HZ: f64 = 170.0;
/// Beats B usually takes to drift back to its own speed after the mix.
const EASE_BEATS: usize = 16;
/// The join starts a moment early so the first drum hit isn't clipped.
const LEAD: f64 = 0.04;
/// Length of the crossfade from the stretched B to the original B.
const REJOIN: f64 = 0.06;

/// How one song goes into the next.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Style {
    /// Beat matched where it can be.
    #[default]
    Auto,
    /// An ordinary crossfade, with both songs at their own speeds.
    Plain,
    /// One stops and the next starts. A mix the user has given a length is a crossfade.
    BackToBack,
}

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
    pub style: Style,
    pub mix_beats: usize,
    /// How long an ordinary fade lasts, in seconds, if the user has chosen.
    pub fade: Option<f64>,
    /// Beats B takes to drift back to its own speed after the mix.
    pub ease_beats: usize,
    /// Play all of both files, with any silence at their ends.
    pub whole: bool,
    /// Where the user has marked A to go out and B to come in, each in its own time.
    pub out_at: Option<f64>,
    pub in_at: Option<f64>,
    /// The mix starts by this time in A, even if there's a lot of it left.
    pub leave_by: Option<f64>,
    /// Keep the two songs' singing apart, where it's known.
    pub part_voices: bool,
    /// A shorter mix will do, if that keeps them apart.
    pub may_shorten: bool,
    /// Largest speed change allowed for B, in percent.
    pub max_change: f64,
    pub big_gap: BigGap,
    /// Moves B's beats, in milliseconds. Plus is later.
    pub nudge_ms: f64,
    /// Moves the first beat of the bar, in beats.
    pub bar_shift_a: usize,
    pub bar_shift_b: usize,
    /// The join can't start before this time in A, because it has already played.
    pub not_before: f64,
    /// Start at the next good bar instead of near the end of A.
    pub soon: bool,
    /// Where the user wants the join to start, in A's time. It goes to the nearest bar.
    pub start: Option<f64>,
    /// How long the user wants it to last, in seconds. Beat matched, it's a whole number of
    /// bars. When the tempos are too far apart for that, it's an ordinary fade this long.
    pub length: Option<f64>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            style: Style::Auto,
            mix_beats: 16,
            fade: None,
            ease_beats: EASE_BEATS,
            whole: false,
            out_at: None,
            in_at: None,
            leave_by: None,
            part_voices: false,
            may_shorten: false,
            max_change: 8.0,
            big_gap: BigGap::EchoOut,
            nudge_ms: 0.0,
            bar_shift_a: 0,
            bar_shift_b: 0,
            not_before: 0.0,
            soon: false,
            start: None,
            length: None,
        }
    }
}

impl Options {
    /// Where A is over, if it isn't left before then.
    fn ends(&self, a: &Song) -> f64 {
        if self.whole { a.seconds() } else { a.ends }
    }

    /// Where B comes in, if there's no bar to wait for.
    fn starts(&self, b: &Song) -> f64 {
        self.in_at.unwrap_or(if self.whole { 0.0 } else { b.starts })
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
    /// `None` when A plays to its end with nothing after it.
    b: Option<Arc<Song>>,
    a_until: usize,
    join: Vec<Frame>,
    b_from: usize,
    pub summary: Summary,
}

impl Timeline {
    pub fn len(&self) -> usize {
        self.a_until + self.join.len() + self.b.as_ref().map_or(0, |b| b.frames.len() - self.b_from)
    }

    /// One song on its own.
    pub fn solo(song: Arc<Song>) -> Self {
        let total = song.seconds();
        let summary = Summary {
            kind: Kind::Cut,
            bpm_a: song.beats.as_ref().map(|b| b.bpm),
            bpm_b: None,
            change: None,
            mix_start: total,
            mix_end: total,
            settled: total,
            total,
            b_start: 0.0,
        };
        Self { a_until: song.frames.len(), a: song, b: None, join: Vec::new(), b_from: 0, summary }
    }

    /// The frame where A stops being untouched.
    pub fn join_from(&self) -> usize {
        self.a_until
    }

    /// The frame from where only B plays, untouched.
    pub fn b_alone_from(&self) -> usize {
        self.a_until + self.join.len()
    }

    /// Where B is, in frames of its own, once it plays alone. Before that it's close.
    pub fn b_position(&self, at: usize) -> usize {
        (at + self.b_from).saturating_sub(self.b_alone_from())
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// The frame to start something at so it lands on a beat. Just after one that's straight
    /// away, as nobody presses at exactly the right moment. `None` when there's no beat to go by.
    pub fn on_beat(&self, at: usize) -> Option<usize> {
        const LATE: f64 = 0.08;
        // `shift` turns a time in the song into a time here.
        let next = |song: &Song, shift: f64| {
            let beats = &song.beats.as_ref()?.times;
            let beat = *beats.get(beats.partition_point(|b| (b + shift + LATE) * RATE < at as f64))?;
            Some(frames(beat + shift).max(at))
        };
        let from_b = |b: &Arc<Song>| next(b, (self.b_alone_from() as f64 - self.b_from as f64) / RATE).filter(|f| *f >= self.b_alone_from());
        // Beat matched, the first song's beats carry on until the end of the mix.
        let a_until = if self.summary.kind == Kind::BeatMatch { frames(self.summary.mix_end) } else { self.a_until };
        next(&self.a, 0.0).filter(|f| *f < a_until).or_else(|| self.b.as_ref().and_then(from_b))
    }

    pub fn frame(&self, i: usize) -> Frame {
        if i < self.a_until {
            return self.a.frames.get(i).copied().unwrap_or_default();
        }
        let i = i - self.a_until;
        if let Some(frame) = self.join.get(i) {
            return *frame;
        }
        let b = self.b.as_ref().and_then(|b| b.frames.get(self.b_from + i - self.join.len()));
        b.copied().unwrap_or_default()
    }

    fn new(a: Arc<Song>, b: Arc<Song>, a_until: usize, mut join: Vec<Frame>, b_from: usize, mut summary: Summary) -> Self {
        dsp::limit(&mut join, 0.98);
        let b_from = b_from.min(b.frames.len());
        let mut timeline = Self { a, b: Some(b), a_until, join, b_from, summary: summary.clone() };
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
    // A mark that has gone by is no use any more.
    let start = options.start.or(options.out_at.filter(|t| *t >= options.not_before));
    let options = &Options { start, ..*options };
    match options.style {
        Style::Auto => {}
        Style::BackToBack if options.length.is_none() => return back_to_back(a, b, options),
        Style::Plain | Style::BackToBack => return fade_without_beats(a, b, options),
    }
    let beats_a = a.beats.as_ref().map(|x| x.adjusted(0.0, options.bar_shift_a));
    let beats_b = b.beats.as_ref().map(|x| x.adjusted(options.nudge_ms, options.bar_shift_b));
    let (Some(beats_a), Some(beats_b)) = (beats_a, beats_b) else {
        return fade_without_beats(a, b, options);
    };

    let count = match options.length {
        Some(seconds) => ((seconds * beats_a.bpm / 240.0).round() as usize * 4).clamp(4, 128),
        None => options.mix_beats.clamp(4, 64),
    };
    let Some((start_a, count)) = choose_out_point(&a, &beats_a, count, options) else {
        return fade_without_beats(a, b, options);
    };
    let start_b = find_in_point(&beats_b, count, options.starts(&b), options.in_at.is_some());
    if options.whole && !beats_reach_the_ends(&a, &beats_a, &beats_b, start_b, options) {
        return fade_without_beats(a, b, options);
    }
    let (mut plan, mut step) = plan(beats_a, beats_b, start_a, start_b, count);
    let mut count = count;
    let matches = |plan: &Plan, count: usize, step: f64| {
        let room = plan.start_b as f64 + step * (count + options.ease_beats.min(EASE_BEATS)) as f64 + 8.0;
        plan.change.abs() <= options.max_change && room < plan.beats_b.times.len() as f64
    };
    if options.part_voices && options.length.is_none() && matches(&plan, count, step) {
        let (start_a, start_b, shorter) = keep_voices_apart(&a, &b, &plan, count, step, options);
        let (other, its_step) = self::plan(plan.beats_a.clone(), plan.beats_b.clone(), start_a, start_b, shorter);
        if matches(&other, shorter, its_step) {
            (plan, step, count) = (other, its_step, shorter);
        }
    }
    if matches(&plan, count, step) {
        // A long glide is cut short when there isn't enough of B for it.
        let left = (plan.beats_b.times.len() - 8 - plan.start_b) as f64 / step - count as f64;
        beat_match(a, b, &plan, count, step, options.ease_beats.min(left as usize))
    } else if let Some(length) = options.length {
        let (from, b_from) = (plan.beats_a.times[plan.start_a], plan.beats_b.times[plan.start_b]);
        let length = fitting(&a, &b, from, length);
        fade(a, b, Some(&plan), from, b_from, length)
    } else {
        match options.big_gap {
            BigGap::EchoOut => echo_out(a, b, &plan),
            BigGap::Cut => cut(a, b, &plan),
            BigGap::ShortFade => {
                let (from, b_from) = (plan.beats_a.times[plan.start_a], plan.beats_b.times[plan.start_b]);
                fade(a, b, Some(&plan), from, b_from, FADE)
            }
        }
    }
}

/// Works out how the two would go together from these beats, and how many beats of B go by for each one of A.
fn plan(beats_a: Beats, beats_b: Beats, start_a: usize, start_b: usize, count: usize) -> (Plan, f64) {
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
    (Plan { beats_a, beats_b, start_a, start_b, bpm_a, bpm_b, change }, step)
}

/// Whether a beat match can play all of both files: A's beat goes on to its end, and B's is there from its start.
/// An end that the user has chosen for themselves doesn't count.
fn beats_reach_the_ends(a: &Song, beats_a: &Beats, beats_b: &Beats, start_b: usize, options: &Options) -> bool {
    const NEAR: f64 = 1.0;
    let left_early = options.soon || options.start.is_some() || options.leave_by.is_some_and(|t| t < a.ends - 20.0);
    let a_does = left_early || beats_a.times.last().is_some_and(|t| a.seconds() - t < NEAR);
    a_does && (options.in_at.is_some() || beats_b.times[start_b] < NEAR)
}

/// Looks for a place near the usual one where the two don't sing at the same time, as `(start_a, start_b, count)`.
/// Going further from the usual place has to be worth it.
fn keep_voices_apart(a: &Song, b: &Song, plan: &Plan, count: usize, step: f64, options: &Options) -> (usize, usize, usize) {
    let usual = (plan.start_a, plan.start_b, count);
    let (Some(sung_a), Some(sung_b)) = (&a.voices, &b.voices) else { return usual };
    let (beats_a, beats_b) = (&plan.beats_a, &plan.beats_b);
    let can_move_a = options.start.is_none() && !options.soon;
    let can_move_b = options.in_at.is_none() && !options.whole;
    let mut best = (f64::MAX, usual);
    for shorter in 0..if options.may_shorten { 3 } else { 1 } {
        let n = count >> shorter;
        if n < 4 || n % 4 != 0 {
            continue;
        }
        for back in 0..if can_move_a { 7 } else { 1 } {
            // A shorter mix still ends where the usual one would have.
            let last = if can_move_a { plan.start_a + count - n } else { plan.start_a };
            let Some(from_a) = last.checked_sub(back * 16) else { break };
            for on in 0..if can_move_b { 5 } else { 1 } {
                let from_b = plan.start_b + on * 16;
                let choice = (from_a, from_b, n);
                let steady = |beats: &Beats, i: usize| i + n < beats.times.len() && beats.is_bar[i] && beats.is_steady(i, n);
                let fits = beats_a.times[from_a] >= options.not_before && steady(beats_a, from_a) && steady(beats_b, from_b);
                if choice != usual && !fits {
                    continue;
                }
                let both = (0..n).filter(|i| sings(sung_a, beats_a.at((from_a + i) as f64)) && sings(sung_b, beats_b.at(from_b as f64 + *i as f64 * step))).count();
                let cost = both as f64 * 60.0 / plan.bpm_a + 0.5 * shorter as f64 + 0.4 * (back + on) as f64;
                if cost < best.0 {
                    best = (cost, choice);
                }
            }
        }
    }
    best.1
}

/// An ordinary crossfade, for when there are no beats to match, or it's what the user likes.
fn fade_without_beats(a: Arc<Song>, b: Arc<Song>, options: &Options) -> Timeline {
    let wanted = options.length.or(options.fade);
    let length = wanted.unwrap_or(FADE);
    let b_from = options.starts(&b);
    let from = match options.start {
        _ if options.soon => options.not_before,
        Some(start) => start.min(a.seconds() - 1.0).max(options.not_before),
        None => {
            let usual = (options.ends(&a) - length).min(options.leave_by.unwrap_or(f64::MAX));
            let usual = if options.part_voices { before_the_singing(&a, &b, usual, b_from, length, options) } else { usual };
            usual.max(options.not_before)
        }
    };
    let length = wanted.map_or(FADE, |length| fitting(&a, &b, from, length));
    fade(a, b, None, from, b_from, length)
}

/// Starts a fade up to 20 seconds sooner, if that keeps the singing apart.
fn before_the_singing(a: &Song, b: &Song, usual: f64, b_from: f64, length: f64, options: &Options) -> f64 {
    let (Some(sung_a), Some(sung_b)) = (&a.voices, &b.voices) else { return usual };
    let cost = |back: usize| {
        let from = usual - back as f64;
        let both = (0..(length * 4.0) as usize).map(|i| i as f64 / 4.0).filter(|t| sings(sung_a, from + t) && sings(sung_b, b_from + t)).count();
        both as f64 / 4.0 + 0.05 * back as f64
    };
    let back = (0..=20).filter(|back| *back == 0 || usual - *back as f64 >= options.not_before).min_by(|x, y| cost(*x).total_cmp(&cost(*y)));
    usual - back.unwrap_or(0) as f64
}

/// A stops, and B starts straight after it.
fn back_to_back(a: Arc<Song>, b: Arc<Song>, options: &Options) -> Timeline {
    let ends = options.ends(&a);
    // Leaving part way through sounds best at the start of a bar.
    let next_bar = |t: f64| {
        let beats = a.beats.as_ref();
        beats.and_then(|x| (0..x.times.len()).find(|i| x.is_bar[*i] && x.times[*i] >= t).map(|i| x.times[i])).unwrap_or(t)
    };
    let from = match (options.start, options.leave_by) {
        _ if options.soon => next_bar(options.not_before),
        (Some(start), _) => start,
        (None, Some(by)) if by < ends => next_bar(by.max(options.not_before)),
        _ => ends,
    };
    let from = from.min(ends).max(options.not_before).min(a.seconds());
    let edge = frames(0.01);
    let (a_until, b_begin) = (frames(from).min(a.frames.len()), frames(options.starts(&b) - 0.02));
    let mut join = vec![[0.0f32; 2]; 2 * edge];
    mix_into(&mut join, 0, &slice(&a, a_until as i64, edge), |i| 1.0 - i as f32 / edge as f32);
    mix_into(&mut join, edge, &slice(&b, b_begin as i64, edge), |i| i as f32 / edge as f32);
    let (at, end) = (a_until as f64 / RATE, (a_until + join.len()) as f64 / RATE);
    let summary = Summary {
        kind: Kind::Cut,
        bpm_a: a.beats.as_ref().map(|x| x.bpm),
        bpm_b: b.beats.as_ref().map(|x| x.bpm),
        change: None,
        mix_start: at,
        mix_end: end,
        settled: end,
        total: 0.0,
        b_start: b_begin as f64 / RATE,
    };
    Timeline::new(a, b, a_until, join, b_begin + edge, summary)
}

/// As much of a fade's length as there's room for in both songs.
fn fitting(a: &Song, b: &Song, from: f64, length: f64) -> f64 {
    length.min(a.seconds() - from).min(b.seconds() / 2.0).max(0.4)
}

/// Leaves A at once, with a fade just long enough to sound deliberate.
/// B comes in at `b_from`, or where it's really playing from.
pub fn skip(a: Arc<Song>, b: Arc<Song>, from: f64, b_from: Option<f64>) -> Timeline {
    let b_from = b_from.unwrap_or(b.starts);
    fade(a, b, None, from, b_from, 0.4)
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

/// Where the join starts in A, and how many beats it can last there. `None` when A has
/// too little left for even one bar.
fn choose_out_point(song: &Song, beats: &Beats, count: usize, options: &Options) -> Option<(usize, usize)> {
    let ends = options.ends(song);
    let end = beats.times.partition_point(|t| *t <= ends + 0.1).max(1) - 1;
    let usual = find_out_point(song, beats, end, count);
    let too_long = |by: &f64| beats.times[usual] > *by;
    let start = options.start.or(options.leave_by.filter(too_long).map(|by| by.max(options.not_before)));
    if let (Some(start), false) = (start, options.soon) {
        let far = |i: &usize| (beats.times[*i] - start).abs();
        let start = (0..end)
            .filter(|i| beats.is_bar[*i] && beats.times[*i] >= options.not_before && i + 4 <= end)
            .min_by(|x, y| far(x).total_cmp(&far(y)))?;
        return Some((start, count.min((end - start) / 4 * 4)));
    }
    if !options.soon && beats.times[usual] >= options.not_before {
        return Some((usual, count));
    }
    let ahead = beats.times.partition_point(|t| *t < options.not_before);
    let bars: Vec<usize> = (ahead..end).filter(|i| beats.is_bar[*i]).take(4).collect();
    let good = bars.iter().find(|i| **i + count <= end && beats.is_steady(**i, count));
    let start = *good.or(bars.first())?;
    // Close to the end of A, a shorter mix is better than none.
    let room = (end - start) / 4 * 4;
    (room >= 4).then_some((start, count.min(room)))
}

/// The latest bar in A that leaves room for the whole mix before the song winds down,
/// keeping to groups of four bars, since that's how most music is built.
fn find_out_point(song: &Song, beats: &Beats, end: usize, count: usize) -> usize {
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

/// The first bar in B once the song has properly started and its beat has settled, or the
/// nearest one to where the user `marked`.
fn find_in_point(beats: &Beats, count: usize, starts: f64, marked: bool) -> usize {
    if marked {
        let far = |i: &usize| (beats.times[*i] - starts).abs();
        return (0..beats.times.len()).filter(|i| beats.is_bar[*i]).min_by(|x, y| far(x).total_cmp(&far(y))).unwrap_or(0);
    }
    let bars = || {
        (0..beats.times.len() / 2)
            .filter(|i| beats.is_bar[*i] && beats.times[*i] >= (starts - 0.1).max(0.0))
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
    dsp::stretch(|from, len| slice(song, from, len), |t| map.at(t), len)
}

/// B's side of a beat match: its audio, and where the untouched song takes over.
fn matched_b(b: &Song, plan: &Plan, count: usize, step: f64, ease_beats: usize, origin: f64) -> (Vec<Frame>, usize, f64) {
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
    let ease = ease_beats.max(1) as f64 * (to.0 - from.0);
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

fn beat_match(a: Arc<Song>, b: Arc<Song>, plan: &Plan, count: usize, step: f64, ease_beats: usize) -> Timeline {
    let time_a = |i: usize| plan.beats_a.at((plan.start_a + i) as f64);
    let begin = time_a(0);
    let a_until = frames(begin - LEAD);
    let origin = a_until as f64 / RATE;
    let (from, to) = (begin - origin, time_a(count) - origin);
    let swap = time_a(count / 2) - origin;
    let swap_length = (time_a(1) - time_a(0)) / 2.0;

    let (song_b, b_from, settled) = matched_b(&b, plan, count, step, ease_beats, origin);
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

/// Seconds that an ordinary crossfade lasts.
const FADE: f64 = 4.0;

/// Fades A out from `from` seconds while B fades in from `b_start` seconds.
fn fade(a: Arc<Song>, b: Arc<Song>, plan: Option<&Plan>, from: f64, b_start: f64, length: f64) -> Timeline {
    let a_until = frames(from).min(a.frames.len());
    let b_begin = frames(b_start - 0.02);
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
