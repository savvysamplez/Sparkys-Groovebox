//! Runs the whole player on made-up songs, listening to what comes out.

mod common;

use std::{thread::sleep, time::Duration};

use common::{write_song, Rig, Scratch};
use groovebox_engine::mix::{Kind, Style, Summary};
use groovebox_player::{
    choose::{After, Switches},
    dj::Ask,
};

#[test]
fn plays_a_folder_from_start_to_finish() {
    let scratch = Scratch::new("autoplay");
    let music = scratch.0.join("Music");
    write_song(&music.join("1 First.wav"), 120.0, 90, 55.0);
    write_song(&music.join("Inside/2 Second.wav"), 124.0, 90, 61.7);
    write_song(&music.join("Inside/Deeper/3 Third.wav"), 160.0, 100, 65.4);
    let database = scratch.0.join("library.db");
    let mut rig = Rig::new(&database);
    assert_eq!(rig.library.add(&[music]).unwrap().new, 3);
    rig.find_all_beats();
    let ids = rig.order();
    assert_eq!(ids.len(), 3);

    rig.desk.ask(Ask::Play(ids[0]));
    rig.wait_playing(ids[0]);
    let now = rig.play_until("the first mix", |n| n.mix.is_some());
    assert_eq!(now.next.unwrap().id, ids[1]);
    assert_eq!(now.mix.unwrap().kind, Kind::BeatMatch);

    rig.wait_playing(ids[1]);
    let now = rig.play_until("the second mix", |n| n.mix.is_some());
    assert_eq!(now.next.unwrap().id, ids[2]);
    assert_eq!(now.mix.unwrap().kind, Kind::EchoOut, "124 to 160 is too far to match");

    rig.wait_playing(ids[2]);
    let now = rig.play_until("the end", |n| !n.playing);
    assert_eq!(now.played, ids);
    let gap = rig.longest_gap();
    println!("longest gap {gap} s in {:.0} s of sound", rig.heard.len() as f64 / 44100.0);
    assert!(gap < 0.35, "{gap} seconds of silence");
    assert!(rig.notices.lock().unwrap().is_empty(), "{:?}", rig.notices);
}

