//! Checks the two decks that are worked by hand, by listening to what comes out.

use std::{
    f64::consts::TAU,
    sync::{atomic::Ordering::Relaxed, mpsc::Sender, Arc},
    time::Instant,
};

use groovebox_engine::{
    analyse::Beats,
    booth::{Act, CueAt, Mixer, Rules, Strip, Taken},
    deck::{deck, Command, Controls, Deck},
    mix::Timeline,
    song::Song,
    Frame, SAMPLE_RATE,
};

const RATE: f64 = SAMPLE_RATE as f64;

fn song(bpm: f64, seconds: f64, sound: impl Fn(f64) -> f64) -> Arc<Song> {
    let frames: Vec<Frame> = (0..(seconds * RATE) as usize).map(|i| [sound(i as f64 / RATE) as f32; 2]).collect();
    let count = ((seconds - 1.0) * bpm / 60.0) as usize;
    let beats = Beats {
        times: (0..count).map(|i| 0.5 + i as f64 * 60.0 / bpm).collect(),
        per_bar: 4,
        is_bar: (0..count).map(|i| i % 4 == 0).collect(),
        bpm,
    };
    Arc::new(Song { title: String::new(), frames: Arc::new(frames), beats: Some(beats), starts: 0.0, ends: seconds, gain: 1.0, voices: None, outline: Arc::default() })
}

fn tone(hz: f64) -> Arc<Song> {
    song(120.0, 40.0, move |t| (TAU * hz * t).sin() * 0.3)
}

/// A short tick on each beat, at a pitch of its own.
fn ticks(bpm: f64, hz: f64) -> Arc<Song> {
    song(bpm, 60.0, move |t| {
        let since = (t - 0.5).rem_euclid(60.0 / bpm);
        if t < 0.5 { 0.0 } else { (TAU * hz * since).sin() * 0.5 * (-since * 60.0).exp() }
    })
}

struct Rig {
    deck: Deck,
    controls: Arc<Controls>,
    send: Sender<Command>,
}

impl Rig {
    fn new() -> Self {
        let (deck, controls, send, _) = deck();
        controls.set_volume(1.0);
        let mut rig = Self { deck, controls, send };
        rig.act(Act::Open(None));
        rig.play(0.1);
        rig
    }

    fn act(&self, act: Act) {
        self.send.send(Command::Booth(act)).unwrap();
    }

    fn play(&mut self, seconds: f64) -> Vec<f32> {
        let mut out = vec![[0.0; 2]; (seconds * RATE) as usize];
        out.chunks_mut(441).for_each(|c| self.deck.render(c));
        out.iter().map(|f| f[0]).collect()
    }

    fn mix(&self, change: impl FnOnce(&mut Mixer)) {
        let mut mixer = Mixer { cross: 0.0, ..Mixer::default() };
        change(&mut mixer);
        self.act(Act::Mix(mixer));
    }

    fn at(&self, side: usize) -> f64 {
        self.controls.side(side).at / RATE
    }
}

fn level(sound: &[f32]) -> f64 {
    (sound.iter().map(|s| (*s as f64).powi(2)).sum::<f64>() / sound.len() as f64).sqrt()
}

fn decibels(sound: &[f32], than: &[f32]) -> f64 {
    20.0 * (level(sound) / level(than)).max(1e-9).log10()
}

fn pitch(sound: &[f32]) -> f64 {
    sound.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count() as f64 / (sound.len() as f64 / RATE)
}

fn biggest_step(sound: &[f32]) -> f32 {
    sound.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f32::max)
}

#[test]
fn it_takes_over_from_auto_mix_and_gives_back_without_a_gap() {
    let (mut deck, controls, send, returned) = deck();
    controls.set_volume(1.0);
    controls.playing.store(true, Relaxed);
    let song = tone(220.0);
    let timeline = Arc::new(Timeline::solo(song.clone()));
    send.send(Command::Start { number: 5, timeline, at: 44_100 }).unwrap();
    let mut out = Vec::new();
    let mut play = |deck: &mut Deck, seconds: f64| {
        let mut part = vec![[0.0; 2]; (seconds * RATE) as usize];
        part.chunks_mut(441).for_each(|c| deck.render(c));
        out.extend(part.iter().map(|f| f[0]));
    };
    play(&mut deck, 1.0);
    let mixer = Mixer { cross: 0.0, ..Mixer::default() };
    send.send(Command::Booth(Act::Mix(mixer))).unwrap();
    send.send(Command::Booth(Act::Open(Some(Taken { number: 9, song: song.clone(), shift: 0 })))).unwrap();
    play(&mut deck, 1.0);
    let side = controls.side(0);
    assert!(side.playing && side.number == 9 && controls.playing.load(Relaxed));
    assert!((side.at / RATE - 3.0).abs() < 0.03, "{}", side.at / RATE);
    assert!(returned.try_recv().is_ok(), "the timeline's memory is given back");
    let again = Arc::new(Timeline::solo(song));
    send.send(Command::Booth(Act::Close(Some((0, 6, again))))).unwrap();
    play(&mut deck, 1.0);
    let (number, at) = controls.place();
    assert!(number == 6 && controls.playing.load(Relaxed));
    assert!((at as f64 / RATE - 4.0).abs() < 0.03, "{}", at as f64 / RATE);
    let settled = &out[8820..];
    let usual = level(&settled[..4410]);
    for part in settled.chunks_exact(441) {
        assert!((level(part) / usual - 1.0).abs() < 0.35, "the sound dipped to {:.2}", level(part) / usual);
    }
    assert!(biggest_step(settled) < 0.03, "a click of {}", biggest_step(settled));
}

