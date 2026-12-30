//! Checks that songs are found, remembered, and only worked out again when they change.

mod common;

use std::fs;

use common::Scratch;
use groovebox_engine::{analyse::Beats, decode::About, song::Findings};
use groovebox_player::library::{Added, Library, Swap, Wanted};

fn findings() -> Findings {
    let times = (0..200).map(|i| 0.3 + i as f64 * 0.5).collect();
    let is_bar = (0..200).map(|i| i % 4 == 1).collect();
    Findings {
        gain: 0.7,
        starts: 0.5,
        ends: 99.5,
        seconds: 100.0,
        beats: Some(Beats { times, per_bar: 4, is_bar, bpm: 120.0 }),
        outline: vec![7; 1000],
    }
}

#[test]
fn only_new_and_changed_songs_are_done_again() {
    let scratch = Scratch::new("library");
    let music = scratch.0.join("Music");
    fs::create_dir_all(music.join("One/Two")).unwrap();
    for name in ["a.mp3", "One/b.FLAC", "One/Two/c.ogg", "One/Two/d.m4a", "One/old.mpc", "One/cover.jpg", "._a.mp3"] {
        fs::write(music.join(name), name).unwrap();
    }
    let database = scratch.0.join("library.db");
    let library = Library::open(&database).unwrap();
    let added = library.add(&[music.clone()]).unwrap();
    assert_eq!((added.songs.len(), &added), (4, &Added { new: 4, already: 0, unsupported: 1, short: 0, songs: added.songs.clone() }));
    assert_eq!(library.add(&[music.clone()]).unwrap(), Added { new: 0, already: 4, ..added });
    let ids: Vec<i64> = library.songs().unwrap().iter().map(|s| s.id).collect();

    // A queued song jumps ahead of the rest.
    assert_eq!(library.next_unchecked(&[ids[2]], true).unwrap().unwrap().0, ids[2]);
    for id in &ids {
        library.save_findings(*id, &findings()).unwrap();
    }
    assert!(library.next_unchecked(&[], true).unwrap().is_none());
    let party = library.new_list("Party").unwrap();
    library.add_to_list(party, &[ids[1], ids[0], ids[1]]).unwrap();
    library.fix_beat(ids[0], 12.0, 1).unwrap();
    drop(library);

    // Everything is still there after a restart, exactly as it was.
    let library = Library::open(&database).unwrap();
    assert!(!library.rescan().unwrap(), "nothing changed");
    assert!(library.next_unchecked(&[], true).unwrap().is_none());
    let known = library.known(ids[1]).unwrap();
    assert_eq!(known.findings, Some(findings()));
    let fixed = library.known(ids[0]).unwrap().beats().unwrap();
    assert!((fixed.times[0] - 0.312).abs() < 1e-9 && fixed.is_bar[2]);
    assert_eq!(library.lists().unwrap()[0].songs, [ids[1], ids[0]]);

    // One changed, one new, one deleted.
    fs::write(music.join("One/b.FLAC"), "a longer file than before").unwrap();
    fs::write(music.join("e.wav"), "new").unwrap();
    fs::remove_file(music.join("a.mp3")).unwrap();
    assert!(library.known(ids[1]).unwrap().findings.is_none(), "old beats aren't used for a changed file");
    assert!(library.rescan().unwrap());
    let songs = library.songs().unwrap();
    assert_eq!(songs.len(), 5);
    let todo: Vec<i64> = songs.iter().filter(|s| !s.checked).map(|s| s.id).collect();
    assert_eq!(todo, [ids[1], songs[4].id]);
    assert!(songs[0].missing);
    assert_eq!(library.progress().unwrap().total, 4);

    // It comes back with its beats if the file does.
    library.remove(&[ids[2]]).unwrap();
    assert!(library.rescan().is_ok());
    assert_eq!(library.songs().unwrap().len(), 4, "a removed song stays removed");
    assert_eq!(library.add(&[music]).unwrap().new, 1, "until it's added again");
}

