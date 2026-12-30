//! The user's own plugins on the studio's tracks. It needs some free ones from Kilohearts, and passes without
//! doing anything on a PC that doesn't have them.

mod common;

use std::{
    fs,
    path::PathBuf,
    process::{Command, ExitCode},
    time::{Duration, Instant},
};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use common::{Rig, Scratch};
use groovebox_engine::{snippet, Frame, SAMPLE_RATE};
use groovebox_player::{
    inserts::{News, Shown, Wanted},
    moves::{By, How, Moved, Moves, Shape},
    rack::{self, Kept},
    studio::{Beside, Channel, Chain as Lane, Mixing, Part, Plan},
};
use plughost::{BlockContext, Chain, ChainSlot, Events, Layout, Scanner, SpawnOptions, StatePurpose};

const RATE: usize = SAMPLE_RATE as usize;
const FOLDER: &str = "C:/Program Files/Common Files/VST3/Kilohearts";

fn main() -> ExitCode {
    if rack::is_helper() {
        return rack::help();
    }
    // Any other synth can be tried by saying where it is.
    if let Some(path) = std::env::var_os("GROOVEBOX_SYNTH") {
        try_synth(path.into());
        return ExitCode::SUCCESS;
    }
    // Several can be given, with a semicolon between.
    if let Some(paths) = std::env::var_os("GROOVEBOX_KNOBS") {
        std::env::split_paths(&paths).for_each(list_knobs);
        return ExitCode::SUCCESS;
    }
    if let Some(path) = std::env::var_os("GROOVEBOX_PLAN") {
        try_plan(path.into());
        return ExitCode::SUCCESS;
    }
    if !PathBuf::from(FOLDER).join("kHs Gain.vst3").exists() {
        println!("The plugins this needs aren't here, so nothing was tested.");
        return ExitCode::SUCCESS;
    }
    effects_on_tracks();
    println!("test effects_on_tracks ... ok");
    moved_knobs();
    println!("test moved_knobs ... ok");
    let vital = PathBuf::from("C:/Program Files/Common Files/VST3/Vital.vst3");
    if vital.exists() {
        a_synth_on_a_track(vital);
        println!("test a_synth_on_a_track ... ok");
    }
    ExitCode::SUCCESS
}

/// The plugin, and what it's set to with its gain right down.
fn gain() -> (Kept, String) {
    let path = PathBuf::from(FOLDER).join("kHs Gain.vst3");
    let helper = std::env::current_exe().unwrap();
    let bundle = Scanner::without_cache(&helper).inspect(&path).unwrap();
    let (plugin, info) = bundle.plugins().into_iter().next().unwrap();
    let kept = Kept { key: 1, name: info.name.clone(), vendor: info.vendor.clone(), path, id: plugin.id().class_id().as_str().into(), on: true, ..Kept::default() };
    let mut chain = Chain::spawn(&helper, &[ChainSlot::new(plugin)], &SpawnOptions::default()).unwrap();
    let all = chain.parameters(0).unwrap();
    let knob = all.iter().find(|(p, _)| p.title.contains("Gain")).unwrap().0.id;
    chain.set_parameter(0, knob, 0.0).unwrap();
    (kept, BASE64.encode(chain.save_state(0, StatePurpose::Project).unwrap().to_bytes()))
}

/// Says what a plugin lets us turn without its window.
fn list_knobs(path: PathBuf) {
    let helper = std::env::current_exe().unwrap();
    let Ok(bundle) = Scanner::without_cache(&helper).inspect(&path) else { return println!("== {} can't be read", path.display()) };
    let (plugin, info) = bundle.plugins().into_iter().next().unwrap();
    let mut chain = Chain::spawn(&helper, &[ChainSlot::new(plugin)], &SpawnOptions::default()).unwrap();
    // Some don't know until they've been given some sound.
    if std::env::var_os("GROOVEBOX_PLAYED").is_some() {
        let given = if info.name.contains("M1") { Layout::None } else { Layout::Stereo };
        let config = chain.main_bus_config(44100.0, 512, given, &[Layout::Stereo]).unwrap();
        chain.prepare_audio(&config).unwrap();
        let (quiet, mut l, mut r) = ([0f32; 512], [0f32; 512], [0f32; 512]);
        for _ in 0..200 {
            let sound = [&quiet[..], &quiet[..]];
            chain.process_audio_f32(&BlockContext::new(512), if given == Layout::None { &[] } else { &sound }, &mut [&mut l, &mut r], &[], &Events::new(), &mut Events::for_block()).unwrap();
        }
        std::thread::sleep(Duration::from_secs(1));
    }
    let clock = Instant::now();
    let all = chain.parameters(0).unwrap();
    println!("== {}: {} settings, in {:?}", info.name, all.len(), clock.elapsed());
    for (p, value) in all.iter().take(std::env::var("GROOVEBOX_MOST").ok().and_then(|n| n.parse().ok()).unwrap_or(48)) {
        let text = value.and_then(|v| chain.parameter_text(0, p.id, v).ok()).unwrap_or_default();
        println!("{}|{}|{}|{:?}|{}|{:?}|{:?}", p.title, p.short_title, p.units, value, p.step_count, text, p.flags);
    }
}