#[test]
fn it_takes_over_on_the_deck_that_the_crossfader_is_at() {
    let (mut deck, controls, send, _returned) = deck();
    controls.set_volume(1.0);
    controls.playing.store(true, Relaxed);
    let song = tone(220.0);
    send.send(Command::Start { number: 5, timeline: Arc::new(Timeline::solo(song.clone())), at: 44_100 }).unwrap();
    let mut out = Vec::new();
    let mut play = |deck: &mut Deck, seconds: f64| {
        let mut part = vec![[0.0; 2]; (seconds * RATE) as usize];
        part.chunks_mut(441).for_each(|c| deck.render(c));
        out.extend(part.iter().map(|f| f[0]));
    };
    play(&mut deck, 1.0);
    send.send(Command::Booth(Act::Mix(Mixer { cross: 1.0, ..Mixer::default() }))).unwrap();
    send.send(Command::Booth(Act::Open(Some(Taken { number: 9, song, shift: 0 })))).unwrap();
    play(&mut deck, 1.0);
    let side = controls.side(1);
    assert!(side.playing && side.number == 9 && controls.side(0).number == 0);
    assert!((side.at / RATE - 3.0).abs() < 0.03, "{}", side.at / RATE);
    let settled = &out[8820..];
    let usual = level(&settled[..4410]);
    for part in settled.chunks_exact(441) {
        assert!((level(part) / usual - 1.0).abs() < 0.35, "the sound dipped to {:.2}", level(part) / usual);
    }
    assert!(biggest_step(settled) < 0.03, "a click of {}", biggest_step(settled));
}

#[test]
fn it_opens_and_closes_when_nothing_is_playing() {
    let mut rig = Rig::new();
    assert_eq!(level(&rig.play(0.2)), 0.0);
    assert!(!rig.controls.playing.load(Relaxed) && rig.controls.booth.load(Relaxed));
    rig.act(Act::Play { side: 1, on: true });
    rig.act(Act::Cue { side: 1, down: true });
    rig.act(Act::Close(None));
    assert_eq!(level(&rig.play(0.2)), 0.0);
    assert!(!rig.controls.playing.load(Relaxed) && !rig.controls.booth.load(Relaxed));
}

#[test]
fn songs_wait_at_their_first_bar_and_the_cue_button_works() {
    let mut rig = Rig::new();
    rig.mix(|_| {});
    rig.act(Act::Load { side: 0, number: 1, song: tone(220.0) });
    rig.play(0.1);
    assert!((rig.at(0) - 0.5).abs() < 1e-6 && !rig.controls.side(0).playing);
    // Held, it plays from the cue. Let go, it goes back.
    rig.act(Act::Cue { side: 0, down: true });
    assert!(level(&rig.play(0.5)[8820..]) > 0.1);
    assert!((rig.at(0) - 1.0).abs() < 0.02, "{}", rig.at(0));
    rig.act(Act::Cue { side: 0, down: false });
    rig.play(0.1);
    assert!((rig.at(0) - 0.5).abs() < 1e-6 && !rig.controls.side(0).playing);
    // Pressing play while it's held keeps it going.
    rig.act(Act::Cue { side: 0, down: true });
    rig.play(0.2);
    rig.act(Act::Play { side: 0, on: true });
    rig.act(Act::Cue { side: 0, down: false });
    rig.play(0.8);
    assert!(rig.controls.side(0).playing && (rig.at(0) - 1.5).abs() < 0.02);
    // While it plays, cue stops it there.
    rig.act(Act::Cue { side: 0, down: true });
    rig.act(Act::Cue { side: 0, down: false });
    assert!(level(&rig.play(0.3)[4410..]) < 1e-4);
    assert!((rig.at(0) - 0.5).abs() < 1e-6);
    // Somewhere else, cue marks a new place.
    rig.act(Act::Seek { side: 0, at: 9.0 });
    rig.act(Act::Cue { side: 0, down: true });
    rig.act(Act::Cue { side: 0, down: false });
    rig.play(0.1);
    assert!((rig.controls.side(0).cue / RATE - 9.0).abs() < 1e-6 && (rig.at(0) - 9.0).abs() < 1e-6);
}

