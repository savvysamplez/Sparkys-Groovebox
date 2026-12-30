//! Checks that mixes follow each other without a gap, by comparing the sound that comes
//! out with the sound that should.

use std::sync::{atomic::Ordering::Relaxed, Arc};

use groovebox_engine::{
    analyse::Beats,
    deck::{deck, Command, Deck},
    mix::{mix, skip, Kind, Options, Timeline},
    pads::{Hit, Repeat, Sample, Shape, SLOTS, WAITING},
    console::Mix,
    score::{Clip, Score, Turn},
    song::Song,
    Frame, SAMPLE_RATE,
};

const RATE: usize = SAMPLE_RATE as usize;

/// A song with its beats already known. Each one hums a different note.
fn song(bpm: f64, hz: f64, seconds: usize) -> Arc<Song> {
    let tone = |i: usize| ((i as f64 * hz / RATE as f64 * std::f64::consts::TAU).sin() * 0.3) as f32;
    let frames: Vec<Frame> = (0..seconds * RATE).map(|i| [tone(i), -tone(i)]).collect();
    let count = (seconds as f64 * bpm / 60.0) as usize - 2;
    let beats = Beats {
        times: (0..count).map(|i| 0.5 + i as f64 * 60.0 / bpm).collect(),
        per_bar: 4,
        is_bar: (0..count).map(|i| i % 4 == 0).collect(),
        bpm,
    };
    Arc::new(Song {
        title: String::new(),
        frames: Arc::new(frames),
        beats: Some(beats),
        starts: 0.0,
        ends: seconds as f64,
        gain: 1.0,
        outline: Arc::default(),
        voices: None,
    })
}

/// Renders in the same sized pieces a sound card asks for.
fn play(deck: &mut Deck, frames: usize) -> Vec<Frame> {
    let mut out = vec![[0.0; 2]; frames];
    out.chunks_mut(480).for_each(|c| deck.render(c));
    out
}

#[test]
fn one_mix_leads_into_the_next_without_a_gap() {
    let (a, b, c) = (song(120.0, 220.0, 60), song(124.0, 330.0, 60), song(121.0, 440.0, 60));
    let first = Arc::new(mix(a, b.clone(), &Options::default()));
    let second = Arc::new(mix(b.clone(), c, &Options::default()));
    assert_eq!((first.summary.kind, second.summary.kind), (Kind::BeatMatch, Kind::BeatMatch));

    let (mut deck, controls, send, _returned) = deck();
    controls.set_volume(1.0);
    controls.playing.store(true, Relaxed);
    send.send(Command::Start { number: 1, timeline: first.clone(), at: 0 }).unwrap();
    let alone = first.b_alone_from();
    let mut out = play(&mut deck, alone + 5000);
    let (number, at) = controls.place();
    assert_eq!(number, 1);
    assert!(at >= alone);

    // B carries on by itself, then becomes the start of the next mix.
    let shift = first.b_position(at) as i64 - at as i64;
    send.send(Command::Swap { number: 2, timeline: Arc::new(Timeline::solo(b)), from: 1, shift }).unwrap();
    out.extend(play(&mut deck, 9999));
    assert_eq!(controls.place().0, 2);
    send.send(Command::Swap { number: 3, timeline: second.clone(), from: 2, shift: 0 }).unwrap();
    out.extend(play(&mut deck, 40 * RATE));
    assert_eq!(controls.place().0, 3);

    // What should have come out: A, the first mix, B, the second mix, then C.
    let expected = |i: usize| {
        let in_b = first.b_position(i);
        if i < alone { first.frame(i) } else { second.frame(in_b) }
    };
    // The start fades in, and the limiter holds the sound back a moment.
    let delay = (0..2000).min_by_key(|d| {
        let error: f32 = (RATE..RATE + 500).map(|i| (out[i][0] - expected(i - d)[0]).abs()).sum();
        (error * 1e6) as u64
    }).unwrap();
    assert!(delay < 500, "held back {delay} frames");
    let worst = (RATE..out.len()).map(|i| (out[i][0] - expected(i - delay)[0]).abs()).fold(0.0, f32::max);
    assert!(worst < 0.002, "off by {worst}");
}

#[test]
fn a_mix_that_comes_too_late_is_refused() {
    let (a, b) = (song(120.0, 220.0, 60), song(124.0, 330.0, 60));
    let (mut deck, controls, send, returned) = deck();
    controls.playing.store(true, Relaxed);
    send.send(Command::Start { number: 1, timeline: Arc::new(Timeline::solo(a.clone())), at: 0 }).unwrap();
    play(&mut deck, 20 * RATE);
    let late = Arc::new(mix(a, b, &Options { soon: true, not_before: 5.0, ..Options::default() }));
    send.send(Command::Swap { number: 2, timeline: late, from: 1, shift: 0 }).unwrap();
    play(&mut deck, 100);
    assert_eq!((controls.place().0, controls.refused()), (1, 2));
    assert!(returned.try_recv().is_ok());
}