fn a_synth_on_a_track(path: PathBuf) {
    let helper = std::env::current_exe().unwrap();
    let bundle = Scanner::without_cache(&helper).inspect(&path).unwrap();
    let (plugin, info) = bundle.plugins().into_iter().next().unwrap();
    let synth = Kept { key: 5, name: info.name.clone(), path, id: plugin.id().class_id().as_str().into(), on: true, synth: true, ..Kept::default() };
    let (gain, down) = gain();
    let low = Kept { state: down, ..gain };
    let scratch = Scratch::new("synth");
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    let strip = |id| Channel { id, gains: [1.0; 2], sends: Default::default(), into: None, splits: Vec::new() };
    // There's nothing on the tracks at all, and it isn't playing.
    let plan = Plan { beat: 0.5, beats: 8.0, mix: Mixing { strips: vec![strip(7), strip(9)], ..Mixing::default() }, wired: true, looped: true, around: None, ease: None, clicks: None, parts: Vec::new() };
    let on = |effects: &[&Kept]| vec![Wanted { id: 7, effects: effects.iter().map(|e| (*e).clone()).collect(), ..Wanted::default() }, Wanted { id: 9, effects: vec![Kept { key: 8, ..low.clone() }], ..Wanted::default() }];
    // Puts these on, and waits until that has begun and is over. On a busy PC it takes a while to begin.
    let put = |rig: &mut Rig, effects: &[&Kept]| {
        let (clock, before) = (Instant::now(), rig.said.lock().unwrap().len());
        rig.studio.inserts.set(on(effects));
        let begun = |rig: &Rig| rig.said.lock().unwrap()[before..].iter().any(|n| matches!(n, News::Shown(all) if all.iter().any(|s| s.id == 7 && s.busy)));
        while !begun(rig) || rig.studio.inserts.shown().len() < 2 || rig.studio.inserts.shown().iter().any(|s| s.busy) {
            rig.hear(0.05);
            assert!(clock.elapsed() < Duration::from_secs(30));
        }
        rig.hear(0.3);
    };
    rig.studio.set(&plan).unwrap();
    put(&mut rig, &[&synth]);
    let clock = Instant::now();
    let knobs = rig.studio.inserts.knobs(7, 5).unwrap().knobs;
    let style = knobs.iter().find(|k| k.name == "Filter 1 Switch").unwrap();
    let shows = rig.studio.inserts.watch(7, 5, knobs.iter().take(24).map(|k| k.id).chain([style.id]).collect(), 1).unwrap();
    println!("{} knobs, and 25 of them read in {:?}: {:?}", knobs.len(), clock.elapsed(), shows.choices);
    assert!(knobs.len() > 500 && shows.readings.len() == 25);
    assert_eq!(shows.choices.last().unwrap().all.iter().map(|c| c.1.as_str()).collect::<Vec<_>>(), ["Off", "On"]);
    rig.studio.inserts.watch(7, 5, Vec::new(), 1);
    println!("{:?}", rig.studio.inserts.shown());
    assert!(rig.studio.inserts.shown().iter().all(|s| s.trouble.is_empty()));
    rig.studio.inserts.live(Some(7));
    assert!(loudest(&rig.hear(0.2)) < 1e-4, "it's silent until a key is pressed");
    let play = |rig: &mut Rig, key, loud| rig.studio.inserts.note(&[7], key, loud);
    play(&mut rig, 60, 0.8);
    until(&mut rig, "a key is down", |l| l > 0.1);
    play(&mut rig, 64, 0.8);
    play(&mut rig, 60, 0.0);
    until(&mut rig, "another is still down", |l| l > 0.1);
    play(&mut rig, 64, 0.0);
    until(&mut rig, "none are", |l| l < 1e-3);

    // The shortest press there can be is still heard.
    play(&mut rig, 60, 0.8);
    play(&mut rig, 60, 0.0);
    assert!(loudest(&rig.hear(0.3)) > 0.01, "a quick press is heard");
    until(&mut rig, "it's over", |l| l < 1e-3);

    // With an effect after it, that's put on while the synth stays open, and it goes through that.
    put(&mut rig, &[&synth, &low]);
    play(&mut rig, 60, 0.8);
    until(&mut rig, "it's turned down", |l| (0.003..0.05).contains(&l));
    // Nothing is left ringing when the keys aren't for this any more.
    rig.studio.inserts.live(None);
    until(&mut rig, "the keyboard is off", |l| l < 1e-3);

    // Only the first one in a place can be a synth, and once that's gone the other has its turn.
    let second = Kept { key: 6, ..synth.clone() };
    put(&mut rig, &[&synth, &second]);
    assert_eq!(rig.studio.inserts.shown()[0].trouble.keys().collect::<Vec<_>>(), [&6]);
    put(&mut rig, &[&second]);
    assert!(rig.studio.inserts.shown()[0].trouble.is_empty(), "{:?}", rig.studio.inserts.shown());
    play(&mut rig, 60, 0.8);
    until(&mut rig, "the other one plays", |l| l > 0.1);
    play(&mut rig, 60, 0.0);

    // A sample on the same track goes beside it, and is in what's saved just as it is.
    let tone: Vec<[i16; 2]> = (0..RATE * 4).map(|i| [((i as f32 * 0.05).sin() * 12_000.0) as i16; 2]).collect();
    let clip = scratch.0.join("tone.wav");
    fs::write(&clip, snippet::to_wav(&tone, &[])).unwrap();
    let part = Part { path: clip, speed: 1.0, track: 0, at: 0.0, long: 8.0, every: 8.0, skip: 0.0, cut: None };
    let with = Plan { parts: vec![part], ..plan };
    let (plain, _) = rig.studio.finish(&with, &[], false).unwrap();
    let (beside, _) = rig.studio.finish(&with, &[Wanted { id: 7, effects: vec![synth], ..Wanted::default() }], false).unwrap();
    let apart = beside.iter().zip(&plain).map(|(a, b)| a[0].abs_diff(b[0])).max().unwrap();
    assert!(beside.len() == plain.len() && apart < 40, "it's the same sound in the same place, not {apart} apart");
    rig.studio.inserts.close();
}