#[test]
fn queue_mix_now_skip_and_restart() {
    let scratch = Scratch::new("queue");
    let music = scratch.0.join("Music");
    for (i, bpm) in [120.0, 122.0, 125.0, 118.0, 121.0].into_iter().enumerate() {
        write_song(&music.join(format!("{i}.wav")), bpm, 100, 50.0 + 5.0 * i as f64);
    }
    let database = scratch.0.join("library.db");
    let ids;
    {
        let mut rig = Rig::new(&database);
        rig.library.add(&[music]).unwrap();
        rig.find_all_beats();
        ids = rig.order();
        rig.desk.ask(Ask::Play(ids[0]));
        rig.wait_playing(ids[0]);
        rig.play_until("a mix into the next in the list", |n| n.mix.is_some() && n.next.as_ref().unwrap().id == ids[1]);

        // Queued songs go first, even after the next song was already planned.
        rig.desk.ask(Ask::Queue { songs: vec![ids[3], ids[2], ids[4]], next: false });
        let now = rig.play_until("the queued song", |n| n.mix.is_some() && n.next.as_ref().unwrap().id == ids[3]);
        assert_eq!(now.queue.len(), 3);
        // Dragging another song to the top changes what's next.
        rig.desk.ask(Ask::Move { entry: now.queue[1].entry, to: 0 });
        rig.play_until("the new first in the queue", |n| n.mix.is_some() && n.next.as_ref().unwrap().id == ids[2]);

        // Mix now starts within a couple of bars.
        let from = rig.desk.position().1;
        rig.slowly = true;
        rig.desk.ask(Ask::MixNow);
        let now = rig.play_until("an early mix", |n| n.mix.as_ref().is_some_and(|m| m.mix_start < from + 12.0));
        assert_eq!(now.mix.unwrap().kind, Kind::BeatMatch);
        rig.slowly = false;
        let now = rig.wait_playing(ids[2]);
        assert_eq!(now.queue.iter().map(|q| q.id).collect::<Vec<_>>(), [ids[3], ids[4]]);

        // Skip goes to the next in the queue almost at once.
        rig.play_until("the next to load", |n| n.mix.is_some());
        let before = rig.heard.len();
        rig.slowly = true;
        rig.desk.ask(Ask::Skip);
        rig.wait_playing(ids[3]);
        rig.slowly = false;
        let took = (rig.heard.len() - before) as f64 / 44100.0;
        assert!(took < 2.5, "skipping took {took} seconds");

        // So does double-clicking a song, even just after pressing Skip.
        rig.play_until("the next to load", |n| n.mix.is_some());
        let before = rig.heard.len();
        rig.slowly = true;
        rig.desk.ask(Ask::Skip);
        rig.play_until("a moment", |_| true);
        rig.desk.ask(Ask::Play(ids[1]));
        rig.wait_playing(ids[1]);
        rig.desk.ask(Ask::Play(ids[3]));
        rig.wait_playing(ids[3]);
        rig.slowly = false;
        let took = (rig.heard.len() - before) as f64 / 44100.0;
        assert!(took < 5.0, "playing two songs took {took} seconds");
        assert!(rig.longest_gap() < 0.35, "{} seconds of silence", rig.longest_gap());

        rig.play_until("some of the song", |n| n.mix.is_some());
        rig.desk.ask(Ask::Seek { number: rig.now().number, seconds: 20.0 });
        let desk = rig.desk.clone();
        rig.play_until("the jump", |_| desk.position().1 > 21.0);
        rig.desk.ask(Ask::Pause);
        rig.play_until("the pause", |n| !n.playing);
        rig.finder.stop();
    }
    // Close the app and open it again: same song, same place, same queue.
    let mut rig = Rig::new(&database);
    let now = rig.play_until("the last song", |n| n.current.is_some() && n.number > 0);
    assert!(!now.playing, "it waits for the user to press play");
    assert_eq!(now.current.unwrap().id, ids[3]);
    assert_eq!(now.queue.iter().map(|q| q.id).collect::<Vec<_>>(), [ids[4]]);
    let place = rig.desk.position().1;
    assert_eq!(now.played, [ids[3]]);
    assert!((20.9..24.0).contains(&place), "carried on at {place}");
    rig.desk.ask(Ask::Resume);
    rig.wait_playing(ids[4]);
    assert!(rig.now().queue.is_empty());
}

#[test]
fn a_song_plays_and_fades_while_its_beats_are_unknown() {
    let scratch = Scratch::new("early");
    let music = scratch.0.join("Music");
    write_song(&music.join("a.wav"), 120.0, 60, 55.0);
    write_song(&music.join("b.wav"), 123.0, 60, 61.0);
    std::fs::write(music.join("c.mp3"), "this isn't music").unwrap();
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    rig.finder.stop(); // so no beats are ever found
    rig.library.add(&[music]).unwrap();
    let ids = rig.order();
    rig.desk.ask(Ask::Queue { songs: vec![ids[2], ids[1]], next: false });
    rig.desk.ask(Ask::Play(ids[0]));
    rig.wait_playing(ids[0]);
    // The damaged song is reported, and the one after it takes its place.
    let now = rig.play_until("the good song", |n| n.mix.is_some());
    assert_eq!(now.next.unwrap().id, ids[1]);
    assert_eq!(now.mix.unwrap().kind, Kind::ShortFade);
    assert_eq!(rig.notices.lock().unwrap().len(), 1);
    assert!(rig.library.song(ids[2]).unwrap().unwrap().problem.is_some());
    rig.wait_playing(ids[1]);
    rig.play_until("the end", |n| !n.playing);
    assert!(rig.longest_gap() < 0.35, "{} seconds of silence", rig.longest_gap());
    // Repeat starts again, though every song has been played.
    rig.desk.ask(Ask::Switches(Switches { repeat: true, ..Switches::default() }));
    rig.desk.ask(Ask::Resume);
    rig.wait_playing(ids[0]);
    sleep(Duration::from_millis(50));
}