#[test]
fn short_files_in_a_folder_are_left_out() {
    let scratch = Scratch::new("short");
    let music = scratch.0.join("Music");
    fs::create_dir_all(&music).unwrap();
    for name in ["hit.wav", "loop.wav", "song.wav", "unknown.wav"] {
        fs::write(music.join(name), name).unwrap();
    }
    let library = Library::open(&scratch.0.join("library.db")).unwrap();
    // Gives them all their lengths, and says what went.
    let read = || {
        let lengths = [("hit", Some(2.0)), ("loop", Some(12.0)), ("song", Some(200.0)), ("unknown", None)];
        let about = |path: &std::path::Path| About { seconds: lengths.iter().find(|(name, _)| path.file_stem().unwrap() == *name).unwrap().1, ..About::default() };
        let read: Vec<_> = library.untagged(100).unwrap().into_iter().map(|(id, path)| (id, about(&path))).collect();
        library.save_tags(&read).unwrap()
    };
    let here = || library.songs().unwrap().into_iter().map(|s| s.title).collect::<Vec<_>>();

    assert_eq!(library.add(&[music.clone()]).unwrap().new, 4);
    assert_eq!(read().len(), 1);
    assert_eq!(here(), ["loop", "song", "unknown"]);
    // Adding the folder again doesn't bring it back, and nor does opening the app again.
    let again = library.add(&[music.clone()]).unwrap();
    assert_eq!((again.new, again.already, again.short, again.songs.len()), (0, 3, 1, 3));
    library.rescan().unwrap();
    assert_eq!((read().len(), here().len()), (0, 3));
    // It's kept if it's added by itself, even after its file changes.
    assert_eq!(library.add(&[music.join("hit.wav")]).unwrap().new, 1);
    fs::write(music.join("hit.wav"), "a longer file than before").unwrap();
    library.rescan().unwrap();
    assert_eq!((read().len(), here().len()), (0, 4));

    // A new one that turns up in the folder is left out too, but never one that was here already.
    library.save_setting("view", &serde_json::json!({ "shortest": 30 })).unwrap();
    fs::create_dir_all(music.join("More")).unwrap();
    fs::write(music.join("More/loop.wav"), "new").unwrap();
    library.rescan().unwrap();
    assert_eq!((read().len(), here().len()), (1, 4));
    // With it turned off, they all come in.
    library.save_setting("view", &serde_json::json!({ "shortest": 0 })).unwrap();
    assert_eq!(library.add(&[music]).unwrap().new, 1);
    assert_eq!((read().len(), here().len()), (0, 5));
}

#[test]
fn a_song_that_keeps_crashing_is_given_up_on() {
    let scratch = Scratch::new("crash");
    fs::write(scratch.0.join("bad.mp3"), "x").unwrap();
    let library = Library::open(&scratch.0.join("library.db")).unwrap();
    library.add(&[scratch.0.join("bad.mp3")]).unwrap();
    let id = library.songs().unwrap()[0].id;
    let tries = (0..20).take_while(|_| library.starting(id).unwrap()).count();
    assert_eq!(tries, 4);
    assert!(library.next_unchecked(&[], true).unwrap().is_none());
    assert!(library.song(id).unwrap().unwrap().problem.is_some());
}

#[test]
fn two_thousand_songs_are_quick() {
    let scratch = Scratch::new("many");
    let music = scratch.0.join("Music");
    for i in 0..2000 {
        let folder = music.join(format!("Artist {}", i / 40));
        if i % 40 == 0 {
            fs::create_dir_all(&folder).unwrap();
        }
        fs::write(folder.join(format!("{i:04}.mp3")), "x").unwrap();
    }
    let library = Library::open(&scratch.0.join("library.db")).unwrap();
    let clock = std::time::Instant::now();
    assert_eq!(library.add(&[music]).unwrap().new, 2000);
    let added = clock.elapsed();
    assert_eq!(library.songs().unwrap().len(), 2000);
    let listed = clock.elapsed() - added;
    let clock = std::time::Instant::now();
    library.rescan().unwrap();
    println!("added in {added:?}, listed in {listed:?}, checked in {:?}", clock.elapsed());
    assert!(added.as_secs_f64() < 5.0 && listed.as_secs_f64() < 0.5);
}