/// Plays what the app would send for a groove that's in a file, on the first track with a synth.
fn try_plan(path: PathBuf) {
    let all: serde_json::Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
    let plan: Plan = serde_json::from_value(all["plan"].clone()).unwrap();
    let wanted: Vec<Wanted> = serde_json::from_value(all["wanted"].clone()).unwrap();
    let places: Vec<Vec<u32>> = serde_json::from_value(all["places"].clone()).unwrap();
    let ids = places.into_iter().find(|p| !p.is_empty()).unwrap();
    let count = wanted.len();
    let scratch = Scratch::new("plan");
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    rig.studio.inserts.set(wanted);
    rig.hear(0.1);
    rig.studio.set(&plan).unwrap();
    let clock = Instant::now();
    while rig.studio.inserts.shown().len() < count || rig.studio.inserts.shown().iter().any(|s| s.busy) {
        rig.hear(0.05);
        assert!(clock.elapsed() < Duration::from_secs(40));
    }
    for wait in [0.5, 6.0] {
        rig.hear(wait);
        println!("{ids:?} {:?} {:?}", clock.elapsed(), rig.studio.inserts.shown());
        rig.studio.inserts.live(Some(ids[0]));
        rig.studio.inserts.note(&ids, 60, 0.8);
        let down: Vec<f32> = (0..8).map(|_| loudest(&rig.hear(0.25))).collect();
        rig.studio.inserts.note(&ids, 60, 0.0);
        println!("down {down:?}, up {}", loudest(&rig.hear(1.0)));
    }
    rig.studio.inserts.close();
}