#[test]
fn the_user_moves_and_stretches_a_fade() {
    let scratch = Scratch::new("fade");
    let music = scratch.0.join("Music");
    for (i, bpm) in [120.0, 122.0, 165.0].into_iter().enumerate() {
        write_song(&music.join(format!("{i}.wav")), bpm, 140, 50.0 + 5.0 * i as f64);
    }
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    let added = rig.library.add(&[music.clone()]).unwrap();
    assert_eq!(rig.library.add(&[music.join("1.wav")]).unwrap().songs, [added.songs[1]], "a song that's already here is still found");
    rig.find_all_beats();
    let ids = rig.order();
    assert_eq!(added.songs, ids);
    rig.desk.ask(Ask::Play(ids[0]));
    rig.wait_playing(ids[0]);
    rig.slowly = true;
    let usual = rig.play_until("a mix", |n| n.mix.is_some()).mix.unwrap();

    let fade = |start, length| Ask::Fade { current: ids[0], next: ids[1], start, length };
    rig.desk.ask(fade(30.0, Some(16.0)));
    let now = rig.play_until("a stretched fade", |n| n.by_hand && n.mix.as_ref().is_some_and(|m| (m.mix_start - 30.0).abs() < 1.1));
    let length = |m: &groovebox_engine::mix::Summary| m.mix_end - m.mix_start;
    assert!((length(now.mix.as_ref().unwrap()) - 16.0).abs() < 1.1);
    // Moved, it keeps the length it was given.
    rig.desk.ask(fade(20.0, None));
    let now = rig.play_until("a moved fade", |n| n.mix.as_ref().is_some_and(|m| (m.mix_start - 20.0).abs() < 1.1));
    assert!((length(now.mix.as_ref().unwrap()) - 16.0).abs() < 1.1);
    // One meant for other songs changes nothing.
    rig.desk.ask(Ask::Fade { current: ids[1], next: ids[2], start: 9.0, length: None });
    rig.desk.ask(Ask::AutoFade);
    let now = rig.play_until("the usual fade", |n| !n.by_hand && n.mix.as_ref().is_some_and(|m| m.mix_start > 40.0));
    assert!((now.mix.unwrap().mix_start - usual.mix_start).abs() < 0.01);

    rig.desk.ask(fade(20.0, Some(8.0)));
    rig.play_until("an earlier fade", |n| n.mix.as_ref().is_some_and(|m| m.mix_start < 22.0));
    rig.slowly = false;
    let now = rig.wait_playing(ids[1]);
    assert!(!now.by_hand, "the next mix is chosen as usual");
    // The songs after it are too far apart, so stretching that makes it a fade.
    rig.play_until("an echo", |n| n.mix.as_ref().is_some_and(|m| m.kind == Kind::EchoOut));
    rig.slowly = true;
    rig.desk.ask(Ask::Fade { current: ids[1], next: ids[2], start: 45.0, length: Some(10.0) });
    rig.play_until("a real fade", |n| n.mix.as_ref().is_some_and(|m| m.kind == Kind::ShortFade));
    rig.slowly = false;
    rig.wait_playing(ids[2]);
    assert!(rig.longest_gap() < 0.35);
}

