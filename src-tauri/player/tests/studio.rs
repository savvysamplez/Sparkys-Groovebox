//! Lays samples out in the studio, plays them, and saves the result.

mod common;

use std::{fs, thread::sleep, time::Duration};

use common::{write_song, Rig, Scratch};
use groovebox_engine::{snippet, Frame, SAMPLE_RATE};
use groovebox_player::{dj::Ask, studio::{Part, Plan}};

const RATE: usize = SAMPLE_RATE as usize;

fn loudest(sound: &[Frame]) -> f32 {
    sound.iter().map(|f| f[0].abs()).fold(0.0, f32::max)
}

#[test]
fn lay_out_play_and_save() {
    let scratch = Scratch::new("studio");
    write_song(&scratch.0.join("Music/1 First.wav"), 120.0, 60, 55.0);
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    rig.library.add(&[scratch.0.join("Music")]).unwrap();
    rig.find_all_beats();

    // Four beats at 100 BPM: a click on each, and its beats in the file.
    let gap = RATE * 60 / 100;
    let clicks: Vec<[i16; 2]> = (0..gap * 4).map(|i| if i % gap < 400 { [((i % gap) as f32 * 0.6).sin().mul_add(12_000.0, 0.0) as i16; 2] } else { [0; 2] }).collect();
    let clip = scratch.0.join("clicks.wav");
    fs::write(&clip, snippet::to_wav(&clicks, &[0.0, 0.6, 1.2, 1.8])).unwrap();
    let sound = rig.studio.sound(&clip).unwrap();
    assert!((sound.bpm.unwrap() - 100.0).abs() < 0.1 && (sound.seconds - 2.4).abs() < 0.001);
    assert!(rig.studio.sound(&scratch.0.join("gone.wav")).is_err());

    // At 125 BPM, from the second bar and twice round. One whose file has gone is left out.
    let part = |path: &str, at: f64| Part { path: scratch.0.join(path), speed: 1.25, track: 0, at, long: 8.0, every: 4.0 };
    let mut plan = Plan { beat: 0.48, beats: 16.0, levels: [1.0; 8], looped: false, parts: vec![part("clicks.wav", 4.0), part("gone.wav", 0.0)] };
    let (all, beats) = rig.studio.finish(&plan).unwrap();
    assert_eq!((all.len(), beats.len()), ((16.0 * 0.48 * RATE as f64) as usize, 16));
    let beat = (0.48 * RATE as f64) as usize;
    let loud = |from: usize, to: usize| all[from..to].iter().map(|s| s[0].unsigned_abs()).max().unwrap();
    assert_eq!((loud(0, beat * 4 - 2_000), loud(beat * 12 + 100, all.len())), (0, 0));
    for n in 4..12 {
        assert!(loud((beat * n).saturating_sub(1_000), beat * n + 1_500) > 3_000, "a click on beat {n}");
        assert!(loud(beat * n + 6_000, beat * n + 14_000) < 1_000, "and not after beat {n}");
    }

    // It plays, and the music stops for it.
    let ids = rig.order();
    rig.desk.ask(Ask::Play(ids[0]));
    rig.wait_playing(ids[0]);
    plan.looped = true;
    rig.studio.set(&plan).unwrap();
    rig.studio.play(4.0 * 0.48);
    sleep(Duration::from_millis(100));
    let heard = rig.listen(1.0);
    assert!(!rig.now().playing && loudest(&heard[RATE / 2..]) > 0.1);
    assert!((rig.studio.place() - 2.92).abs() < 0.1, "{}", rig.studio.place());
    assert!(!rig.desk.controls.grabber.take(1).is_empty(), "it can be grabbed");
    // Turned right down while it plays.
    plan.levels[0] = 0.0;
    rig.studio.set(&plan).unwrap();
    rig.listen(0.2);
    assert_eq!(loudest(&rig.listen(1.0)), 0.0);
    assert!(rig.studio.place() > 0.0);
    rig.studio.stop();
    rig.listen(0.2);
    assert_eq!(rig.studio.place(), -1.0);
    assert!(rig.studio.finish(&plan).unwrap_err().to_string().contains("nothing to hear"));
    plan.levels[0] = 1.0;

    // Saved as a song and as a sample, and saved over.
    let song = rig.studio.save_song(&plan, "Beats", "Clicks", None).unwrap();
    assert!(song.ends_with("My Grooves/Beats/Clicks.wav") && rig.library.add(&[song.clone()]).unwrap().new == 1);
    assert!(rig.studio.save_song(&plan, "Beats", "Clicks", None).is_err());
    assert_eq!(rig.studio.save_song(&plan, "Beats", "Clicks", Some(&song)).unwrap(), song);
    let (sound, beats) = rig.studio.finish(&plan).unwrap();
    let sample = rig.sampler.keep(&sound, &beats, true, "Loops", "Clicks", None).unwrap();
    assert_eq!(rig.sampler.samples().pads.pads[0].as_ref().unwrap().path, sample);
    assert!((rig.studio.sound(&sample).unwrap().bpm.unwrap() - 125.0).abs() < 0.1);
    rig.sampler.hear(&sample).unwrap();
    assert!(loudest(&rig.listen(3.0)) > 0.1);

    // The track itself.
    let path = rig.studio.save("Beats", "Clicks", "{\"bpm\":125}", None).unwrap();
    assert_eq!(rig.studio.open(&path).unwrap(), "{\"bpm\":125}");
    let made = rig.studio.made();
    assert_eq!((made.len(), made[0].name.as_str(), made[0].category.as_str()), (1, "Clicks", "Beats"), "and not the song");
    let moved = rig.studio.save("Ideas", "Clacks", "{}", Some(&path)).unwrap();
    assert!(moved.exists() && !path.exists() && song.exists());
    assert!(rig.studio.open(&song).is_err() && rig.studio.delete(&song).is_err());
    assert!(rig.studio.save("Ideas", "Song", "{}", Some(&song)).is_err());

    // It lets go of everything when it isn't wanted.
    rig.studio.set(&plan).unwrap();
    rig.studio.play(0.0);
    rig.listen(0.2);
    rig.studio.rest();
    for _ in 0..80 {
        rig.listen(0.05);
        sleep(Duration::from_millis(10));
    }
    assert_eq!((rig.studio.place(), rig.studio.held()), (-1.0, 0));

    plan.beats = 5_000.0;
    assert!(rig.studio.set(&plan).unwrap_err().to_string().contains("up to 5 minutes"));
}
