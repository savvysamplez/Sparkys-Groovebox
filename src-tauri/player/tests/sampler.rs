//! Grabs what's playing, changes it, saves it, and plays it on the pads.

mod common;

use std::{fs, thread::sleep, time::Duration};

use common::{write_song, Rig, Scratch};
use groovebox_engine::{
    pads::Repeat,
    snippet::{self, Edit},
    Frame,
};
use groovebox_player::{
    dj::Ask,
    library::Library,
    sampler::{Pad, Pads, Rules, PADS},
};

const PLAIN: Edit = Edit { from: 0.0, to: 1.0, reverse: false, speed: 1.0, fade: 0.0 };

fn loudest(sound: &[Frame]) -> f32 {
    sound.iter().map(|f| f[0].abs()).fold(0.0, f32::max)
}

#[test]
fn a_song_is_only_ever_copied() {
    let scratch = Scratch::new("copied");
    let song = scratch.0.join("Music/Pad.wav");
    write_song(&song, 120.0, 12, 55.0);
    let before = fs::read(&song).unwrap();
    let rig = Rig::new(&scratch.0.join("library.db"));
    let taken = rig.sampler.open_song(&song).unwrap();
    assert!((taken.seconds - 6.0).abs() < 0.1);
    let edit = Edit { from: 1.0, to: 3.0, ..PLAIN };
    // Even if it's asked to take the song's place.
    assert!(rig.sampler.save(taken.id, &edit, &[], 1.0, false, "Sounds", "Pad", Some(&song)).is_err());
    let saved = rig.sampler.save(taken.id, &edit, &[], 1.0, false, "Sounds", "Pad", None).unwrap();
    assert!(saved.starts_with(scratch.0.join("My Samples")) && saved.exists());
    assert_eq!(fs::read(&song).unwrap(), before);
}