#[test]
fn the_mixer_does_what_its_knobs_say() {
    for (hz, band) in [(60.0, 0), (800.0, 1), (8000.0, 2)] {
        let mut rig = Rig::new();
        rig.mix(|_| {});
        rig.act(Act::Lock { side: 0, on: false });
        rig.act(Act::Load { side: 0, number: 1, song: tone(hz) });
        rig.act(Act::Play { side: 0, on: true });
        rig.play(0.5);
        let flat = rig.play(0.5);
        assert!((level(&flat) - 0.3 / 2f64.sqrt()).abs() < 0.01, "{hz} Hz is left alone when flat: {}", level(&flat));
        let mut with = |change: &dyn Fn(&mut Mixer)| {
            rig.mix(change);
            rig.play(0.3);
            decibels(&rig.play(0.5), &flat)
        };
        for other in 0..3 {
            let killed = with(&|m| m.strips[0].kill[other] = true);
            if other == band {
                assert!(killed < -30.0, "{hz} Hz killed only {killed:.1} dB");
            } else {
                assert!(killed.abs() < 0.8, "killing {other} moved {hz} Hz by {killed:.1} dB");
            }
        }
        assert!((with(&|m| m.strips[0].eq[band] = 1.0) - 6.0).abs() < 0.5);
        assert!((with(&|m| m.strips[0].gain = -0.5) + 6.0).abs() < 0.1);
        assert!(with(&|m| m.strips[0].fader = 0.0) < -80.0);
        assert!(with(&|m| m.cross = 1.0) < -80.0);
        assert!((with(&|m| m.cross = 0.5) + 3.0).abs() < 0.1);
        assert!(with(&|m| (m.cross, m.sharp) = (0.9, true)).abs() < 0.1);
        assert!(with(&|m| (m.cross, m.sharp) = (1.0, true)) < -80.0);
        rig.controls.peak(0);
        rig.mix(|m| m.strips[0] = Strip { fader: 0.0, ..Strip::default() });
        rig.play(0.5);
        let peak = rig.controls.peak(0);
        assert!((peak - 0.3).abs() < 0.03, "the meter shows it before the fader: {peak}");
    }
}

#[test]
fn key_lock_keeps_the_notes_the_same() {
    for (lock, speed, hz) in [(true, 1.08, 440.0), (true, 0.84, 440.0), (false, 1.08, 475.2), (false, 0.84, 369.6)] {
        let mut rig = Rig::new();
        rig.mix(|_| {});
        rig.act(Act::Load { side: 0, number: 1, song: tone(440.0) });
        rig.act(Act::Lock { side: 0, on: lock });
        rig.act(Act::Speed { side: 0, speed });
        rig.act(Act::Play { side: 0, on: true });
        rig.play(1.0);
        let before = rig.at(0);
        let sound = rig.play(2.0);
        assert!((rig.at(0) - before - 2.0 * speed).abs() < 0.02);
        assert!((pitch(&sound) - hz).abs() < 2.0, "{} Hz at {speed}, not {hz}", pitch(&sound));
        assert!((level(&sound) - 0.212).abs() < 0.03, "{}", level(&sound));
    }
}

/// When each tick begins, in seconds, for ticks at this pitch.
fn heard_ticks(sound: &[f32], hz: f64) -> Vec<f64> {
    // How much of that pitch there is, over a few milliseconds.
    let size = 220;
    let strength: Vec<f64> = (0..sound.len().saturating_sub(size) / 22)
        .map(|n| {
            let (mut c, mut s) = (0.0, 0.0);
            for i in 0..size {
                let (x, w) = (sound[n * 22 + i] as f64, TAU * hz * i as f64 / RATE);
                (c, s) = (c + x * w.cos(), s + x * w.sin());
            }
            (c * c + s * s).sqrt()
        })
        .collect();
    let most = strength.iter().copied().fold(0.0, f64::max);
    let mut found: Vec<f64> = Vec::new();
    for i in 1..strength.len() {
        let t = i as f64 * 22.0 / RATE;
        if strength[i] > most * 0.4 && strength[i - 1] <= most * 0.4 && found.last().is_none_or(|l| t - l > 0.1) {
            found.push(t);
        }
    }
    found
}