/// Says how loud a synth is as it's played.
fn try_synth(path: PathBuf) {
    let helper = std::env::current_exe().unwrap();
    let bundle = Scanner::without_cache(&helper).inspect(&path).unwrap();
    let (plugin, info) = bundle.plugins().into_iter().next().unwrap();
    println!("{} by {}", info.name, info.vendor);
    let synth = Kept { key: 5, name: info.name.clone(), path, id: plugin.id().class_id().as_str().into(), on: true, synth: true, ..Kept::default() };
    let scratch = Scratch::new("try");
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    let strips = vec![Channel { id: 7, gains: [1.0; 2], sends: Default::default(), into: None, splits: Vec::new() }];
    let plan = Plan { beat: 0.5, beats: 8.0, mix: Mixing { strips, ..Mixing::default() }, wired: true, looped: true, around: None, ease: None, clicks: None, parts: Vec::new() };
    rig.studio.set(&plan).unwrap();
    let clock = Instant::now();
    let (eq, _) = gain();
    rig.studio.inserts.set(vec![Wanted { id: 7, effects: vec![eq.clone()], ..Wanted::default() }]);
    while !rig.said.lock().unwrap().iter().any(|n| matches!(n, News::Shown(all) if all.iter().any(|s| !s.busy))) {
        rig.hear(0.05);
    }
    rig.hear(5.0);
    rig.said.lock().unwrap().clear();
    rig.studio.inserts.set(vec![Wanted { id: 7, effects: vec![synth, eq], ..Wanted::default() }]);
    while !rig.said.lock().unwrap().iter().any(|n| matches!(n, News::Shown(all) if all.iter().any(|s| !s.busy))) {
        rig.hear(0.05);
        assert!(clock.elapsed() < Duration::from_secs(40));
    }
    println!("open after {:?}: {:?}", clock.elapsed(), rig.studio.inserts.shown());
    rig.studio.inserts.live(Some(7));
    for key in [48, 60, 72] {
        rig.studio.inserts.note(&[7], key, 0.8);
        let down: Vec<f32> = (0..8).map(|_| loudest(&rig.hear(0.25))).collect();
        rig.studio.inserts.note(&[7], key, 0.0);
        println!("{key} down {down:?}, up {}", loudest(&rig.hear(1.0)));
    }
    println!("{:?}", rig.said.lock().unwrap());
    rig.studio.inserts.close();
}

fn loudest(sound: &[Frame]) -> f32 {
    sound.iter().map(|f| f[0].abs()).fold(0.0, f32::max)
}

/// Plays on until it's as loud as that, and stays so.
fn until(rig: &mut Rig, what: &str, loud: impl Fn(f32) -> bool) {
    let clock = Instant::now();
    loop {
        rig.hear(0.1);
        let now = loudest(&rig.hear(0.15));
        if loud(now) {
            println!("{what}: {now} after {:?}", clock.elapsed());
            return;
        }
        assert!(clock.elapsed() < Duration::from_secs(12), "waited too long until {what}: {now} {:?}, {:?}", rig.studio.inserts.shown(), rig.said.lock().unwrap());
    }
}