#[test]
fn grab_change_save_and_play() {
    let scratch = Scratch::new("sampler");
    write_song(&scratch.0.join("Music/1 First.wav"), 120.0, 120, 55.0);
    let database = scratch.0.join("library.db");
    let mut rig = Rig::new(&database);
    assert!(rig.sampler.grab(30).unwrap_err().to_string().contains("Nothing has played yet"));
    rig.library.add(&[scratch.0.join("Music")]).unwrap();
    rig.find_all_beats();
    let ids = rig.order();
    rig.desk.ask(Ask::Play(ids[0]));
    rig.wait_playing(ids[0]);
    rig.listen(20.0);

    // Grab it, and find the beats in only ten seconds of it.
    let taken = rig.sampler.grab(10).unwrap();
    assert!((taken.seconds - 10.0).abs() < 0.001);
    let rhythm = rig.sampler.rhythm(taken.id).unwrap().expect("a steady beat");
    assert!((rhythm.bpm - 120.0).abs() < 0.5, "{}", rhythm.bpm);
    assert!(rhythm.times.windows(2).all(|w| (w[1] - w[0] - 0.5).abs() < 0.02));
    assert_eq!(rhythm.times.len(), rhythm.bars.len());

    // Keep four beats of it. A file of the user's that looks like an unfinished one is safe.
    fs::create_dir_all(scratch.0.join("My Samples/Drums")).unwrap();
    let mine = scratch.0.join("My Samples/Drums/Four beats.saving1");
    fs::write(&mine, "mine").unwrap();
    let edit = Edit { from: rhythm.times[2], to: rhythm.times[6], ..PLAIN };
    let path = rig.sampler.save(taken.id, &edit, &rhythm.times, 1.0, false, "Drums", "Four beats", None).unwrap();
    assert!(path.ends_with("My Samples/Drums/Four beats.wav"));
    assert_eq!(fs::read_to_string(&mine).unwrap(), "mine");
    assert_eq!(fs::read_dir(mine.parent().unwrap()).unwrap().count(), 2, "nothing is left behind");
    fs::remove_file(&mine).unwrap();
    assert!(rig.sampler.save(taken.id, &edit, &rhythm.times, 1.0, false, "Drums", "four BEATS", None).is_err(), "there's one already");
    let samples = rig.sampler.samples();
    assert_eq!((samples.made.len(), samples.made[0].name.as_str(), samples.made[0].category.as_str()), (1, "Four beats", "Drums"));
    assert_eq!(samples.pads.pads[0], Some(Pad { path: path.clone(), ..Pad::default() }), "it goes on the first empty pad");
    assert!(samples.pictures[0].as_ref().unwrap().iter().any(|b| *b != 128) && samples.pictures[1].is_none());

    // It waits for the beat, and then plays.
    rig.sampler.press(1);
    sleep(Duration::from_millis(100));
    let mut states = Vec::new();
    for _ in 0..200 {
        rig.listen(0.02);
        states.push(rig.sampler.places()[1]);
    }
    let began = states.iter().position(|s| *s > 0.0).expect("it played");
    assert!(began <= 26, "within one beat, not {began}");
    assert!(states[..began].iter().all(|s| *s == -2.0 || *s == -1.0));
    assert_eq!(*states.last().unwrap(), -1.0, "and stopped by itself");

    // A repeating pad goes on until it's pressed again.
    rig.desk.ask(Ask::Pause);
    sleep(Duration::from_millis(100));
    rig.listen(0.5);
    let mut pads = rig.sampler.samples().pads;
    pads.pads[0].as_mut().unwrap().repeat = Repeat::Round;
    pads.on_beat = false;
    rig.sampler.set_pads(pads.clone());
    rig.sampler.press(1);
    assert!(loudest(&rig.listen(5.0)[4 * 44_100..]) > 0.1);
    rig.sampler.press(1);
    rig.listen(0.5);
    assert_eq!((rig.sampler.places()[1], loudest(&rig.listen(0.5))), (-1.0, 0.0));

    // Open it again, turn it round, and save it with a new name. The pad follows.
    let again = rig.sampler.open(&path).unwrap();
    assert!((again.seconds - 2.0).abs() < 0.05);
    assert!(rig.sampler.rhythm(again.id).unwrap().unwrap().times.len() >= 4, "its beats were saved in it");
    assert!(rig.sampler.outline(taken.id, 0.0, 1.0, 10).is_err(), "only one is held at a time");
    let edit = Edit { to: 2.0, reverse: true, speed: 0.8, fade: 0.1, ..PLAIN };
    rig.sampler.listen(again.id, &edit, 1.0, false, 0.0).unwrap();
    assert!(loudest(&rig.listen(1.0)) > 0.1);
    rig.sampler.stop_listening();
    rig.listen(0.1);
    assert_eq!(loudest(&rig.listen(0.5)), 0.0);
    let moved = rig.sampler.save(again.id, &edit, &[], 1.0, true, "Odd", "Backwards", Some(&path)).unwrap();
    assert!(!path.exists() && !path.parent().unwrap().exists() && moved.exists());
    let pads = rig.sampler.samples().pads;
    assert_eq!(pads.pads[0], Some(Pad { path: moved.clone(), repeat: Repeat::Round, ..Pad::default() }));
    assert!(pads.pads[1].is_none());

    // The pads are there after a restart, even one whose file has gone.
    let mut pads = pads;
    pads.pads[7] = Some(Pad { path: scratch.0.join("gone.wav"), ..Pad::default() });
    pads.volume = 0.5;
    rig.sampler.set_pads(pads.clone());
    let mut rig = Rig::new(&database);
    let samples = rig.sampler.samples();
    assert_eq!((&samples.pads.pads, samples.pads.volume, samples.pads.on_beat), (&pads.pads, 0.5, false));
    assert!(samples.pictures[0].is_some() && samples.pictures[7].is_none());
    rig.sampler.press(8);
    rig.sampler.press(5);
    rig.sampler.press(99);
    rig.sampler.stop(Some(99));
    assert_eq!(loudest(&rig.listen(0.3)), 0.0);
    rig.sampler.press(1);
    assert!(loudest(&rig.listen(0.5)) > 0.02);
    rig.sampler.stop(None);
    rig.listen(0.1);
    assert_eq!(loudest(&rig.listen(0.3)), 0.0);

    // Stopping everything stops a pad that was only just pressed.
    let mut pads = rig.sampler.samples().pads;
    pads.on_beat = true;
    rig.sampler.set_pads(pads);
    for _ in 0..50 {
        rig.sampler.press(1);
        rig.sampler.stop(None);
    }
    sleep(Duration::from_millis(100));
    rig.listen(0.1);
    assert_eq!(loudest(&rig.listen(0.5)), 0.0);

    // Slowing it down can't make one that's too long to open again.
    write_song(&scratch.0.join("Music/2 Long.wav"), 120.0, 180, 55.0);
    let long = rig.sampler.open(&scratch.0.join("Music/2 Long.wav")).unwrap();
    let slow = Edit { to: long.seconds, speed: 0.5, ..PLAIN };
    let refused = rig.sampler.save(long.id, &slow, &[], 1.0, false, "Odd", "Long", None).unwrap_err().to_string();
    assert!(refused.contains("longer than 2 minutes"), "{refused}");

    // Files outside the folder can't be deleted, or replaced.
    let song = scratch.0.join("Music/1 First.wav");
    assert!(rig.sampler.delete(&song).is_err());
    let taken = rig.sampler.open(&moved).unwrap();
    assert!(rig.sampler.save(taken.id, &PLAIN, &[], 1.0, false, "Odd", "Mine", Some(&song)).is_err());
    fs::write(scratch.0.join("page.wav"), "<html>").unwrap();
    assert!(rig.sampler.open(&scratch.0.join("page.wav")).is_err());
    assert!(song.exists());
}