#[test]
fn what_is_heard_is_where_it_says_it_is() {
    for lock in [false, true] {
        for speed in [1.0, 1.06, 0.9] {
            let mut rig = Rig::new();
            rig.mix(|_| {});
            rig.act(Act::Load { side: 0, number: 1, song: ticks(120.0, 1000.0) });
            rig.act(Act::Lock { side: 0, on: lock });
            rig.act(Act::Speed { side: 0, speed });
            rig.act(Act::Seek { side: 0, at: 3.2 });
            rig.act(Act::Play { side: 0, on: true });
            let sound = rig.play(5.0);
            let first = (3.5 - 3.2) / speed + 0.005; // the limiter holds it back 5 ms
            for (i, t) in heard_ticks(&sound, 1000.0).iter().enumerate() {
                let due = first + i as f64 * 0.5 / speed;
                assert!((t - due).abs() < 0.012, "lock {lock}, speed {speed}: tick {i} at {t:.3} and not {due:.3}");
            }
        }
    }
}

#[test]
fn sync_lines_the_beats_up_and_keeps_them_there() {
    for (one, other, lock) in [(120.0, 126.0, true), (120.0, 126.0, false), (128.0, 65.0, true), (90.0, 176.0, false)] {
        let mut rig = Rig::new();
        rig.mix(|m| m.cross = 0.5);
        rig.act(Act::Load { side: 0, number: 1, song: ticks(one, 1000.0) });
        rig.act(Act::Load { side: 1, number: 2, song: ticks(other, 3300.0) });
        for side in 0..2 {
            rig.act(Act::Lock { side, on: lock });
        }
        rig.act(Act::Play { side: 0, on: true });
        rig.play(2.37);
        rig.act(Act::Sync(Some(1)));
        rig.act(Act::Play { side: 1, on: true });
        rig.play(1.5);
        let check = |rig: &mut Rig, what: &str| {
            let sound = rig.play(6.0);
            let (a, b) = (heard_ticks(&sound, 1000.0), heard_ticks(&sound, 3300.0));
            assert!(a.len() > 7 && b.len() > 4, "{} and {}", a.len(), b.len());
            // The one with fewer beats is the one that has to have them all matched.
            let (few, many) = if a.len() <= b.len() { (&a, &b) } else { (&b, &a) };
            for t in few.iter().filter(|t| (0.2..5.8).contains(*t)) {
                let near = many.iter().map(|m| (m - t).abs()).fold(9.0, f64::min);
                assert!(near < 0.012, "{what}: {one} and {other}, lock {lock}: {:.0} ms apart at {t:.2}", near * 1000.0);
            }
        };
        check(&mut rig, "at first");
        // Changing the other deck's speed takes this one with it.
        rig.act(Act::Speed { side: 0, speed: 1.05 });
        rig.play(1.0);
        check(&mut rig, "faster");
        // A nudge the user makes is kept.
        rig.act(Act::Nudge { side: 1, by: 0.05 });
        rig.play(1.0);
        rig.act(Act::Nudge { side: 1, by: 0.0 });
        rig.play(2.0);
        let sound = rig.play(3.0);
        let (a, b) = (heard_ticks(&sound, 1000.0), heard_ticks(&sound, 3300.0));
        let apart = a.iter().filter(|t| (0.5..2.5).contains(*t)).map(|t| b.iter().map(|m| (m - t).abs()).fold(9.0, f64::min)).fold(9.0, f64::min);
        assert!(apart > 0.025, "{one} and {other}: the nudge was undone, {apart:.3}");
        // Moving its own slider lets go.
        rig.act(Act::Speed { side: 1, speed: 1.0 });
        rig.play(0.1);
        assert!(!rig.controls.side(1).synced && rig.controls.side(1).speed == 1.0);
    }
}

#[test]
fn a_deck_that_is_playing_does_not_change_for_one_that_is_not() {
    let mut rig = Rig::new();
    rig.act(Act::Load { side: 0, number: 1, song: ticks(120.0, 1000.0) });
    rig.act(Act::Load { side: 1, number: 2, song: ticks(126.0, 1000.0) });
    rig.act(Act::Sync(Some(1)));
    rig.play(0.1);
    let speed = rig.controls.side(1).speed;
    assert!((speed - 120.0 / 126.0).abs() < 1e-6, "{speed}");
    rig.act(Act::Play { side: 1, on: true });
    rig.act(Act::Load { side: 0, number: 3, song: ticks(100.0, 1000.0) });
    rig.play(1.0);
    assert_eq!(rig.controls.side(1).speed, speed);
}