fn effects_on_tracks() {
    let (gain, down) = gain();
    let scratch = Scratch::new("inserts");
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    let tone: Vec<[i16; 2]> = (0..RATE * 4).map(|i| [((i as f32 * 0.05).sin() * 12_000.0) as i16; 2]).collect();
    let clip = scratch.0.join("tone.wav");
    fs::write(&clip, snippet::to_wav(&tone, &[])).unwrap();

    let part = Part { path: clip, speed: 1.0, track: 0, at: 0.0, long: 8.0, every: 8.0, skip: 0.0, cut: None };
    let strip = |id| Channel { id, gains: [1.0; 2], sends: Default::default(), into: None, splits: Vec::new() };
    let mix = Mixing { strips: vec![strip(7), strip(9)], ..Mixing::default() };
    let plan = Plan { beat: 0.5, beats: 8.0, mix, wired: true, looped: true, around: None, ease: None, clicks: None, parts: vec![part.clone()] };
    let low = Kept { state: down.clone(), ..gain.clone() };
    let on = |effects: &[&Kept]| vec![Wanted { id: 7, effects: effects.iter().map(|e| (*e).clone()).collect(), ..Wanted::default() }];

    // It's wanted before there's a track to put it on, and gets there when there is.
    rig.studio.inserts.set(on(&[&low]));
    let clock = Instant::now();
    while rig.studio.inserts.shown().first().is_none_or(|s: &Shown| s.busy) {
        rig.hear(0.05);
        assert!(clock.elapsed() < Duration::from_secs(30));
    }
    println!("opened in {:?}: {:?}", clock.elapsed(), rig.studio.inserts.shown());
    assert!(rig.studio.inserts.shown()[0].trouble.is_empty() && rig.studio.inserts.shown()[0].delay > 10.0);
    rig.studio.set(&plan).unwrap();
    rig.studio.play(0.0);
    until(&mut rig, "it's turned down", |l| (0.005..0.02).contains(&l));

    // Undo and redo change what it's set to, on the same plugin.
    rig.studio.inserts.set(on(&[&Kept { state: String::new(), ..gain.clone() }]));
    until(&mut rig, "it's as it was at first", |l| l > 0.3);
    rig.studio.inserts.set(on(&[&low]));
    until(&mut rig, "it's down again", |l| (0.005..0.02).contains(&l));
    rig.studio.inserts.set(on(&[&Kept { on: false, ..low.clone() }]));
    until(&mut rig, "it's turned off", |l| l > 0.3);
    rig.studio.inserts.set(on(&[&low]));
    until(&mut rig, "it's on again", |l| (0.005..0.02).contains(&l));

    // It stays with its track when that's moved, and the other track is left alone.
    let moved = Plan { mix: Mixing { strips: vec![strip(9), strip(7)], ..Mixing::default() }, ..plan.clone() };
    rig.studio.set(&moved).unwrap();
    until(&mut rig, "the other track plays it", |l| l > 0.3);
    rig.studio.set(&plan).unwrap();
    until(&mut rig, "it's back on its track", |l| (0.005..0.02).contains(&l));

    // Its knobs can be turned without its window, and it says what they're at.
    let inserts = rig.studio.inserts.clone();
    assert!(inserts.knobs(9, 1).is_none() && inserts.knobs(7, 5).is_none(), "there's nothing there");
    let knobs = inserts.knobs(7, 1).unwrap().knobs;
    println!("{knobs:?}");
    assert!((1..20).contains(&knobs.len()), "not the ones for MIDI");
    let knob = knobs.iter().find(|k| k.name.contains("Gain")).unwrap();
    let shows = inserts.watch(7, 1, knobs.iter().map(|k| k.id).collect(), 1).unwrap();
    println!("{shows:?}");
    assert!(shows.readings.len() == knobs.len() && shows.readings.iter().all(|r| !r.text.is_empty()));
    let set = |rig: &Rig| rig.said.lock().unwrap().iter().filter_map(|n| if let News::Set(s) = n { Some(s.clone()) } else { None }).collect::<Vec<_>>();
    let before = set(&rig).len();
    let plain = knob.plain.unwrap();
    (0..50).for_each(|i| inserts.turn(7, 1, knob.id, plain * f64::from(i) / 49.0));
    until(&mut rig, "it's turned up by its knob", |l| l > 0.3);
    let last = |rig: &Rig| rig.said.lock().unwrap().iter().rev().find_map(|n| if let News::Turned(t) = n { t.readings.iter().find(|r| r.knob == knob.id).cloned() } else { None });
    let reading = last(&rig).unwrap();
    println!("{reading:?}");
    assert!((reading.value - plain).abs() < 1e-6 && reading.text.contains("dB"));
    let clock = Instant::now();
    while set(&rig).len() == before {
        rig.hear(0.05);
        assert!(clock.elapsed() < Duration::from_secs(5), "it never said what it's set to");
    }
    let now = set(&rig)[before].clone();
    assert!(now.touched && now.key == 1 && now.state != down, "it's kept as something the user did");
    // Undoing that turns the knob back.
    rig.studio.inserts.set(on(&[&Kept { state: now.state, ..low.clone() }]));
    rig.studio.inserts.set(on(&[&low]));
    until(&mut rig, "it's turned down by undo", |l| (0.005..0.02).contains(&l));
    let clock = Instant::now();
    while last(&rig).unwrap().value > 0.01 {
        rig.hear(0.05);
        assert!(clock.elapsed() < Duration::from_secs(3), "the knob didn't follow");
    }
    assert_eq!(inserts.watch(7, 1, Vec::new(), 1).unwrap().readings.len(), 0);
    assert_eq!(set(&rig).len(), before + 1, "only that was a change");

    // One that stops working is opened again as it was.
    let kill = format!("Get-CimInstance Win32_Process -Filter 'ParentProcessId={}' | Where-Object Name -like 'inserts*' | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force; 'one' }}", std::process::id());
    let killed = Command::new("powershell").args(["-NoProfile", "-Command", &kill]).output().unwrap();
    assert_eq!(String::from_utf8_lossy(&killed.stdout).trim(), "one");
    let clock = Instant::now();
    while !rig.said.lock().unwrap().iter().any(|n| matches!(n, News::Say(t) if t.contains("kHs Gain stopped working, so it was opened again"))) {
        rig.hear(0.05);
        assert!(clock.elapsed() < Duration::from_secs(10));
    }
    until(&mut rig, "it's opened again and turned down", |l| (0.005..0.02).contains(&l));

    // It's in what's saved too, just where it would be without.
    let new = Kept { key: 2, state: String::new(), ..gain.clone() };
    let (plain, _) = rig.studio.finish(&plan, &[], false).unwrap();
    let (off, _) = rig.studio.finish(&plan, &on(&[&Kept { on: false, ..low.clone() }]), false).unwrap();
    assert!(plain == off);
    let clock = Instant::now();
    let (level, _) = rig.studio.finish(&plan, &on(&[&new]), false).unwrap();
    println!("finished in {:?}", clock.elapsed());
    assert_eq!(level.len(), plain.len());
    let apart = level.iter().zip(&plain).skip(2_000).map(|(a, b)| a[0].abs_diff(b[0])).max().unwrap();
    assert!(apart < 40, "it's the same sound in the same place, not {apart} apart");
    let (quiet, _) = rig.studio.finish(&plan, &on(&[&low]), false).unwrap();
    let most = quiet.iter().map(|f| f[0].unsigned_abs()).max().unwrap();
    assert!((300..500).contains(&most), "30 dB down, not {most}");

    // One that isn't there any more is left out, and the others go on.
    let missing = Kept { key: 3, name: "Gone".into(), path: "C:/gone.vst3".into(), ..gain.clone() };
    rig.studio.inserts.set(on(&[&missing, &low]));
    let clock = Instant::now();
    while !rig.studio.inserts.shown()[0].trouble.contains_key(&3) || rig.studio.inserts.shown()[0].busy {
        rig.hear(0.05);
        assert!(clock.elapsed() < Duration::from_secs(20));
    }
    until(&mut rig, "the one that works does", |l| (0.005..0.02).contains(&l));

    // Side by side: one chain has it turned right down, one has it as it comes, and each has a process of its own. The
    // one after them is as it comes too.
    // The second chain is a rack inside another, with one of them in it and one after it.
    let lane = |id, gain, splits| Lane { id, gains: [gain; 2], splits };
    let inner = Beside { id: 80, lanes: vec![lane(81, 1.0, Vec::new())] };
    let split = Beside { id: 70, lanes: vec![lane(71, 1.0, Vec::new()), lane(72, 0.5, vec![inner])] };
    let ways = Plan { mix: Mixing { strips: vec![Channel { splits: vec![split], ..strip(7) }, strip(9)], ..Mixing::default() }, ..plan.clone() };
    let each = |id, effect: &Kept| Wanted { id, effects: vec![effect.clone()], ..Wanted::default() };
    let racked = [each(71, &low), each(81, &Kept { key: 12, ..new.clone() }), each(80, &Kept { key: 14, ..new.clone() }), each(70, &Kept { key: 13, ..new.clone() })];
    rig.studio.set(&ways).unwrap();
    rig.studio.inserts.set(racked.to_vec());
    until(&mut rig, "half of it is left", |l| (0.18..0.2).contains(&l));
    let (both, _) = rig.studio.finish(&ways, &racked, false).unwrap();
    let apart = both.iter().zip(&plain).skip(2_000).map(|(a, b)| (f32::from(a[0]) - f32::from(b[0]) * 0.5316).abs()).fold(0.0, f32::max);
    assert!(apart < 60.0, "they're in time with each other, not {apart} apart");
    rig.studio.inserts.set(vec![each(7, &low)]);
    rig.studio.set(&plan).unwrap();
    until(&mut rig, "it's on the track again", |l| (0.005..0.02).contains(&l));

    // Taken off while it plays.
    rig.studio.inserts.set(Vec::new());
    until(&mut rig, "it's gone", |l| l > 0.3);
    assert!(rig.studio.inserts.shown().is_empty());
    rig.studio.inserts.set(on(&[&low]));
    until(&mut rig, "it's on again", |l| (0.005..0.02).contains(&l));
    let clock = Instant::now();
    rig.studio.inserts.close();
    println!("closed in {:?}; {:?}", clock.elapsed(), rig.said.lock().unwrap().iter().filter(|n| matches!(n, News::Say(_))).collect::<Vec<_>>());
}