#[test]
fn eight_pads_from_before_are_still_there() {
    let scratch = Scratch::new("old-pads");
    let database = scratch.0.join("library.db");
    let old = serde_json::json!({
        "pads": [{ "path": "one.wav", "looped": true }, null, { "path": "three.wav", "looped": false }, null, null, null, null, { "path": "eight.wav", "looped": false }],
        "volume": 0.7,
        "onBeat": false,
    });
    Library::open(&database).unwrap().save_setting("pads", &old).unwrap();
    let pads = Rig::new(&database).sampler.samples().pads;
    assert_eq!((pads.volume, pads.on_beat, pads.alone, pads.match_tempo), (0.7, false, false, false));
    assert_eq!(pads.pads.len(), 16);
    let pad = |path: &str, repeat| Some(Pad { path: path.into(), repeat, ..Pad::default() });
    assert_eq!((&pads.pads[0], &pads.pads[2], &pads.pads[7]), (&pad("one.wav", Repeat::Round), &pad("three.wav", Repeat::Off), &pad("eight.wav", Repeat::Off)));
    assert_eq!(pads.pads.iter().flatten().count(), 3);
    // What's saved now comes back the same.
    let new = Pad { part: Some((0.5, 1.25)), piece: Some(3), pitch: -7.0, repeat: Repeat::BackAndForth, hold: true, keep: true, ..Pad::default() };
    assert_eq!(serde_json::from_str::<Pad>(&serde_json::to_string(&new).unwrap()).unwrap(), new);
}