#[test]
fn a_hand_moves_the_record() {
    let mut rig = Rig::new();
    rig.mix(|_| {});
    rig.act(Act::Load { side: 0, number: 1, song: tone(220.0) });
    rig.act(Act::Play { side: 0, on: true });
    rig.play(1.0);
    let here = rig.at(0);
    rig.act(Act::Hold { side: 0, to: Some(here) });
    rig.play(0.3);
    assert!(level(&rig.play(0.2)) < 1e-3, "it's quiet while it's held still");
    assert!((rig.at(0) - here).abs() < 0.002 && rig.controls.side(0).playing);
    rig.act(Act::Hold { side: 0, to: Some(here + 0.3) });
    let sound = rig.play(0.3);
    assert!(level(&sound) > 0.05, "moving it makes a sound");
    assert!((rig.at(0) - here - 0.3).abs() < 0.002, "{}", rig.at(0) - here);
    rig.act(Act::Hold { side: 0, to: None });
    rig.play(1.0);
    assert!((rig.at(0) - here - 1.3).abs() < 0.03, "it carries on once it's let go");
    // Let go of at once, it's still where the hand left it.
    let here = rig.at(0);
    rig.act(Act::Play { side: 0, on: false });
    rig.act(Act::Hold { side: 0, to: Some(here) });
    rig.act(Act::Hold { side: 0, to: Some(here + 2.0) });
    rig.act(Act::Hold { side: 0, to: None });
    assert!(biggest_step(&rig.play(0.2)) < 0.03);
    assert!((rig.at(0) - here - 2.0).abs() < 1e-3, "{}", rig.at(0) - here);
    rig.act(Act::Play { side: 0, on: true });
    // Past the start there's only silence, and it stops at the end.
    rig.act(Act::Hold { side: 0, to: Some(-60.0) });
    rig.play(4.0);
    assert!(rig.at(0) > -2.01);
    rig.act(Act::Hold { side: 0, to: None });
    rig.act(Act::Seek { side: 0, at: 39.5 });
    rig.play(1.0);
    assert!(!rig.controls.side(0).playing && !rig.controls.playing.load(Relaxed));
}

#[test]
fn nothing_clicks() {
    let mut rig = Rig::new();
    rig.mix(|_| {});
    rig.act(Act::Load { side: 0, number: 1, song: tone(110.0) });
    rig.act(Act::Load { side: 1, number: 2, song: tone(110.0) });
    let mut out = Vec::new();
    let moves: Vec<Box<dyn Fn() -> Act>> = vec![
        Box::new(|| Act::Play { side: 0, on: true }),
        Box::new(|| Act::Speed { side: 0, speed: 1.04 }),
        Box::new(|| Act::Seek { side: 0, at: 12.345 }),
        Box::new(|| Act::Lock { side: 0, on: false }),
        Box::new(|| Act::Lock { side: 0, on: true }),
        Box::new(|| Act::Cue { side: 0, down: true }),
        Box::new(|| Act::Cue { side: 0, down: true }),
        Box::new(|| Act::Cue { side: 0, down: false }),
        Box::new(|| Act::Play { side: 0, on: true }),
        Box::new(|| Act::Nudge { side: 0, by: 0.04 }),
        Box::new(|| Act::Nudge { side: 0, by: 0.0 }),
        Box::new(|| Act::Mix(Mixer { cross: 1.0, sharp: true, ..Mixer::default() })),
        Box::new(|| Act::Mix(Mixer { cross: 0.0, sharp: true, ..Mixer::default() })),
        Box::new(|| Act::Load { side: 0, number: 3, song: tone(110.0) }),
        Box::new(|| Act::Play { side: 0, on: true }),
        Box::new(|| Act::Close(None)),
    ];
    for act in moves {
        rig.act(act());
        out.extend(rig.play(0.31));
    }
    // A pure 110 Hz tone at this level moves by at most 0.005 a sample.
    assert!(biggest_step(&out) < 0.012, "a click of {}", biggest_step(&out));
}

#[test]
fn both_decks_are_worked_out_well_ahead_of_time() {
    let mut rig = Rig::new();
    let noisy = |seed: f64| song(120.0, 40.0, move |t| ((t * 9871.0 + seed).sin() * 43758.5).fract() * 0.3);
    for side in 0..2 {
        rig.act(Act::Load { side, number: side as u32 + 1, song: noisy(side as f64) });
        rig.act(Act::Speed { side, speed: 1.05 });
        rig.act(Act::Play { side, on: true });
    }
    rig.play(0.5);
    // In 10 ms pieces, as the sound card asks for them.
    let (mut worst, mut all) = (0.0f64, 0.0);
    for i in 0..1000 {
        if i % 50 == 0 {
            rig.act(Act::Seek { side: i / 50 % 2, at: 5.0 });
        }
        let clock = Instant::now();
        rig.play(0.01);
        let took = clock.elapsed().as_secs_f64() * 1000.0;
        worst = worst.max(took);
        all += took;
    }
    println!("each 10 ms took {:.2} ms, and {worst:.2} ms at worst", all / 1000.0);
    assert!(all / 1000.0 < 4.0, "{:.2} ms for each 10", all / 1000.0);
}

