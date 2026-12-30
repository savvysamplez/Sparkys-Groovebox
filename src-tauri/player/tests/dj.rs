//! Mixes two songs by hand, in between Auto mix.

mod common;

use common::{write_song, Rig, Scratch};
use groovebox_engine::booth::{Mixer, Rules};
use groovebox_player::dj::{booth::Press, Ask, Now, Place};

#[test]
fn mixing_by_hand_between_auto_mixes() {
    let scratch = Scratch::new("booth");
    let folder = scratch.0.join("music");
    for (name, bpm, note) in [("One", 120.0, 220.0), ("Two", 126.0, 247.0), ("Three", 122.0, 262.0)] {
        write_song(&folder.join(format!("{name}.wav")), bpm, 100, note);
    }
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    rig.library.add(std::slice::from_ref(&folder)).unwrap();
    rig.find_all_beats();
    let ids = rig.order();
    let (first, second) = (ids[0], ids[1]);
    let press = |rig: &Rig, press: Press| rig.desk.ask(Ask::Booth(press));
    let mixer = |cross: f32| Mixer { cross, ..Mixer::default() };

    // The song that's playing goes on the first deck, without a gap.
    rig.desk.ask(Ask::Play(first));
    rig.wait_playing(first);
    rig.listen(3.0);
    press(&rig, Press::Open { mixer: mixer(0.0) });
    let now = rig.play_until("the decks", |now| now.hands.is_some());
    assert_eq!(now.hands.as_ref().unwrap().decks[0].as_ref().map(|d| d.song.id), Some(first));
    assert!(now.next.is_none() && now.current.is_some_and(|c| c.id == first));
    rig.play_until("the first deck", |now| now.playing);
    let at = rig.desk.sides()[0].at;
    assert!(at > 2.5 && at < 20.0, "{at}");
    assert!(rig.desk.picture(first).unwrap().len() > 100);

    // Another goes on the free one, waits there, and is put in step.
    rig.desk.ask(Ask::Play(second));
    let now = rig.play_until("the second song", |now| now.hands.as_ref().unwrap().decks[1].is_some());
    let deck = now.hands.unwrap().decks[1].clone().unwrap();
    assert!(deck.song.id == second && deck.beats.len() > 80 && deck.bars.len() == deck.beats.len());
    rig.listen(0.1);
    let side = rig.desk.sides()[1];
    assert!(side.number == deck.number && !side.playing && side.at < 1.0);
    press(&rig, Press::Sync { side: Some(1) });
    press(&rig, Press::Play { side: 1 });
    rig.listen(1.0);
    let sides = rig.desk.sides();
    let ratio = rig.library.song(first).unwrap().unwrap().bpm.unwrap() / rig.library.song(second).unwrap().unwrap().bpm.unwrap();
    assert!(sides[1].playing && sides[1].synced && (sides[1].speed - ratio).abs() < 0.005, "{sides:?}");

    // With both playing there's nowhere to put a third, unless it's said where.
    rig.desk.ask(Ask::Play(ids[2]));
    rig.listen(0.3);
    assert!(rig.notices.lock().unwrap().iter().any(|n| n.contains("Both decks are playing")));

    // Across to the second, which is then the one that's shown and carried on with.
    press(&rig, Press::Mix { mixer: mixer(1.0) });
    rig.play_until("the second deck", |now| now.current.as_ref().is_some_and(|c| c.id == second));
    rig.desk.ask(Ask::Pause);
    let paused = rig.listen(0.6);
    assert!(paused[22_050..].iter().all(|f| f[0].abs() < 1e-3) && !rig.now().playing);
    rig.desk.ask(Ask::Resume);
    rig.listen(0.3);
    assert!(rig.desk.sides().iter().all(|s| s.playing), "both start again");
    let at = rig.desk.sides()[1].at;
    press(&rig, Press::Close);
    let now = rig.wait_playing(second);
    assert!(now.hands.is_none());
    let place = rig.desk.position().1;
    assert!((place - at).abs() < 3.0, "carried on at {place} from {at}");
    // It's on the second deck, so that's where it still is when they're opened again.
    press(&rig, Press::Open { mixer: mixer(1.0) });
    let now = rig.play_until("the decks again", |now| now.hands.is_some());
    let decks = now.hands.unwrap().decks;
    assert!(decks[0].is_none() && decks[1].as_ref().is_some_and(|d| d.song.id == second));
    press(&rig, Press::Close);
    rig.wait_playing(second);
    // Auto mix takes it from there.
    let now = rig.play_until("the next mix", |now| now.mix.is_some());
    assert!(now.next.is_some());
    rig.play_until("the song after", |now| now.current.as_ref().is_some_and(|c| c.id != second));
    assert!(rig.longest_gap() < 0.7, "a gap of {}", rig.longest_gap());
}

