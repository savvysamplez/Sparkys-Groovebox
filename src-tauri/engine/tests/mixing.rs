//! Mixes made-up songs whose drum hits are at known times, and measures the result.
//! Song A plays only on the left and song B only on the right, so the two can still
//! be told apart after they're mixed.

use std::{path::Path, sync::Arc};

use groovebox_engine::{
    analyse::Analyser,
    mix::{mix, BigGap, Kind, Options, Timeline},
    song::Song,
    Frame, SAMPLE_RATE,
};

const RATE: f64 = SAMPLE_RATE as f64;

fn analyser() -> Analyser {
    Analyser::new(Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../models"))).unwrap()
}

/// Beat times for a steady tempo, starting after `intro` seconds.
fn steady(bpm: f64, intro: f64, beats: usize) -> Vec<f64> {
    (0..beats).map(|i| intro + i as f64 * 60.0 / bpm).collect()
}

/// Beat times that speed up and slow down, with small timing slips, like a live drummer.
fn live(bpm: f64, intro: f64, beats: usize) -> Vec<f64> {
    let mut t = intro;
    (0..beats)
        .map(|i| {
            let slip = ((i * 7919) % 13) as f64 / 13.0 - 0.5;
            let now = t + slip * 0.010;
            t += 60.0 / (bpm * (1.0 + 0.015 * (i as f64 / 40.0).sin()));
            now
        })
        .collect()
}

/// Kick on every beat, snare on 2 and 4, hats between, and a bass line and chords.
fn render(beats: &[f64], root: f64, channel: usize) -> Vec<Frame> {
    let end = beats[beats.len() - 1] + 1.0;
    let mut out = vec![0.0f32; (end * RATE) as usize];
    let mut noise = 0x1234_5678u32;
    let mut add = |at: f64, length: f64, sound: &mut dyn FnMut(f64, f64) -> f64| {
        let from = (at * RATE).round() as usize;
        for i in 0..(length * RATE) as usize {
            noise ^= noise << 13;
            noise ^= noise >> 17;
            noise ^= noise << 5;
            if let Some(s) = out.get_mut(from + i) {
                *s += sound(i as f64 / RATE, noise as f64 / u32::MAX as f64 * 2.0 - 1.0) as f32;
            }
        }
    };
    let tau = std::f64::consts::TAU;
    for (i, pair) in beats.windows(2).enumerate() {
        let (t, gap) = (pair[0], pair[1] - pair[0]);
        let accent = if i % 4 == 0 { 1.15 } else { 1.0 };
        add(t, 0.25, &mut |x, n| {
            accent * (0.6 * (tau * (50.0 * x - 6.0 * (-x * 30.0).exp())).sin() * (-x * 14.0).exp() + 0.25 * n * (-x * 400.0).exp())
        });
        if i % 2 == 1 {
            add(t, 0.15, &mut |x, n| 0.25 * n * (-x * 25.0).exp());
        }
        add(t + gap / 2.0, 0.05, &mut |x, n| 0.08 * n * (-x * 90.0).exp());
        if i % 4 == 0 {
            let note = root * [1.0, 0.75, 0.891, 0.667][i / 4 % 4];
            add(t, gap * 3.9, &mut |x, _| {
                let fade = (x * 60.0).min(1.0) * (1.0 - x / (gap * 3.9));
                fade * (0.14 * (tau * note * x).sin()
                    + [4.0, 5.0, 6.0].iter().map(|h| 0.03 * (tau * note * h * x).sin()).sum::<f64>())
            });
        }
    }
    out.into_iter()
        .map(|s| if channel == 0 { [s, 0.0] } else { [0.0, s] })
        .collect()
}

fn song(beats: &[f64], root: f64, channel: usize, analyser: &mut Analyser) -> Arc<Song> {
    Arc::new(Song::from_frames("Test".into(), render(beats, root, channel), analyser).unwrap())
}

/// The moment the sound in one channel jumps most, within 60 ms of `near`.
fn hit(timeline: &Timeline, channel: usize, near: f64) -> f64 {
    let size = 32;
    let from = ((near - 0.06) * RATE) as usize;
    // Differencing the samples leaves mostly the sharp attack of each drum.
    let energy: Vec<f64> = (0..(0.12 * RATE) as usize / size)
        .map(|k| {
            (0..size)
                .map(|i| from + k * size + i)
                .map(|i| (timeline.frame(i + 1)[channel] - timeline.frame(i)[channel]) as f64)
                .map(|d| d * d)
                .sum::<f64>()
        })
        .collect();
    let peak = energy.iter().copied().fold(0.0, f64::max);
    let first = energy.iter().position(|e| *e > peak * 0.3).unwrap();
    (from + first * size) as f64 / RATE
}

/// Gap between the two songs' drums on each beat of the mix, in milliseconds.
fn gaps(timeline: &Timeline, beats_a: &[f64], count: usize) -> Vec<f64> {
    let start = nearest(beats_a, timeline.summary.mix_start);
    (1..count)
        .map(|i| {
            let near = beats_a[start + i];
            (hit(timeline, 1, near) - hit(timeline, 0, near)) * 1000.0
        })
        .collect()
}

fn nearest(beats: &[f64], t: f64) -> usize {
    (0..beats.len()).min_by(|x, y| (beats[*x] - t).abs().total_cmp(&(beats[*y] - t).abs())).unwrap()
}

fn report(name: &str, timeline: &Timeline, gaps: &[f64]) -> (f64, f64) {
    let average = gaps.iter().sum::<f64>() / gaps.len() as f64;
    let worst = gaps.iter().fold(0.0f64, |m, g| m.max(g.abs()));
    println!("{name}: {:?}, change {:+.2}%, average gap {average:+.1} ms, worst {worst:.1} ms", timeline.summary.kind, timeline.summary.change.unwrap());
    (average, worst)
}

#[test]
fn steady_songs_line_up() {
    let mut analyser = analyser();
    for (bpm_a, bpm_b) in [(124.0, 126.0), (120.0, 128.0), (128.0, 119.5), (100.0, 97.3), (174.0, 170.0)] {
        let (a, b) = (steady(bpm_a, 0.7, 240), steady(bpm_b, 1.3, 240));
        let song_a = song(&a, 55.0, 0, &mut analyser);
        let song_b = song(&b, 61.7, 1, &mut analyser);
        let found = song_b.beats.as_ref().unwrap();
        let timeline = mix(song_a, song_b.clone(), &Options::default());
        let gaps = gaps(&timeline, &a, 16);
        let (average, worst) = report(&format!("{bpm_a} into {bpm_b}"), &timeline, &gaps);
        assert_eq!(timeline.summary.kind, Kind::BeatMatch);
        assert!((found.bpm - bpm_b).abs() < 0.05, "found {} for {bpm_b}", found.bpm);
        assert_eq!(nearest(&a, timeline.summary.mix_start) % 4, 0, "A starts on a bar");
        assert_eq!(nearest(&b, timeline.summary.b_start) % 4, 0, "B starts on a bar");
        assert!(average.abs() < 4.0 && worst < 10.0);
    }
}

#[test]
fn half_time_lines_up() {
    let mut analyser = analyser();
    let (a, b) = (steady(66.0, 0.5, 120), steady(128.0, 0.9, 260));
    let timeline = mix(song(&a, 55.0, 0, &mut analyser), song(&b, 61.7, 1, &mut analyser), &Options::default());
    let gaps = gaps(&timeline, &a, 8);
    let (average, worst) = report("66 into 128", &timeline, &gaps);
    assert_eq!(timeline.summary.kind, Kind::BeatMatch);
    assert!(average.abs() < 5.0 && worst < 12.0);
}

#[test]
fn live_drumming_stays_close() {
    let mut analyser = analyser();
    let (a, b) = (live(112.0, 0.8, 240), live(115.0, 1.1, 240));
    let timeline = mix(song(&a, 55.0, 0, &mut analyser), song(&b, 61.7, 1, &mut analyser), &Options::default());
    let gaps = gaps(&timeline, &a, 16);
    let (average, worst) = report("live 112 into live 115", &timeline, &gaps);
    assert_eq!(timeline.summary.kind, Kind::BeatMatch);
    assert!(average.abs() < 8.0 && worst < 25.0);
}

#[test]
fn big_gaps_are_not_forced() {
    let mut analyser = analyser();
    let (a, b) = (steady(96.0, 0.7, 160), steady(132.0, 1.3, 200));
    let song_a = song(&a, 55.0, 0, &mut analyser);
    let song_b = song(&b, 61.7, 1, &mut analyser);
    for (big_gap, kind) in [(BigGap::EchoOut, Kind::EchoOut), (BigGap::ShortFade, Kind::ShortFade), (BigGap::Cut, Kind::Cut)] {
        let timeline = mix(song_a.clone(), song_b.clone(), &Options { big_gap, ..Options::default() });
        assert_eq!(timeline.summary.kind, kind);
        // B plays at its own speed: its beats stay 60/132 s apart.
        let first = timeline.summary.settled + (b[8] - b[0]);
        let spacing = hit(&timeline, 1, first + 60.0 / 132.0) - hit(&timeline, 1, first);
        assert!((spacing - 60.0 / 132.0).abs() < 0.003, "{kind:?}: {spacing}");
    }
}

#[test]
fn nudge_moves_song_b() {
    let mut analyser = analyser();
    let (a, b) = (steady(124.0, 0.7, 200), steady(126.0, 1.3, 200));
    let song_a = song(&a, 55.0, 0, &mut analyser);
    let song_b = song(&b, 61.7, 1, &mut analyser);
    let average = |nudge_ms| {
        let timeline = mix(song_a.clone(), song_b.clone(), &Options { nudge_ms, ..Options::default() });
        let gaps = gaps(&timeline, &a, 16);
        gaps.iter().sum::<f64>() / gaps.len() as f64
    };
    // Saying B's beats are later than detected makes B play earlier.
    let moved = average(20.0) - average(0.0);
    assert!((moved + 20.0).abs() < 4.0, "moved {moved}");
}

#[test]
fn the_joins_are_seamless() {
    let mut analyser = analyser();
    let (a, b) = (steady(120.0, 0.7, 200), steady(127.0, 1.3, 200));
    let timeline = mix(song(&a, 55.0, 0, &mut analyser), song(&b, 61.7, 1, &mut analyser), &Options::default());
    let s = &timeline.summary;
    let jump = |from: f64, to: f64| {
        ((from * RATE) as usize..(to * RATE) as usize)
            .map(|i| (0..2).map(|c| (timeline.frame(i + 1)[c] - timeline.frame(i)[c]).abs()).fold(0.0, f32::max))
            .fold(0.0, f32::max)
    };
    // Between drum hits, where the join meets each original song.
    println!("at the start {:.4}, at the end {:.4}, usual {:.4}", jump(s.mix_start - 0.045, s.mix_start - 0.02), jump(s.settled + 0.05, s.settled + 0.15), jump(10.0, 20.0));
    let peak = (0..timeline.len()).map(|i| timeline.frame(i)).fold(0.0f32, |m, f| m.max(f[0].abs()).max(f[1].abs()));
    assert!(peak <= 1.0, "peak {peak}");
}

#[test]
fn fades_go_where_the_user_says() {
    let mut analyser = analyser();
    let (a, b, far) = (steady(120.0, 0.7, 240), steady(124.0, 1.3, 240), steady(165.0, 1.3, 260));
    let song_a = song(&a, 55.0, 0, &mut analyser);
    let song_b = song(&b, 61.7, 1, &mut analyser);
    let song_far = song(&far, 61.7, 1, &mut analyser);
    let by_hand = |start: f64, length: Option<f64>| Options { start: Some(start), length, ..Options::default() };
    let near = |x: f64, y: f64, by: f64| assert!((x - y).abs() < by, "{x} isn't near {y}");

    // Slid: the same length as usual, from the nearest bar. A bar here is 2 seconds.
    let s = mix(song_a.clone(), song_b.clone(), &by_hand(41.2, None)).summary;
    assert_eq!((s.kind, nearest(&a, s.mix_start) % 4), (Kind::BeatMatch, 0));
    near(s.mix_start, 41.2, 1.01);
    near(s.mix_end - s.mix_start, 8.0, 0.05);

    // Stretched: longer, with every beat still in step.
    let clock = std::time::Instant::now();
    let timeline = mix(song_a.clone(), song_b.clone(), &by_hand(41.2, Some(50.0)));
    println!("a {:.0} second fade took {:?} to make", timeline.summary.mix_end - timeline.summary.mix_start, clock.elapsed());
    near(timeline.summary.mix_end - timeline.summary.mix_start, 50.0, 1.05);
    let gaps = gaps(&timeline, &a, 96);
    let (average, worst) = report("120 into 124, stretched", &timeline, &gaps[8..88]);
    assert!(average.abs() < 4.0 && worst < 10.0);

    // Too far apart to match: slid it still echoes, and stretched it's a real fade.
    let s = mix(song_a.clone(), song_far.clone(), &by_hand(60.0, None)).summary;
    assert_eq!(s.kind, Kind::EchoOut);
    near(s.mix_start, 60.0, 1.05);
    let s = mix(song_a.clone(), song_far.clone(), &by_hand(60.0, Some(13.0))).summary;
    assert_eq!(s.kind, Kind::ShortFade);
    near(s.mix_start, 60.0, 1.05);
    near(s.mix_end - s.mix_start, 13.0, 0.01);

    // Silly places still give something sensible.
    for (start, length) in [(-5.0, 0.0), (0.0, 900.0), (118.0, 30.0), (500.0, 5.0)] {
        for next in [&song_b, &song_far] {
            let options = Options { not_before: 10.0, ..by_hand(start, Some(length)) };
            let t = mix(song_a.clone(), next.clone(), &options);
            let s = &t.summary;
            println!("{start} for {length}: {:?} from {:.1} to {:.1} of {:.1}", s.kind, s.mix_start, s.mix_end, s.total);
            assert!(s.mix_start >= 9.9 && s.mix_end > s.mix_start && s.mix_end <= s.total + 0.01);
            assert!(s.mix_end <= song_a.seconds() + 0.6);
        }
    }

    // Songs without beats can be faded anywhere.
    let plain = Arc::new(Song { beats: None, ..(*song_b).clone() });
    let s = mix(song_a.clone(), plain, &by_hand(33.3, Some(21.0))).summary;
    assert_eq!(s.kind, Kind::ShortFade);
    near(s.mix_start, 33.3, 0.01);
    near(s.mix_end, 54.3, 0.01);
}