#[test]
fn a_loop_keeps_perfect_time() {
    for (lock, speed) in [(true, 1.0), (true, 1.06), (false, 0.93)] {
        for count in [0.5, 1.0, 4.0] {
            let mut rig = Rig::new();
            rig.mix(|_| {});
            rig.act(Act::Load { side: 0, number: 1, song: ticks(120.0, 1000.0) });
            rig.act(Act::Lock { side: 0, on: lock });
            rig.act(Act::Speed { side: 0, speed });
            rig.act(Act::Seek { side: 0, at: 4.4 }); // a little early for the beat at 4.5
            rig.act(Act::Play { side: 0, on: true });
            rig.act(Act::Loop { side: 0, beats: Some(count) });
            let sound = rig.play(12.0);
            let what = format!("lock {lock}, speed {speed}, {count} beats");
            let shown = rig.controls.side(0);
            assert_eq!((shown.from, shown.to).0.map(|f| (f / RATE * 1000.0).round()), Some(4500.0), "{what}");
            assert!((shown.to.unwrap() / RATE - 4.5 - count * 0.5).abs() < 1e-6, "{what}");
            assert!(rig.at(0) > 4.45 && rig.at(0) < 4.5 + count * 0.5, "{what}: it's at {}", rig.at(0));
            let gap = count.min(1.0) * 0.5 / speed;
            let first = 0.1 / speed + 0.005;
            let heard = heard_ticks(&sound, 1000.0);
            assert!(heard.len() as f64 > 11.5 / gap, "{what}: {} ticks", heard.len());
            for (i, t) in heard.iter().enumerate() {
                let due = first + i as f64 * gap;
                assert!((t - due).abs() < 0.012, "{what}: tick {i} at {t:.3} and not {due:.3}");
            }
            // Letting go of it carries on from there.
            rig.act(Act::Loop { side: 0, beats: None });
            rig.play(count * 0.5 / speed + 1.0);
            assert!(rig.at(0) > 4.5 + count * 0.5 && rig.controls.side(0).from.is_none(), "{what}");
        }
    }
}

#[test]
fn loops_can_be_made_by_hand_resized_and_left() {
    let mut rig = Rig::new();
    rig.mix(|_| {});
    rig.act(Act::Load { side: 0, number: 1, song: tone(110.0) });
    rig.act(Act::LoopOut { side: 0 }); // nothing to end
    rig.act(Act::Seek { side: 0, at: 6.46 });
    rig.act(Act::Play { side: 0, on: true });
    let mut out = rig.play(0.01);
    let ends = |rig: &Rig| {
        let s = rig.controls.side(0);
        (s.from.map(|f| f / RATE), s.to.map(|t| t / RATE))
    };
    let near = |a: (Option<f64>, Option<f64>), b: (f64, f64)| (a.0.unwrap() - b.0).abs() < 1e-6 && (a.1.unwrap() - b.1).abs() < 1e-6;
    // Both ends catch on the beat, and the end can be a little late.
    rig.act(Act::LoopIn { side: 0 });
    out.extend(rig.play(1.1));
    assert!(ends(&rig).0.is_some() && ends(&rig).1.is_none());
    rig.act(Act::LoopOut { side: 0 });
    out.extend(rig.play(0.01));
    assert!(near(ends(&rig), (6.5, 7.5)), "{:?}", ends(&rig));
    assert!((rig.at(0) - 6.58).abs() < 0.01, "it kept time, at {}", rig.at(0));
    // Shorter, and it's put back inside.
    out.extend(rig.play(0.8));
    rig.act(Act::Loop { side: 0, beats: Some(1.0) });
    out.extend(rig.play(0.01));
    assert!(near(ends(&rig), (6.5, 7.0)) && rig.at(0) < 7.0, "{:?} at {}", ends(&rig), rig.at(0));
    out.extend(rig.play(3.0));
    assert!(biggest_step(&out) < 0.012, "a click of {}", biggest_step(&out));
    // Jumping somewhere else leaves it, but moving about inside doesn't.
    rig.act(Act::Seek { side: 0, at: 6.7 });
    rig.play(0.01);
    assert!(ends(&rig).1.is_some());
    rig.act(Act::Hot { side: 0, to: Some(20.0) });
    rig.play(0.01);
    assert!(ends(&rig) == (None, None) && rig.at(0) > 20.0);
    // One that would run past the end of the song isn't made.
    rig.act(Act::Seek { side: 0, at: 39.0 });
    rig.act(Act::Loop { side: 0, beats: Some(32.0) });
    rig.play(0.01);
    assert!(ends(&rig).1.is_none());
}