#[test]
fn mix_now_starts_at_the_next_bar() {
    let (a, b) = (song(120.0, 220.0, 120), song(124.0, 330.0, 60));
    for not_before in [10.0, 33.3, 70.1] {
        let options = Options { soon: true, not_before, ..Options::default() };
        let timeline = mix(a.clone(), b.clone(), &options);
        let start = timeline.summary.mix_start;
        assert_eq!(timeline.summary.kind, Kind::BeatMatch);
        assert!(start >= not_before && start <= not_before + 2.1, "{start} after {not_before}");
        // Bars are 2 seconds long, and the first one is at 0.5.
        assert!(((start - 0.5) / 2.0).fract().min(1.0 - ((start - 0.5) / 2.0).fract()) < 0.01);
    }
}

#[test]
fn mix_now_works_right_to_the_end() {
    let (a, b) = (song(120.0, 220.0, 60), song(124.0, 330.0, 60));
    for not_before in [50.0, 54.0, 57.0, 58.5, 59.5] {
        let timeline = mix(a.clone(), b.clone(), &Options { soon: true, not_before, ..Options::default() });
        assert!(timeline.summary.mix_start >= not_before - 0.01, "started before {not_before}");
        assert!(timeline.summary.mix_start <= 60.0);
        assert!(timeline.len() > 60 * RATE);
    }
}

#[test]
fn skip_changes_song_quickly() {
    let (a, b) = (song(120.0, 220.0, 60), song(90.0, 330.0, 60));
    let timeline = skip(a, b, 12.0, None);
    assert_eq!(timeline.join_from(), 12 * RATE);
    assert!(timeline.b_alone_from() < 12 * RATE + RATE / 2);
}

#[test]
fn pausing_and_jumping_never_click() {
    let a = song(120.0, 220.0, 60);
    let (mut deck, controls, send, _returned) = deck();
    controls.playing.store(true, Relaxed);
    send.send(Command::Start { number: 1, timeline: Arc::new(Timeline::solo(a)), at: 0 }).unwrap();
    let mut out = play(&mut deck, 12_345);
    controls.playing.store(false, Relaxed);
    out.extend(play(&mut deck, 9_876));
    assert!(out[out.len() - 100][0].abs() < 1e-4, "it should be silent while paused");
    let paused_at = controls.place().1;
    controls.playing.store(true, Relaxed);
    out.extend(play(&mut deck, 7_777));
    send.send(Command::Seek { on: 1, at: 30 * RATE + 77 }).unwrap();
    out.extend(play(&mut deck, 7_777));
    assert!(paused_at < 14_500 && controls.place().1 > 30 * RATE);
    let jump = out.windows(2).map(|w| (w[1][0] - w[0][0]).abs()).fold(0.0, f32::max);
    assert!(jump < 0.012, "a jump of {jump}"); // the tone itself moves by up to 0.0094
}

#[test]
fn the_visuals_hear_what_is_playing_at_any_volume() {
    let (a, b) = (song(120.0, 220.0, 60), song(124.0, 330.0, 60));
    let timeline = Arc::new(mix(a, b, &Options::default()));
    let (mut deck, controls, send, _returned) = deck();
    controls.set_volume(0.0);
    send.send(Command::Start { number: 1, timeline, at: 5 * RATE }).unwrap();
    assert!(controls.heard().iter().all(|s| *s == 128), "nothing is playing yet");
    controls.playing.store(true, Relaxed);
    let out = play(&mut deck, RATE);
    assert!(out[RATE / 2..].iter().all(|f| f[0].abs() < 1e-3), "it's muted");
    let heard = controls.heard();
    let (left, right) = heard.split_at(heard.len() / 2);
    assert_eq!(left.len(), 1024);
    let (low, high) = (*left.iter().min().unwrap(), *left.iter().max().unwrap());
    assert!(low < 110 && high > 146, "{low} to {high}");
    // This song's right side is its left side upside down.
    assert!(left.iter().zip(right).all(|(l, r)| (*l as i32 + *r as i32 - 256).abs() <= 1));
}

/// A sample that's the same all the way through, so it's easy to see where it plays.
fn steady(level: i16, frames: usize) -> Sample {
    Arc::new(vec![[level; 2]; frames])
}