#[test]
fn pieces_on_pads_play_their_own_part_at_the_songs_tempo() {
    let scratch = Scratch::new("pieces");
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    // Four steady seconds, each louder than the one before, with beats at 100 a minute.
    let steps: Vec<[i16; 2]> = (0..4 * 44_100).map(|i| [((i as f64 * 0.05).sin() * 4_000.0 * (1 + i / 44_100) as f64) as i16; 2]).collect();
    let file = scratch.0.join("My Samples/Odd/Steps.wav");
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(&file, snippet::to_wav(&steps, &[0.0, 0.6, 1.2, 1.8, 2.4, 3.0, 3.6])).unwrap();
    let taken = rig.sampler.open(&file).unwrap();
    let cuts = rig.sampler.hits(taken.id, 0.0, 4.0, PADS - 1).unwrap();
    assert!(cuts.windows(2).all(|w| w[0] < w[1]) && cuts.iter().all(|c| (0.0..4.0).contains(c)), "{cuts:?}");

    let piece = |i: usize| Pad { path: file.clone(), part: Some((i as f64, i as f64 + 1.0)), piece: Some(i as u32 + 1), ..Pad::default() };
    let mut pads = Pads { on_beat: false, ..Pads::default() };
    for i in 0..4 {
        pads.pads[i] = Some(piece(i));
    }
    rig.sampler.set_pads(pads.clone());
    let level = |sound: &[Frame]| loudest(&sound[4_410..30_000]);
    for i in 0..4 {
        rig.sampler.press(i + 1);
        let heard = rig.listen(1.2);
        let want = 4_000.0 * (i + 1) as f32 / 32_768.0;
        assert!((level(&heard) / want - 1.0).abs() < 0.05, "piece {i} was {}, not {want}", level(&heard));
        assert_eq!((loudest(&heard[46_000..]), rig.sampler.places()[i + 1]), (0.0, -1.0), "it stops at the end of its part");
    }

    // An octave down lasts twice as long, and at half the volume it's quieter.
    pads.pads[0] = Some(Pad { pitch: -12.0, volume: 0.5, ..piece(3) });
    rig.sampler.set_pads(pads.clone());
    rig.sampler.press(1);
    let heard = rig.listen(2.2);
    assert!((loudest(&heard[70_000..85_000]) / (16_000.0 / 65_536.0) - 1.0).abs() < 0.05);
    assert_eq!(loudest(&heard[90_000..]), 0.0);

    // One that stops when it's let go, and one that doesn't.
    pads.pads[0] = Some(Pad { hold: true, repeat: Repeat::Round, ..piece(3) });
    rig.sampler.set_pads(pads.clone());
    let press = rig.sampler.press(1).unwrap();
    assert!(loudest(&rig.listen(2.5)[100_000..]) > 0.1);
    let again = rig.sampler.press(1).unwrap();
    rig.sampler.release(1, press);
    assert!(loudest(&rig.listen(0.5)[10_000..]) > 0.1, "it was pressed again since");
    rig.sampler.release(1, again);
    rig.listen(0.05);
    assert_eq!(loudest(&rig.listen(0.3)), 0.0);
    assert_eq!(rig.sampler.press(2), None);
    assert!(loudest(&rig.listen(0.5)[10_000..]) > 0.1);
    rig.sampler.stop(None);

    // Each one cuts off the one before.
    pads.alone = true;
    rig.sampler.set_pads(pads.clone());
    rig.sampler.press(4);
    rig.listen(0.2);
    rig.sampler.press(2);
    rig.listen(0.1);
    let places = rig.sampler.places();
    assert!(places[4] == -1.0 && places[2] > 0.0, "{places:?}");
    rig.sampler.stop(None);
    rig.listen(0.1);

    // Cutting the first second and a half off the file moves the pieces, and drops what's gone.
    let edit = Edit { from: 1.5, to: 4.0, ..PLAIN };
    let path = rig.sampler.save(taken.id, &edit, &[], 1.0, false, "Odd", "Steps", Some(&file)).unwrap();
    let now = rig.sampler.samples().pads.pads;
    assert!(now[0].as_ref().unwrap().part == Some((1.5, 2.5)) && now[1].as_ref().unwrap().part == Some((0.0, 0.5)), "{now:?}");
    assert_eq!(path, file);
    // Saved again from the same place, they move by the difference.
    rig.sampler.save(taken.id, &Edit { from: 2.0, ..edit }, &[], 1.0, false, "Odd", "Steps", Some(&file)).unwrap();
    let now = rig.sampler.samples().pads.pads;
    assert!(now[1].is_none() && now[2].as_ref().unwrap().part == Some((0.0, 1.0)), "{now:?}");

    // Turned round, the pieces are in the other order.
    let reversed = Edit { from: 2.0, reverse: true, ..edit };
    pads.pads = Default::default();
    (pads.pads[0], pads.pads[1]) = (Some(Pad { part: Some((0.0, 0.5)), piece: Some(1), ..piece(0) }), Some(Pad { part: Some((0.5, 2.0)), piece: Some(2), ..piece(0) }));
    rig.sampler.set_pads(pads.clone());
    rig.sampler.save(taken.id, &reversed, &[], 1.0, false, "Odd", "Steps", Some(&file)).unwrap();
    let now = rig.sampler.samples().pads.pads.map(|p| p.and_then(|p| p.part));
    assert_eq!(now[..2], [Some((1.5, 2.0)), Some((0.0, 1.5))]);

    // Matched to a song at 120, two seconds at 100 take a sixth less time, and follow the song.
    let two = scratch.0.join("My Samples/Odd/Two.wav");
    fs::write(&two, snippet::to_wav(&steps[..2 * 44_100], &[0.0, 0.6, 1.2, 1.8])).unwrap();
    write_song(&scratch.0.join("Music/1 Song.wav"), 120.0, 80, 55.0);
    rig.library.add(&[scratch.0.join("Music")]).unwrap();
    rig.find_all_beats();
    let ids = rig.order();
    rig.desk.ask(Ask::Play(ids[0]));
    rig.wait_playing(ids[0]);
    let pads = Pads { on_beat: false, match_tempo: true, ..Pads::default() };
    let long = |rig: &mut Rig, pad: Pad| {
        let mut pads = pads.clone();
        pads.pads[0] = Some(pad);
        rig.sampler.set_pads(pads);
        rig.sampler.press(1);
        (0..400).take_while(|_| {
            rig.listen(0.01);
            rig.sampler.places()[1] >= 0.0
        }).count() as f64 / 100.0
    };
    sleep(Duration::from_millis(100));
    assert!((rig.desk.tempo.get().unwrap() - 120.0).abs() < 0.5);
    let whole = Pad { path: two, ..Pad::default() };
    let matched = 2.0 * 100.0 / 120.0;
    // It's looked at every twelve thousandths of a second or so.
    let took = long(&mut rig, whole.clone());
    assert!((took / matched - 1.0).abs() < 0.2, "{took}");
    let deeper = long(&mut rig, Pad { pitch: -5.0, ..whole });
    assert!((deeper / took - 1.0).abs() < 0.05, "its note changes, and not how long it takes: {deeper} and {took}");
}