#[test]
fn beats_wait_to_be_asked_for_until_that_is_changed() {
    let scratch = Scratch::new("paused");
    let music = scratch.0.join("Music");
    for i in 0..4 {
        write_song(&music.join(format!("{i}.wav")), 118.0 + i as f64, 40, 55.0);
    }
    let database = scratch.0.join("library.db");
    let mut rig = Rig::as_installed(&database);
    assert!(rig.finder.state().unwrap().paused, "nothing is done by itself to start with");
    rig.library.add(&[music]).unwrap();
    rig.finder.wake();
    let ids = rig.order();
    let checked = |rig: &Rig| rig.library.songs().unwrap().iter().filter(|s| s.checked).map(|s| s.id).collect::<Vec<_>>();
    sleep(Duration::from_secs(3));
    assert!(checked(&rig).is_empty(), "nothing is done by itself, even though the songs are in the playing order");

    rig.finder.ask(&[ids[2]]).unwrap();
    rig.play_until("the one that was asked for", |_| rig_done(&database, 1));
    sleep(Duration::from_secs(2));
    assert_eq!(checked(&rig), [ids[2]]);
    assert_eq!(rig.finder.state().unwrap().asked, 0);

    // One that's taken out isn't waited for.
    rig.library.remove(&[ids[3]]).unwrap();
    rig.finder.ask(&[ids[3]]).unwrap();
    rig.finder.forget(&[ids[3]]);
    assert_eq!(rig.finder.state().unwrap().asked, 0);
    let music = scratch.0.join("Music");
    rig.library.add(&[music]).unwrap();

    // One that's played needs its beats, and so does the one that comes after it.
    rig.slowly = true; // or they could be over before a busy PC has found them
    rig.desk.ask(Ask::Play(ids[0]));
    rig.play_until("the ones that are playing", |_| rig_done(&database, 3));
    rig.finder.stop();
    let rig = Rig::as_installed(&database);
    assert!(rig.finder.state().unwrap().paused, "it's still off after a restart");
    rig.finder.pause(false).unwrap();
    rig.find_all_beats();
    assert_eq!(checked(&rig).len(), 4);
}

/// Whether this many songs have had their beats found.
fn rig_done(database: &std::path::Path, count: i64) -> bool {
    groovebox_player::library::Library::open(database).unwrap().progress().unwrap().done >= count
}

#[test]
fn auto_mix_follows_its_options() {
    let scratch = Scratch::new("options");
    let music = scratch.0.join("Music");
    for i in 0..4 {
        write_song(&music.join(format!("{i}.wav")), 120.0 + i as f64, 140, 55.0 + 4.0 * i as f64);
    }
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    rig.library.add(&[music]).unwrap();
    rig.find_all_beats();
    let ids = rig.order();
    let later = rig.library.new_list("Later").unwrap();
    rig.library.add_to_list(later, &[ids[3]]).unwrap();
    rig.desk.ask(Ask::Play(ids[0]));
    rig.wait_playing(ids[0]);
    rig.slowly = true;
    let usual = rig.play_until("the usual mix", |n| n.mix.is_some());
    assert_eq!(usual.mix.as_ref().unwrap().kind, Kind::BeatMatch);
    let length = |m: &Summary| m.mix_end - m.mix_start;

    let set = |rig: &Rig, switches| rig.desk.ask(Ask::Switches(switches));
    let plain = Switches::default();
    set(&rig, Switches { bars: 2, glide: 8, ..plain });
    rig.play_until("a short mix with a slow glide", |n| n.mix.as_ref().is_some_and(|m| (length(m) - 4.0).abs() < 0.1 && (m.settled - m.mix_end - 16.0).abs() < 0.2));
    set(&rig, Switches { style: Style::Plain, fade: 6.0, ..plain });
    rig.play_until("a plain fade", |n| n.mix.as_ref().is_some_and(|m| m.kind == Kind::ShortFade && (length(m) - 6.0).abs() < 0.1));
    set(&rig, Switches { style: Style::BackToBack, ..plain });
    rig.play_until("one after the other", |n| n.mix.as_ref().is_some_and(|m| m.kind == Kind::Cut));
    set(&rig, Switches { longest: 40.0, ..plain });
    rig.play_until("an early mix", |n| n.mix.as_ref().is_some_and(|m| (m.mix_start - 40.0).abs() < 2.1));
    // Moved on by hand, a song gets its time from there.
    rig.desk.ask(Ask::Seek { number: rig.now().number, seconds: 12.0 });
    rig.play_until("a later one", |n| n.mix.as_ref().is_some_and(|m| (m.mix_start - 52.0).abs() < 2.1));

    // Marks are kept with the songs.
    rig.library.set_mix_points(ids[0], None, Some(34.0)).unwrap();
    rig.library.set_mix_points(ids[1], Some(9.0), None).unwrap();
    set(&rig, plain);
    rig.desk.ask(Ask::Marked(ids[0]));
    rig.play_until("the marks", |n| n.mix.as_ref().is_some_and(|m| (m.mix_start - 34.0).abs() < 1.1 && (m.b_start - 9.0).abs() < 1.1));
    rig.library.set_mix_points(ids[0], None, None).unwrap();
    rig.desk.ask(Ask::Marked(ids[0]));
    rig.play_until("the usual place", |n| n.mix.as_ref().is_some_and(|m| m.mix_start > 50.0));

    // As loud as it was recorded, its picture is a different size.
    let before = usual.next.as_ref().unwrap().outline.clone();
    set(&rig, Switches { level: false, ..plain });
    rig.play_until("the song as it was recorded", |n| n.mix.is_some() && n.next.as_ref().is_some_and(|s| !s.loading && s.outline != before));
    set(&rig, plain);
    rig.play_until("the levelled one again", |n| n.mix.is_some() && n.next.as_ref().is_some_and(|s| s.outline == before));

    // What comes once the queue is empty.
    set(&rig, Switches { after: After::List, after_list: Some(later), ..plain });
    rig.play_until("the other list", |n| n.mix.is_some() && n.next.as_ref().is_some_and(|s| s.id == ids[3]));
    set(&rig, Switches { after: After::List, after_list: Some(999), ..plain });
    rig.play_until("the usual list, as that one's gone", |n| n.next.as_ref().is_some_and(|s| s.id == ids[1]));
    set(&rig, Switches { after: After::Stop, ..plain });
    rig.play_until("nothing next", |n| n.next.is_none() && n.mix.is_none());
    rig.desk.ask(Ask::Queue { songs: vec![ids[2]], next: false });
    rig.play_until("the queue still counts", |n| n.mix.is_some() && n.next.as_ref().is_some_and(|s| s.id == ids[2]));
    set(&rig, Switches { after: After::Stop, longest: 1.0, ..plain });
    rig.slowly = false;
    rig.wait_playing(ids[2]);
    rig.play_until("the end", |n| !n.playing);
    assert!(rig.longest_gap() < 0.35, "{} seconds of silence", rig.longest_gap());
    assert!(rig.notices.lock().unwrap().is_empty(), "{:?}", rig.notices);
}