#[test]
fn sync_holds_through_a_loop() {
    for (looped, count) in [(0, 1.0), (1, 4.0), (1, 0.25)] {
        let mut rig = Rig::new();
        rig.mix(|m| m.cross = 0.5);
        rig.act(Act::Load { side: 0, number: 1, song: ticks(120.0, 1000.0) });
        rig.act(Act::Load { side: 1, number: 2, song: ticks(126.0, 3300.0) });
        rig.act(Act::Play { side: 0, on: true });
        rig.play(2.37);
        rig.act(Act::Sync(Some(1)));
        rig.act(Act::Play { side: 1, on: true });
        rig.play(2.0);
        rig.act(Act::Loop { side: looped, beats: Some(count) });
        let within = |sound: &[f32], what: &str| {
            let (a, b) = (heard_ticks(sound, 1000.0), heard_ticks(sound, 3300.0));
            for t in a.iter().filter(|t| (0.2..sound.len() as f64 / RATE - 0.2).contains(*t)) {
                let near = b.iter().map(|m| (m - t).abs()).fold(9.0, f64::min);
                assert!(near < 0.015, "deck {looped}, {count} beats, {what}: {:.0} ms apart at {t:.2}", near * 1000.0);
            }
        };
        let sound = rig.play(6.0);
        if count >= 1.0 {
            within(&sound, "in the loop");
        } else {
            let s = rig.controls.side(looped);
            assert!(s.to.is_some() && s.at < s.to.unwrap(), "sync pulled it out of the loop");
        }
        rig.act(Act::Loop { side: looped, beats: None });
        rig.play(1.0);
        within(&rig.play(4.0), "afterwards");
    }
}

#[test]
fn hot_cues_jump_and_can_be_tried() {
    let mut rig = Rig::new();
    rig.act(Act::Hot { side: 0, to: Some(3.0) }); // with no song
    rig.act(Act::Load { side: 0, number: 1, song: tone(110.0) });
    // Stopped, it plays while it's held and goes back there, wherever the main cue is.
    rig.act(Act::Hot { side: 0, to: Some(10.0) });
    rig.play(1.0);
    assert!((rig.at(0) - 11.0).abs() < 0.03 && !rig.controls.side(0).playing);
    rig.act(Act::Hot { side: 0, to: None });
    rig.play(0.2);
    assert!((rig.at(0) - 10.0).abs() < 1e-3, "{}", rig.at(0));
    // Pressing play while it's held carries on.
    rig.act(Act::Hot { side: 0, to: Some(12.0) });
    rig.play(0.5);
    rig.act(Act::Play { side: 0, on: true });
    rig.act(Act::Hot { side: 0, to: None });
    rig.play(0.5);
    assert!((rig.at(0) - 13.0).abs() < 0.03 && rig.controls.side(0).playing);
    // Playing, it jumps and keeps going.
    rig.act(Act::Hot { side: 0, to: Some(5.0) });
    rig.act(Act::Hot { side: 0, to: None });
    rig.play(1.0);
    assert!((rig.at(0) - 6.0).abs() < 0.03 && rig.controls.side(0).playing);
}

#[test]
fn a_song_waits_where_the_user_wants_it_to() {
    let mut late = (*ticks(120.0, 900.0)).clone();
    late.starts = 1.2;
    let late = Arc::new(late);
    for (cue_at, want) in [(CueAt::Bar, 2.5), (CueAt::Sound, 1.2), (CueAt::Start, 0.0)] {
        let mut rig = Rig::new();
        rig.act(Act::Rules(Rules { cue_at, ..Rules::default() }));
        rig.act(Act::Load { side: 0, number: 1, song: late.clone() });
        rig.play(0.05);
        assert!((rig.at(0) - want).abs() < 0.001, "{cue_at:?} waits at {}", rig.at(0));
    }
}

#[test]
fn it_can_slow_down_like_a_record() {
    let mut rig = Rig::new();
    rig.mix(|_| {});
    rig.act(Act::Rules(Rules { brake: 1.0, ..Rules::default() }));
    rig.act(Act::Load { side: 0, number: 1, song: tone(400.0) });
    rig.act(Act::Play { side: 0, on: true });
    rig.play(1.0);
    let before = rig.at(0);
    rig.act(Act::Play { side: 0, on: false });
    let first = rig.play(0.25);
    assert!(!rig.controls.side(0).playing, "the button says it has stopped at once");
    let second = rig.play(0.25);
    assert!(pitch(&second) < pitch(&first) - 60.0, "{} then {}", pitch(&first), pitch(&second));
    let moved = [first, second, rig.play(0.6)].concat();
    assert!(biggest_step(&moved) < 0.05, "it doesn't click");
    let gone = rig.at(0) - before;
    assert!((0.45..0.55).contains(&gone), "half as far as at full speed, not {gone}");
    assert!(level(&rig.play(0.2)) < 1e-4, "and then there's nothing");
    // Pressing Play while it's slowing down picks it up again.
    rig.act(Act::Play { side: 0, on: true });
    rig.play(0.5);
    rig.act(Act::Play { side: 0, on: false });
    rig.play(0.3);
    rig.act(Act::Play { side: 0, on: true });
    rig.play(0.2);
    let from = rig.at(0);
    rig.play(0.5);
    assert!((rig.at(0) - from - 0.5).abs() < 0.01 && rig.controls.side(0).playing);
}