#[test]
fn copies_go_and_the_best_one_takes_their_place() {
    let scratch = Scratch::new("copies");
    let music = scratch.0.join("Music");
    fs::create_dir_all(music.join("Again")).unwrap();
    let long = "the same sound ".repeat(20_000);
    fs::write(music.join("Again/one.mp3"), &long).unwrap();
    fs::write(music.join("one renamed.mp3"), &long).unwrap();
    fs::write(music.join("other.mp3"), long.replace("sound", "SOUND")).unwrap(); // as big, but not the same
    fs::write(music.join("tail.mp3"), format!("{}!", &long[..long.len() - 1])).unwrap(); // only its end differs
    let library = Library::open(&scratch.0.join("library.db")).unwrap();
    library.add(&[music.clone()]).unwrap();
    let ids: Vec<i64> = library.songs().unwrap().iter().map(|s| s.id).collect();
    let [one, renamed, other, _] = ids[..] else { panic!("{ids:?}") };

    let found = library.copies(&[]).unwrap();
    assert_eq!(found.iter().map(|g| g.iter().map(|c| c.id).collect::<Vec<_>>()).collect::<Vec<_>>(), [[one, renamed]]);
    assert_eq!(library.copies(&[renamed]).unwrap(), found);
    assert!(library.copies(&[other]).unwrap().is_empty());

    let first = library.new_list("Has the copy").unwrap();
    library.add_to_list(first, &[renamed, other]).unwrap();
    let both = library.new_list("Has both").unwrap();
    library.add_to_list(both, &[other, one, renamed]).unwrap();
    library.set_cue(renamed, 2, Some(12.5)).unwrap();
    library.set_mix_points(renamed, Some(3.5), None).unwrap();
    // One is always kept, whatever is asked.
    let gone = library.remove_copies(&[Swap { keep: one, remove: vec![one, renamed] }, Swap { keep: renamed, remove: vec![one] }]).unwrap();
    assert_eq!(gone, [renamed]);
    assert_eq!(library.cues(one).unwrap()[2], Some(12.5), "its hot cues come too");
    assert_eq!(library.song(one).unwrap().unwrap().mix_in, Some(3.5), "and where it's mixed");
    let lists = library.lists().unwrap();
    assert_eq!(lists[0].songs, [one, other], "it's in the same place in the list");
    assert_eq!(lists[1].songs, [other, one]);
    assert_eq!(library.songs().unwrap().len(), 3);
    assert!(music.join("one renamed.mp3").exists(), "the file is left alone");
    library.rescan().unwrap();
    assert!(library.copies(&[]).unwrap().is_empty(), "it doesn't come back by itself");
}