#[test]
fn it_opens_with_nothing_playing_and_closes_again() {
    let scratch = Scratch::new("booth-empty");
    let folder = scratch.0.join("music");
    write_song(&folder.join("One.wav"), 120.0, 60, 220.0);
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    rig.library.add(std::slice::from_ref(&folder)).unwrap();
    let ids = rig.order();
    rig.desk.ask(Ask::Booth(Press::Open { mixer: Mixer::default() }));
    rig.play_until("the decks", |now| now.hands.is_some());
    rig.desk.ask(Ask::Booth(Press::Load { side: Some(0), song: ids[0] }));
    rig.desk.ask(Ask::Booth(Press::Load { side: Some(1), song: ids[0] }));
    let now = rig.play_until("the same song on both", |now| now.hands.as_ref().unwrap().decks.iter().all(Option::is_some));
    assert!(!now.playing);
    // Its beats are found while it's there.
    rig.finder.wake();
    rig.play_until("the beats", |now| now.hands.as_ref().unwrap().decks.iter().all(|d| !d.as_ref().unwrap().beats.is_empty()));
    rig.desk.ask(Ask::Booth(Press::Close));
    let now = rig.play_until("Auto mix", |now| now.hands.is_none() && now.current.is_some());
    assert!(!now.playing);
    rig.desk.ask(Ask::Resume);
    rig.wait_playing(ids[0]);
    // Opening and closing at once does nothing.
    rig.desk.ask(Ask::Booth(Press::Open { mixer: Mixer::default() }));
    rig.desk.ask(Ask::Booth(Press::Close));
    rig.listen(0.3);
    assert!(rig.now().hands.is_none());
}

#[test]
fn opening_on_the_decks_keeps_the_place_from_last_time() {
    let scratch = Scratch::new("booth-resume");
    let folder = scratch.0.join("music");
    write_song(&folder.join("One.wav"), 120.0, 80, 220.0);
    let database = scratch.0.join("library.db");
    let id = {
        let rig = Rig::new(&database);
        rig.library.add(std::slice::from_ref(&folder)).unwrap();
        let id = rig.order()[0];
        rig.library.save_setting("place", &Place { id: Some(id), seconds: 21.5 }).unwrap();
        id
    };
    let mut rig = Rig::new(&database);
    rig.desk.ask(Ask::Booth(Press::Open { mixer: Mixer::default() }));
    let now = rig.play_until("the song from last time", |now| now.hands.as_ref().is_some_and(|h| h.decks[0].is_some()));
    assert!(!now.playing && now.hands.unwrap().decks[0].as_ref().unwrap().song.id == id);
    rig.listen(0.3);
    let at = rig.desk.sides()[0].at;
    assert!((at - 21.5).abs() < 0.1, "it's at {at}");
}