#[test]
fn pads_play_over_the_music_and_land_on_the_beat() {
    let (mut deck, controls, send, _returned) = deck();
    controls.set_volume(1.0);
    let hit = |hit: Hit| send.send(Command::Pads(hit)).unwrap();
    play(&mut deck, RATE); // the volume takes a moment to get there
    let sample = steady(8_000, 5_000);
    hit(Hit::Load { slot: 1, sample: Some(sample.clone()), shape: Shape::default(), carry: false });
    hit(Hit::Play { slot: 1, at: 0, when: None, press: 1 });
    deck.render(&mut []);
    assert!(controls.sampling.load(Relaxed), "the sound device is opened for it");

    // On its own, with nothing playing.
    let out = play(&mut deck, RATE);
    assert!(out[1_000..4_800].iter().all(|f| (f[0] - 8_000.0 / 32_767.0).abs() < 1e-3));
    assert!(out[6_000..].iter().all(|f| f[0] == 0.0) && !controls.sampling.load(Relaxed));
    assert_eq!(controls.pads(), [0; SLOTS]);

    // Over the music, at the beat it's told to wait for. The music itself carries on just the same.
    let timeline = Arc::new(Timeline::solo(song(120.0, 220.0, 60)));
    send.send(Command::Start { number: 1, timeline: timeline.clone(), at: 0 }).unwrap();
    controls.playing.store(true, Relaxed);
    play(&mut deck, 4 * RATE);
    let beat = timeline.on_beat(controls.place().1 + RATE / 4).unwrap();
    assert_eq!(beat, 4 * RATE + RATE / 2);
    hit(Hit::Play { slot: 1, at: 0, when: Some((1, beat)), press: 2 });
    let from = controls.place().1;
    let out = play(&mut deck, RATE);
    let delay = 4 * RATE - from; // turning the music up at the start took a moment
    let first = out.iter().position(|f| f[0] + f[1] > 0.4).unwrap();
    let limiter = first as i64 - (beat - from) as i64;
    assert!((0..400).contains(&limiter), "it came {limiter} frames after the beat, {delay}");
    assert!(out[first + 5_100..].iter().all(|f| (f[0] + f[1]).abs() < 1e-3), "only the music is left");
    assert_eq!(Arc::strong_count(&sample), 2);
}

#[test]
fn pads_loop_stop_and_change_without_clicking() {
    let (mut deck, controls, send, _returned) = deck();
    controls.set_volume(1.0);
    let hit = |hit: Hit| send.send(Command::Pads(hit)).unwrap();
    let (one, two) = (steady(8_000, 3_000), steady(-8_000, 3_000));
    hit(Hit::Load { slot: 2, sample: Some(one.clone()), shape: Shape::default(), carry: false });
    hit(Hit::Loop { slot: 2, on: true });
    hit(Hit::Play { slot: 2, at: 1_500, when: None, press: 3 });
    let mut out = play(&mut deck, 48_000);
    assert!(out[1_000..].iter().all(|f| f[0] > 0.2), "it goes round");
    hit(Hit::Gain { slot: 2, gain: 0.5 });
    out.extend(play(&mut deck, 4_800));
    assert!((out.last().unwrap()[0] - 0.122).abs() < 0.01);
    hit(Hit::Load { slot: 2, sample: Some(two), shape: Shape { repeat: Repeat::Round, gain: 0.5, ..Shape::default() }, carry: false });
    hit(Hit::Play { slot: 2, at: 1_500, when: None, press: 4 });
    out.extend(play(&mut deck, 4_800));
    assert!(out.last().unwrap()[0] < -0.1);
    assert_eq!(Arc::strong_count(&one), 1, "it lets go of the old one");
    hit(Hit::Play { slot: 2, at: 0, when: Some((0, usize::MAX)), press: 5 });
    hit(Hit::StopAll { press: 5 });
    out.extend(play(&mut deck, 4_800));
    assert_eq!((out.last().unwrap()[0], controls.pads()[2]), (0.0, 0));
    let jump = out.windows(2).map(|w| (w[1][0] - w[0][0]).abs()).fold(0.0, f32::max);
    assert!(jump < 0.02, "a jump of {jump}");

    // A sample that's only listened to is heard, but isn't kept with what was playing.
    let kept = controls.grabber.take(60).len();
    hit(Hit::Load { slot: 0, sample: Some(one), shape: Shape::default(), carry: false });
    hit(Hit::Play { slot: 0, at: 0, when: Some((9, 9)), press: 6 });
    deck.render(&mut [[0.0; 2]; 0]);
    let out = play(&mut deck, 2_000);
    assert!(out[1_000][0] > 0.2 && controls.pads()[0] != WAITING);
    assert!(controls.grabber.take(60).len() <= kept);
}

