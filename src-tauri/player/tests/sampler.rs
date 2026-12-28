//! Grabs what's playing, changes it, saves it, and plays it on the pads.

mod common;

use std::{fs, thread::sleep, time::Duration};

use common::{write_song, Rig, Scratch};
use groovebox_engine::{snippet::Edit, Frame};
use groovebox_player::{dj::Ask, sampler::Pad};

const PLAIN: Edit = Edit { from: 0.0, to: 1.0, reverse: false, speed: 1.0, fade: 0.0 };

fn loudest(sound: &[Frame]) -> f32 {
    sound.iter().map(|f| f[0].abs()).fold(0.0, f32::max)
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
    assert_eq!(samples.pads.pads[0], Some(Pad { path: path.clone(), looped: false }), "it goes on the first empty pad");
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
    pads.pads[0].as_mut().unwrap().looped = true;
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
    assert_eq!(pads.pads[0], Some(Pad { path: moved.clone(), looped: true }));
    assert!(pads.pads[1].is_none());

    // The pads are there after a restart, even one whose file has gone.
    let mut pads = pads;
    pads.pads[7] = Some(Pad { path: scratch.0.join("gone.wav"), looped: false });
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