#[test]
fn hot_cues_are_kept_with_the_song() {
    let scratch = Scratch::new("booth-hot");
    let folder = scratch.0.join("music");
    write_song(&folder.join("One.wav"), 120.0, 80, 220.0);
    let database = scratch.0.join("library.db");
    let press = |rig: &Rig, press: Press| rig.desk.ask(Ask::Booth(press));
    let first = |now: &Now| now.hands.as_ref().and_then(|h| h.decks[0].clone());
    let id = {
        let mut rig = Rig::new(&database);
        rig.library.add(std::slice::from_ref(&folder)).unwrap();
        rig.find_all_beats();
        let id = rig.order()[0];
        press(&rig, Press::Open { mixer: Mixer::default() });
        rig.play_until("the decks", |now| now.hands.is_some());
        press(&rig, Press::Load { side: Some(0), song: id });
        let now = rig.play_until("the song", |now| first(now).is_some());
        assert_eq!(first(&now).unwrap().cues, [None; 8]);
        // Stopped, it's marked exactly where it is.
        press(&rig, Press::Seek { side: 0, at: 7.123 });
        rig.listen(0.2);
        press(&rig, Press::Hot { side: 0, slot: 0, down: true });
        press(&rig, Press::Hot { side: 0, slot: 0, down: false });
        let now = rig.play_until("the first mark", |now| first(now).unwrap().cues[0].is_some());
        assert!((first(&now).unwrap().cues[0].unwrap() - 7.123).abs() < 0.001);
        // Playing, it's on the beat.
        press(&rig, Press::Play { side: 0 });
        rig.listen(1.2);
        press(&rig, Press::Hot { side: 0, slot: 7, down: true });
        let deck = first(&rig.play_until("the second mark", |now| first(now).unwrap().cues[7].is_some())).unwrap();
        let at = deck.cues[7].unwrap();
        assert!(at > 7.5 && deck.beats.iter().any(|b| (b - at).abs() < 1e-6), "{at}");
        // Pressed again, it goes there.
        rig.listen(3.0);
        press(&rig, Press::Hot { side: 0, slot: 0, down: true });
        rig.listen(0.2);
        let now = rig.desk.sides()[0].at;
        assert!(now > 7.1 && now < 8.0, "{now}");
        press(&rig, Press::Loop { side: 0, beats: Some(2.0) });
        rig.listen(3.0);
        let side = rig.desk.sides()[0];
        assert!(side.at < side.to.unwrap() && side.to.unwrap() - side.from.unwrap() > 0.9, "{side:?}");
        id
    };
    // They're there next time, and one can be cleared.
    let mut rig = Rig::new(&database);
    press(&rig, Press::Open { mixer: Mixer::default() });
    rig.play_until("the decks", |now| now.hands.is_some());
    press(&rig, Press::Load { side: Some(1), song: id });
    let second = |now: &Now| now.hands.as_ref().and_then(|h| h.decks[1].clone());
    let now = rig.play_until("the song again", |now| second(now).is_some());
    assert_eq!(second(&now).unwrap().cues.iter().flatten().count(), 2);
    press(&rig, Press::ClearHot { side: 1, slot: 0 });
    let now = rig.play_until("one mark", |now| second(now).unwrap().cues[0].is_none());
    assert!(second(&now).unwrap().cues[7].is_some());
}

#[test]
fn the_decks_open_the_way_the_user_likes_them() {
    let scratch = Scratch::new("rules");
    let folder = scratch.0.join("music");
    write_song(&folder.join("One.wav"), 120.0, 100, 220.0);
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    rig.library.add(std::slice::from_ref(&folder)).unwrap();
    rig.find_all_beats();
    let id = rig.order()[0];
    let press = |rig: &Rig, press: Press| rig.desk.ask(Ask::Booth(press));

    // These are said before the decks are open.
    press(&rig, Press::Rules { rules: Rules { play_loaded: true, lock: false, hot_snap: false, ..Rules::default() } });
    press(&rig, Press::Open { mixer: Mixer::default() });
    rig.play_until("the decks", |now| now.hands.is_some());
    press(&rig, Press::Load { side: Some(0), song: id });
    rig.play_until("the song", |now| now.hands.as_ref().unwrap().decks[0].is_some());
    rig.listen(1.3);
    let side = rig.desk.sides()[0];
    assert!(side.playing && side.at > 1.0 && !side.locked, "{side:?}");

    // With nothing to catch on, a hot cue goes where it's pressed, which is wherever the song has got to.
    let mut away: f64 = 0.0;
    for slot in 0..4 {
        rig.listen(0.13);
        press(&rig, Press::Hot { side: 0, slot, down: true });
        press(&rig, Press::Hot { side: 0, slot, down: false });
        let now = rig.play_until("a hot cue", |now| now.hands.as_ref().unwrap().decks[0].as_ref().unwrap().cues[slot].is_some());
        let deck = now.hands.unwrap().decks[0].clone().unwrap();
        let cue = deck.cues[slot].unwrap();
        away = away.max(deck.beats.iter().map(|b| (b - cue).abs()).fold(1.0, f64::min));
    }
    assert!(away > 0.03, "they're all on a beat");
}
