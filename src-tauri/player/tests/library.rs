//! Checks that songs are found, remembered, and only worked out again when they change.

mod common;

use std::fs;

use common::Scratch;
use groovebox_engine::{analyse::Beats, song::Findings};
use groovebox_player::library::{Added, Library, Swap};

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
    assert_eq!((added.songs.len(), &added), (4, &Added { new: 4, already: 0, unsupported: 1, songs: added.songs.clone() }));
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
    // One is always kept, whatever is asked.
    let gone = library.remove_copies(&[Swap { keep: one, remove: vec![one, renamed] }, Swap { keep: renamed, remove: vec![one] }]).unwrap();
    assert_eq!(gone, [renamed]);
    let lists = library.lists().unwrap();
    assert_eq!(lists[0].songs, [one, other], "it's in the same place in the list");
    assert_eq!(lists[1].songs, [other, one]);
    assert_eq!(library.songs().unwrap().len(), 3);
    assert!(music.join("one renamed.mp3").exists(), "the file is left alone");
    library.rescan().unwrap();
    assert!(library.copies(&[]).unwrap().is_empty(), "it doesn't come back by itself");
}