#[test]
fn marks_keys_and_singing_are_kept_with_a_song() {
    let scratch = Scratch::new("heard");
    let music = scratch.0.join("Music");
    fs::create_dir_all(&music).unwrap();
    for name in ["a.mp3", "b.mp3", "c.mp3"] {
        fs::write(music.join(name), name).unwrap();
    }
    let database = scratch.0.join("library.db");
    let library = Library::open(&database).unwrap();
    library.add(&[music.clone()]).unwrap();
    let ids: Vec<i64> = library.songs().unwrap().iter().map(|s| s.id).collect();
    let both = Wanted { key: true, voices: true };
    library.save_findings(ids[0], &findings()).unwrap();
    library.save_findings(ids[1], &findings()).unwrap();
    library.save_problem(ids[2], "It's broken").unwrap();

    let next = |wanted| library.next_unheard(&ids, wanted).unwrap().map(|(id, _, missing)| (id, missing));
    assert_eq!(next(Wanted::default()), None);
    assert_eq!(next(both), Some((ids[0], both)));
    library.save_heard(ids[0], Some(Some(17)), None).unwrap();
    assert_eq!(next(both), Some((ids[0], Wanted { key: false, voices: true })), "only what's missing");
    library.save_heard(ids[0], None, Some(&[0, 200])).unwrap();
    library.save_heard(ids[1], Some(None), Some(&[])).unwrap();
    assert_eq!(next(both), None, "one with no clear key isn't tried again, and one that can't play isn't tried at all");
    assert_eq!(library.keys_done().unwrap(), 3);

    library.set_mix_points(ids[0], Some(8.5), Some(180.0)).unwrap();
    library.set_mix_points(ids[1], Some(1.0), None).unwrap();
    library.set_mix_points(ids[1], None, None).unwrap();
    drop(library);
    let library = Library::open(&database).unwrap();
    let songs = library.songs().unwrap();
    assert_eq!((songs[0].key, songs[0].mix_in, songs[0].mix_out), (Some(17), Some(8.5), Some(180.0)));
    assert_eq!((songs[1].key, songs[1].mix_in, songs[1].mix_out), (None, None, None));
    assert_eq!(library.voices(ids[0]).unwrap(), Some(vec![0, 200]));

    // Another recording in the same file is listened to again.
    fs::write(music.join("a.mp3"), "something else altogether").unwrap();
    library.rescan().unwrap();
    library.add(&[music]).unwrap();
    assert_eq!((library.voices(ids[0]).unwrap(), library.song(ids[0]).unwrap().unwrap().key), (None, None));
}

#[test]
fn choices_say_which_folders_and_names_are_used() {
    let scratch = Scratch::new("choices");
    let music = scratch.0.join("Music");
    fs::create_dir_all(music.join("Inside")).unwrap();
    for name in ["Ona Vale - Slow Tide.mp3", "Inside/deep.mp3"] {
        fs::write(music.join(name), name).unwrap();
    }
    let library = Library::open(&scratch.0.join("library.db")).unwrap();
    let choose = |set: serde_json::Value| library.save_setting("view", &serde_json::json!({ "set": set })).unwrap();
    assert_eq!((library.choice("linger", 10), library.choice("deep", true)), (10, true), "nothing has been chosen yet");
    // The wrong kind of thing is as good as nothing.
    choose(serde_json::json!({ "linger": "long", "deep": false }));
    assert_eq!((library.choice("linger", 10), library.choice("deep", true)), (10, false));

    let before = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64;
    let added = library.add(&[music.clone()]).unwrap();
    assert_eq!(added.new, 1, "only the top folder");
    let id = added.songs[0];
    let song = |id: i64| library.some_songs(&[id]).unwrap().remove(0);
    assert!(song(id).path.ends_with("Ona Vale - Slow Tide.mp3") && song(id).added.unwrap() >= before);

    let tags = About { title: Some("Tide (Live)".into()), artist: Some("O. Vale".into()), ..Default::default() };
    library.save_tags(&[(id, tags)]).unwrap();
    assert_eq!((song(id).title.as_str(), song(id).artist.as_str()), ("Tide (Live)", "O. Vale"));
    choose(serde_json::json!({ "namesFrom": "file" }));
    library.name_again().unwrap();
    assert_eq!((song(id).title.as_str(), song(id).artist.as_str()), ("Slow Tide", "Ona Vale"));
    // What's written in the file is read for its length, and doesn't change the name.
    library.save_tags(&[(id, About { title: Some("Tide (Live)".into()), ..Default::default() })]).unwrap();
    assert_eq!(song(id).title, "Slow Tide");

    choose(serde_json::json!({}));
    assert_eq!(library.add(&[music]).unwrap().new, 1, "the one inside comes with the next look");
}