#[test]
fn the_next_beat_is_found_all_through_a_mix() {
    let (a, b) = (song(120.0, 220.0, 60), song(124.0, 330.0, 60));
    let timeline = mix(a, b, &Options::default());
    let beat = RATE / 2; // the songs start on a beat half a second in, at 120 a minute
    let second = |s: f64| (s * RATE as f64) as usize;
    assert_eq!(timeline.on_beat(second(10.2)), Some(21 * beat));
    assert_eq!(timeline.on_beat(second(10.05)), Some(second(10.05)), "a little late is near enough");
    let middle = (timeline.summary.mix_start + timeline.summary.mix_end) / 2.0;
    assert_eq!(timeline.on_beat(second(middle)).unwrap() % beat, 0, "the first song's beat carries on through the mix");
    let after = timeline.b_alone_from() + 1_000;
    let from_b = timeline.on_beat(after).unwrap();
    let b_time = timeline.b_position(from_b) as f64 / RATE as f64;
    let beats = (b_time - 0.5) * 124.0 / 60.0;
    assert!(from_b >= after && (beats - beats.round()).abs() < 0.05, "{beats}");
    assert_eq!(timeline.on_beat(timeline.len()), None);
}

#[test]
fn the_studio_gives_way_to_the_music() {
    let (mut deck, controls, send, _returned) = deck();
    controls.set_volume(1.0);
    let sound = steady(8_000, 5 * RATE);
    let clip = Clip { sound, track: 0, at: 0, len: 5 * RATE, every: 5 * RATE, skip: 0 };
    let score = Arc::new(Score::new(vec![clip], 5 * RATE, RATE as f64 / 2.0, Mix::default(), true));
    send.send(Command::Start { number: 1, timeline: Arc::new(Timeline::solo(song(120.0, 220.0, 60))), at: 0 }).unwrap();
    controls.playing.store(true, Relaxed);
    play(&mut deck, RATE);

    // The music is told to pause a moment after the studio starts, which mustn't stop the studio.
    send.send(Command::Studio(Turn::load(score.clone()))).unwrap();
    send.send(Command::Studio(Turn::Play { at: 0 })).unwrap();
    play(&mut deck, 1_000);
    controls.playing.store(false, Relaxed);
    let out = play(&mut deck, RATE);
    assert!(controls.studio() > 0 && out[5_000..].iter().all(|f| (f[0] - 8_000.0 / 32_767.0).abs() < 1e-3));

    controls.playing.store(true, Relaxed);
    let out = play(&mut deck, RATE);
    assert_eq!(controls.studio(), 0);
    assert!(out[1_000..].iter().all(|f| (f[0] + f[1]).abs() < 1e-3), "only the music is left");
}

#[test]
fn the_equaliser_changes_the_music_but_not_the_pads_or_what_is_grabbed() {
    let (mut deck, controls, send, _returned) = deck();
    controls.set_volume(1.0);
    controls.set_eq(&[-12.0; 5], None);
    controls.playing.store(true, Relaxed);
    send.send(Command::Start { number: 1, timeline: Arc::new(Timeline::solo(song(120.0, 440.0, 10))), at: 0 }).unwrap();
    let loudest = |sound: &[Frame]| sound.iter().map(|f| f[0].abs()).fold(0.0, f32::max);
    let heard = loudest(&play(&mut deck, 2 * RATE)[RATE..]);
    assert!(heard < 0.15, "the music is turned down, to {heard}");
    let kept = controls.grabber.take(1);
    let grabbed = kept.iter().map(|f| f[0].unsigned_abs()).max().unwrap() as f32 / 32_768.0;
    assert!((grabbed - 0.3).abs() < 0.01, "but not in the grab, at {grabbed}");

    controls.playing.store(false, Relaxed);
    play(&mut deck, RATE);
    let tone: Sample = Arc::new((0..RATE).map(|i| [((i as f64 * 440.0 / RATE as f64 * std::f64::consts::TAU).sin() * 9_830.0) as i16; 2]).collect());
    send.send(Command::Pads(Hit::Load { slot: 1, sample: Some(tone), shape: Shape::default(), carry: false })).unwrap();
    send.send(Command::Pads(Hit::Play { slot: 1, at: 0, when: None, press: 1 })).unwrap();
    let pad = loudest(&play(&mut deck, RATE / 2));
    assert!((pad - 0.3).abs() < 0.01, "a pad plays as it is, at {pad}");
}