#[test]
fn keys_and_singing_are_only_listened_for_when_wanted() {
    let scratch = Scratch::new("ears");
    let music = scratch.0.join("Music");
    for i in 0..4 {
        write_song(&music.join(format!("{i}.wav")), 120.0 + i as f64, 140, 55.0 + 4.0 * i as f64);
    }
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    rig.library.add(&[music]).unwrap();
    rig.find_all_beats();
    let ids = rig.order();
    rig.desk.ask(Ask::Play(ids[0]));
    rig.wait_playing(ids[0]);
    rig.slowly = true;
    let library = rig.library.clone();
    let sung = |id: i64| library.voices(id).unwrap();
    rig.play_until("the first mix", |n| n.mix.is_some());
    assert_eq!((rig.finder.state().unwrap().keys, sung(ids[0])), (0, None));

    // Singing only matters in the two that are about to be mixed.
    rig.desk.ask(Ask::Switches(Switches { part_voices: true, ..Switches::default() }));
    rig.play_until("both to be listened to", |_| sung(ids[0]).is_some() && sung(ids[1]).is_some());
    sleep(Duration::from_millis(300));
    assert_eq!((sung(ids[2]), sung(ids[3]), rig.finder.state().unwrap().keys), (None, None, 0));
    assert!(sung(ids[0]).unwrap().len() > 60);

    // Shuffle could pick any of them, so it needs all their keys.
    rig.desk.ask(Ask::Switches(Switches { shuffle: true, match_keys: true, ..Switches::default() }));
    let finder = |rig: &Rig| rig.finder.state().unwrap().keys;
    let clock = std::time::Instant::now();
    while finder(&rig) < 4 {
        assert!(clock.elapsed() < Duration::from_secs(60), "only {} keys were found", finder(&rig));
        rig.listen(0.1);
    }
    assert!(rig.library.voices(ids[3]).unwrap().is_none());
}