#[test]
fn new_samples_and_pads_go_by_the_users_choices() {
    let scratch = Scratch::new("choices");
    let rig = Rig::new(&scratch.0.join("library.db"));
    let song = scratch.0.join("Music/Loud.wav");
    fs::create_dir_all(song.parent().unwrap()).unwrap();
    fs::write(&song, snippet::to_wav(&vec![[12_000; 2]; 4 * 44_100], &[])).unwrap();
    let taken = rig.sampler.open_song(&song).unwrap();
    let edit = Edit { from: 1.0, to: 2.0, ..PLAIN };
    let save = |name: &str, looped: bool| rig.sampler.save(taken.id, &edit, &[], 1.0, looped, "Sounds", name, None).unwrap();
    let first = |path: &std::path::Path| snippet::read(path).unwrap().0;

    // Before anything is chosen, the ends fade a little and the pad is plain.
    let usual = first(&save("Usual", false));
    assert!(usual[0][0] == 0 && usual[60][0] < 12_000 && usual[200][0] == 12_000);
    assert_eq!(rig.sampler.samples().pads.pads[0].as_ref().unwrap(), &Pad { path: rig.sampler.samples().made[0].path.clone(), ..Pad::default() });

    let rules: Rules = serde_json::from_str(r#"{"ease":0,"hold":true,"repeat":"backAndForth","fadeIn":0.01,"fadeOut":0.05,"volume":0.8}"#).unwrap();
    assert_eq!(rules.apart, Rules::default().apart);
    rig.sampler.set_rules(rules);
    let sharp = save("Sharp", false);
    assert!(first(&sharp).iter().all(|f| f[0] == 12_000));
    let pad = rig.sampler.samples().pads.pads[1].clone().unwrap();
    assert_eq!(pad, Pad { path: sharp.clone(), hold: true, repeat: Repeat::BackAndForth, fade_in: 0.01, fade_out: 0.05, volume: 0.8, ..Pad::default() });
    // One that's made to go round does, whatever new pads do. Saving again leaves the pad as it is.
    save("Round", true);
    assert_eq!(rig.sampler.samples().pads.pads[2].as_ref().unwrap().repeat, Repeat::Round);
    rig.sampler.save(taken.id, &edit, &[], 1.0, false, "Sounds", "Sharp", Some(&sharp)).unwrap();
    assert_eq!(rig.sampler.samples().pads.pads[1].as_ref(), Some(&pad));
}