/// A wave and a big knob on the gain of a steady tone: it's heard, and what the user set stays as it was.
fn moved_knobs() {
    let (gain, down) = gain();
    let scratch = Scratch::new("moves");
    let mut rig = Rig::new(&scratch.0.join("library.db"));
    let tone: Vec<[i16; 2]> = (0..RATE * 4).map(|i| [((i as f32 * 0.05).sin() * 12_000.0) as i16; 2]).collect();
    let clip = scratch.0.join("tone.wav");
    fs::write(&clip, snippet::to_wav(&tone, &[])).unwrap();
    let part = Part { path: clip, speed: 1.0, track: 0, at: 0.0, long: 8.0, every: 8.0, skip: 0.0, cut: None };
    let strip = Channel { id: 7, gains: [1.0; 2], sends: Default::default(), into: None, splits: Vec::new() };
    let plan = Plan { beat: 0.5, beats: 8.0, mix: Mixing { strips: vec![strip], ..Mixing::default() }, wired: true, looped: true, around: None, ease: None, clicks: None, parts: vec![part] };
    let inserts = rig.studio.inserts.clone();
    let on = |state: &str| vec![Wanted { id: 7, effects: vec![Kept { state: state.into(), ..gain.clone() }], ..Wanted::default() }];
    inserts.set(on(""));
    let clock = Instant::now();
    while inserts.shown().first().is_none_or(|s| s.busy) {
        rig.hear(0.05);
        assert!(clock.elapsed() < Duration::from_secs(30));
    }
    rig.studio.set(&plan).unwrap();
    rig.studio.play(0.0);
    let plain = 12_000.0 / 32_768.0;
    let as_it_comes = |l: f32| (l - plain).abs() < 0.01;
    until(&mut rig, "it's as it comes", as_it_comes);
    let knob = inserts.knobs(7, 1).unwrap().knobs.iter().find(|k| k.name.contains("Gain")).unwrap().clone();
    let own = knob.plain.unwrap();
    inserts.watch(7, 1, vec![knob.id], 1).unwrap();
    let by = |by: Vec<By>| vec![Moves { id: 7, moves: vec![Moved { key: 1, knob: knob.id, by }] }];
    // Down and back once in each beat, which is half a second.
    let wave = By { amount: -0.4, how: How::Wave { shape: Shape::Smooth, every: 1.0, free: false, up: true } };
    let swing = |rig: &mut Rig| {
        let sound = rig.hear(1.1);
        let all: Vec<f32> = sound.chunks(RATE / 50).map(loudest).collect();
        (all.iter().copied().fold(1.0, f32::min), all.iter().copied().fold(0.0, f32::max))
    };
    inserts.set_moves(by(vec![wave]));
    rig.hear(0.5);
    let (low, high) = swing(&mut rig);
    println!("it goes from {low} to {high}");
    assert!(low < plain * 0.3 && high > plain * 0.9);

    // Saved in the middle of that, over and over, it's still what the user had, and nobody has changed anything.
    let mut states: Vec<String> = Vec::new();
    for _ in 0..8 {
        rig.hear(0.13);
        states.extend(inserts.keep().into_iter().map(|s| (assert!(!s.touched), s.state).1));
    }
    println!("{states:?}");
    assert!(states.len() == 1 && states[0].ends_with(&format!(";{}={own}", knob.id)), "it only says once that it's moved");
    let turned = |rig: &Rig| rig.said.lock().unwrap().iter().filter_map(|n| if let News::Turned(t) = n { Some(t.readings.clone()) } else { None }).flatten().map(|r| r.value).collect::<Vec<_>>();
    assert!(turned(&rig).iter().all(|v| (v - own).abs() < 1e-9), "the knob on the screen is the user's: {:?}", turned(&rig));

    // It's turned down while it's moved, and that's what is saved.
    inserts.turn(7, 1, knob.id, own - 0.1);
    rig.hear(0.4);
    let (_, high) = swing(&mut rig);
    println!("turned down it goes up to {high}");
    assert!(high < plain * 0.9);
    let kept = inserts.keep();
    let lower = rig.said.lock().unwrap().iter().rev().find_map(|n| if let News::Set(s) = n { Some(s.clone()) } else { None }).or(kept.first().cloned()).unwrap();
    assert!(lower.touched && lower.state.ends_with(&format!(";{}={}", knob.id, own - 0.1)), "{lower:?}");
    // Undone, it's where it was, and still moved from there.
    inserts.set(on(&states[0]));
    inserts.set(on(&lower.state));
    inserts.set(on(&states[0]));
    rig.hear(0.6);
    let (low, high) = swing(&mut rig);
    println!("undone it goes from {low} to {high}");
    assert!(low < plain * 0.3 && high > plain * 0.9);

    // When nothing moves it any more it's as the user had it, at once and when it's opened from any of those.
    inserts.set_moves(Vec::new());
    until(&mut rig, "nothing moves it", as_it_comes);
    let whole = |moves: Vec<Moved>, state: &str| vec![Wanted { id: 7, effects: vec![Kept { state: state.into(), ..gain.clone() }], moves }];
    let (still, _) = rig.studio.finish(&plan, &whole(Vec::new(), &states[0]), false).unwrap();
    let most = still.iter().map(|f| f[0].unsigned_abs()).max().unwrap();
    assert!((11_900..12_100).contains(&most), "{most}");
    inserts.close();
    inserts.set(on(&lower.state));
    until(&mut rig, "opened again it's as it was turned", |l| (0.05..plain * 0.9).contains(&l));

    // A big knob, in the place of the wave, and both. This is what's in a finished song too.
    inserts.set(on(&states[0]));
    let big = |at: f64| By { amount: -0.5, how: How::Still { at } };
    inserts.set_moves(by(vec![big(0.0)]));
    until(&mut rig, "the big knob is at nothing", as_it_comes);
    (0..=20).for_each(|i| inserts.set_moves(by(vec![big(f64::from(i) / 20.0)])));
    until(&mut rig, "it's turned all the way", |l| l < plain * 0.1);
    let (quiet, _) = rig.studio.finish(&plan, &whole(by(vec![big(1.0)]).remove(0).moves, &down), false).unwrap();
    assert!(quiet.iter().all(|f| f[0].unsigned_abs() < 500), "it can't go below nothing");
    let (song, _) = rig.studio.finish(&plan, &whole(by(vec![wave]).remove(0).moves, &states[0]), false).unwrap();
    // It's at its lowest a quarter of the way through each beat, and as it comes at three quarters.
    for beat in 0..8 {
        let near = |part: f64| {
            let at = ((beat as f64 + part) * 0.5 * RATE as f64) as usize;
            song[at..at + 400].iter().map(|f| f[0].unsigned_abs()).max().unwrap()
        };
        assert!(near(0.25) < 4_000 && near(0.75) > 10_500, "beat {beat}: {} and {}", near(0.25), near(0.75));
    }
    // One for a knob that isn't there does no harm.
    inserts.set_moves(vec![Moves { id: 7, moves: vec![Moved { key: 1, knob: 987_654, by: vec![wave] }, Moved { key: 44, knob: 1, by: vec![wave] }] }]);
    until(&mut rig, "there's nothing to move", as_it_comes);
    assert!(rig.said.lock().unwrap().iter().all(|n| !matches!(n, News::Say(_))));
    inserts.close();
}