#[test]
fn a_song_that_ends_can_go_back_to_its_cue() {
    for (goes_back, want) in [(false, 40.0), (true, 0.5)] {
        let mut rig = Rig::new();
        rig.act(Act::Rules(Rules { goes_back, ..Rules::default() }));
        rig.act(Act::Load { side: 0, number: 1, song: tone(400.0) });
        rig.act(Act::Seek { side: 0, at: 39.8 });
        rig.act(Act::Play { side: 0, on: true });
        rig.play(0.5);
        assert!((rig.at(0) - want).abs() < 0.01 && !rig.controls.side(0).playing, "it's at {}", rig.at(0));
    }
}

#[test]
fn the_buttons_do_what_the_user_chose() {
    let mut rig = Rig::new();
    rig.act(Act::Rules(Rules { cue_holds: false, hot_plays: true, loop_snap: false, ends_snap: false, fresh_speed: false, ..Rules::default() }));
    rig.act(Act::Load { side: 0, number: 1, song: ticks(120.0, 900.0) });
    rig.act(Act::Cue { side: 0, down: true });
    rig.play(0.2);
    assert!((rig.at(0) - 0.5).abs() < 0.001, "the cue button only marks the place");
    rig.act(Act::Hot { side: 0, to: Some(4.0) });
    rig.play(0.1);
    rig.act(Act::Hot { side: 0, to: None });
    rig.play(0.2);
    assert!((rig.at(0) - 4.3).abs() < 0.01 && rig.controls.side(0).playing, "it carries on once it's let go");
    rig.act(Act::Loop { side: 0, beats: Some(1.0) });
    rig.play(0.01);
    let from = rig.controls.side(0).from.unwrap() / RATE;
    assert!((from - 4.3).abs() < 0.02, "it starts where it was pressed, not at {from}");
    rig.act(Act::Loop { side: 0, beats: None });
    rig.act(Act::Speed { side: 0, speed: 1.05 });
    rig.play(0.05);
    rig.act(Act::Load { side: 0, number: 2, song: ticks(120.0, 900.0) });
    rig.play(0.05);
    assert_eq!(rig.controls.side(0).speed, 1.05, "the tempo stays for the next song");
}

#[test]
fn sync_can_line_up_the_bars_or_only_the_tempo() {
    let beats = |rig: &Rig, side: usize, bpm: f64| (rig.at(side) - 0.5) * bpm / 60.0;
    for (rules, bars) in [(Rules { bars: true, ..Rules::default() }, true), (Rules { tempo_only: true, ..Rules::default() }, false)] {
        let mut rig = Rig::new();
        rig.act(Act::Rules(rules));
        for (side, bpm) in [(0, 120.0), (1, 126.0)] {
            rig.act(Act::Load { side, number: side as u32 + 1, song: ticks(bpm, 900.0) });
        }
        rig.act(Act::Play { side: 0, on: true });
        rig.play(1.15); // more than two beats in, so it isn't near the start of a bar
        rig.act(Act::Play { side: 1, on: true });
        rig.act(Act::Sync(Some(1)));
        rig.play(3.0);
        let apart = (beats(&rig, 1, 126.0) - beats(&rig, 0, 120.0)).rem_euclid(4.0);
        let apart = apart.min(4.0 - apart);
        assert!((rig.controls.side(1).speed - 120.0 / 126.0).abs() < 0.001);
        assert_eq!(apart < 0.05, bars, "they're {apart} beats apart");
    }
}

#[test]
fn a_tone_knob_can_turn_up_more() {
    let heard = |boost: f32| {
        let mut rig = Rig::new();
        rig.act(Act::Rules(Rules { boost, ..Rules::default() }));
        rig.act(Act::Load { side: 0, number: 1, song: tone(1000.0) });
        rig.act(Act::Play { side: 0, on: true });
        rig.mix(|m| m.strips[0].eq = [1.0; 3]);
        rig.play(0.5);
        rig.play(0.5)
    };
    let more = decibels(&heard(3.0), &heard(0.0));
    assert!((more - 3.0).abs() < 0.2, "it went up by {more} dB");
}
