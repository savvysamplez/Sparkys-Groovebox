//! What plugins make of knobs that are moved in time with the sound. Give it the files, with a name from each to move:
//! `cargo run --release -p groovebox-player --example moving -- "…/kHs Gain.vst3" Gain`
use std::{path::PathBuf, process::ExitCode, time::Duration};

use groovebox_player::rack;
use plughost::{AutomationEvent, BlockContext, Chain, ChainSlot, EventData, Event, Events, Fallback, Layout, Note, ParameterChange, ProcessMode, RealtimeConfig, Scanner, SpawnOptions, StatePurpose};

const SIZE: usize = 256;
const RATE: f64 = 44100.0;

fn main() -> ExitCode {
    if rack::is_helper() {
        return rack::help();
    }
    let given: Vec<String> = std::env::args().skip(1).collect();
    for pair in given.chunks(2) {
        println!("\n== {} : {}", pair[0], pair[1]);
        if let Err(e) = look(pair[0].clone().into(), &pair[1]) {
            println!("failed: {e:?}");
        }
    }
    ExitCode::SUCCESS
}

fn look(path: PathBuf, name: &str) -> Result<(), plughost::Error> {
    let helper = std::env::current_exe().unwrap();
    let bundle = Scanner::without_cache(&helper).inspect(&path)?;
    let (plugin, info) = bundle.plugins().into_iter().next().unwrap();
    let synth = info.kind == plughost::PluginKind::Instrument;
    let mut chain = Chain::spawn(&helper, &[ChainSlot::new(plugin.clone())], &SpawnOptions::default())?;
    let given = if synth { Layout::None } else { Layout::Stereo };
    let mut config = chain.main_bus_config(RATE, SIZE, given, &[Layout::Stereo])?;
    config.mode = ProcessMode::Realtime;
    chain.prepare_audio(&config)?;
    let all = chain.parameters(0)?;
    let Some((knob, _)) = all.iter().find(|(p, _)| p.title.contains(name)) else { println!("no such knob"); return Ok(()) };
    println!("{} steps {:?} automatable {} modulatable {}", knob.title, knob.step_count, knob.flags.automatable, knob.flags.modulatable);
    let knob = knob.id;
    let base = 0.5;
    chain.set_parameter(0, knob, base)?;
    let (mut left, mut right) = (vec![0.0f32; SIZE], vec![0.0f32; SIZE]);
    let flat = vec![0.1f32; SIZE];
    let mut made = Events::for_block();
    let mut run = |chain: &mut Chain, points: &[AutomationEvent], notes: &Events| -> Result<Vec<f32>, plughost::Error> {
        let sound: [&[f32]; 2] = [&flat, &flat];
        chain.process_audio_f32(&BlockContext::new(SIZE), if synth { &[] } else { &sound }, &mut [&mut left, &mut right], points, notes, &mut made)?;
        Ok(left.clone())
    };
    let none = Events::new();
    if synth {
        let mut notes = Events::for_block();
        notes.push_within_capacity(Event::new(0, EventData::NoteOn(Note::new(0, 48, 0.8))));
        run(&mut chain, &[], &notes)?;
    }
    for _ in 0..200 { run(&mut chain, &[], &none)?; }
    let before = chain.save_state(0, StatePurpose::Project)?.to_bytes();
    let again = chain.save_state(0, StatePurpose::Project)?.to_bytes();
    println!("saved twice at rest: same {}", before == again);
    let events = chain.take_parameter_events(0)?;
    println!("events before: {:?}", events.events.len());
    // One jump in the middle of a block, then a ramp of points every 32 frames.
    let to = move |offset: usize, value: f64| AutomationEvent::new(0, ParameterChange::new(knob, offset, value));
    let show = |what: &str, sound: &[f32]| println!("{what}: {}", sound.iter().step_by(16).map(|s| format!("{:.4}", s)).collect::<Vec<_>>().join(" "));
    if !synth {
        show("at rest ", &run(&mut chain, &[], &none)?);
        show("jump at 128", &run(&mut chain, &[to(128, 0.8)], &none)?);
        for _ in 0..40 { run(&mut chain, &[], &none)?; }
        show("settled ", &run(&mut chain, &[], &none)?);
        let ramp: Vec<_> = (0..8).map(|i| to(i * 32, 0.8 - 0.05 * i as f64)).collect();
        show("ramp every 32", &run(&mut chain, &ramp, &none)?);
        for _ in 0..40 { run(&mut chain, &[], &none)?; }
        // A 10 Hz wave: the biggest step between two samples beside the biggest a perfect one would have.
        for every in [32usize, 64, 128, 256] {
            let (mut worst, mut last, mut low, mut high) = (0f32, None::<f32>, f32::MAX, f32::MIN);
            for block in 0..400 {
                let points: Vec<_> = (0..SIZE).step_by(every).map(|at| to(at, 0.5 + 0.2 * ((block * SIZE + at) as f64 / RATE * 10.0 * std::f64::consts::TAU).sin())).collect();
                for s in run(&mut chain, &points, &none)? {
                    if block > 20 {
                        worst = worst.max((s - last.unwrap_or(s)).abs());
                        (low, high) = (low.min(s), high.max(s));
                    }
                    last = Some(s);
                }
            }
            println!("a wave of 10 a second, told every {every}: worst step {:.6}, a perfect one's {:.6}", worst, (high - low) / 2.0 * (std::f32::consts::TAU * 10.0 / RATE as f32));
        }
    } else {
        for i in 0..200 {
            run(&mut chain, &[to(0, 0.5 + 0.3 * (i as f64 / 10.0).sin())], &none)?;
        }
    }
    run(&mut chain, &[to(0, 0.85)], &none)?;
    for _ in 0..4 { run(&mut chain, &[], &none)?; }
    std::thread::sleep(Duration::from_millis(100));
    let events = chain.take_parameter_events(0)?;
    println!("events it says of itself while moved: {} {:?}", events.events.len(), events.events.iter().take(3).collect::<Vec<_>>());
    println!("value it gives now: {:?} (yours is {base}, moved to 0.85)", chain.parameter_value(0, knob)?);
    let swept = chain.save_state(0, StatePurpose::Project)?;
    println!("saved in the middle: same as yours {}", swept.to_bytes() == before);
    let mut other = Chain::spawn(&helper, &[ChainSlot::new(plugin.clone()).with_state(swept)], &SpawnOptions::default())?;
    println!("opened from that: {:?}", other.parameter_value(0, knob)?);
    other.set_parameter(0, knob, base)?;
    println!("put back there: {:?}; same as yours {}", other.parameter_value(0, knob)?, other.save_state(0, StatePurpose::Project)?.to_bytes() == before);
    chain.set_parameter(0, knob, base)?;
    for _ in 0..4 { run(&mut chain, &[], &none)?; }
    println!("put back here: {:?}; same as yours {}", chain.parameter_value(0, knob)?, chain.save_state(0, StatePurpose::Project)?.to_bytes() == before);
    // The same through the live way, where it's moved while something else is saved.
    let mut endpoint = chain.realtime_endpoint(&RealtimeConfig::new(SIZE).with_latency(2).with_fallback(Fallback::Silence))?;
    chain.start_realtime()?;
    let running = std::thread::spawn(move || {
        let (mut l, mut r) = (vec![0.0f32; SIZE], vec![0.0f32; SIZE]);
        let mut made = Events::for_block();
        for i in 0..400 {
            let points: Vec<_> = (0..SIZE).step_by(64).map(|at| to(at, 0.5 + 0.2 * ((i * SIZE + at) as f64 / RATE * std::f64::consts::TAU).sin())).collect();
            let sound: [&[f32]; 2] = [&flat, &flat];
            let _ = endpoint.process_audio_f32(&BlockContext::new(SIZE), if synth { &[] } else { &sound }, &mut [&mut l, &mut r], &points, &none, &mut made);
            std::thread::sleep(Duration::from_millis(5));
        }
    });
    let mut values = Vec::new();
    for _ in 0..8 {
        std::thread::sleep(Duration::from_millis(150));
        let started = std::time::Instant::now();
        let value = chain.parameter_value(0, knob)?;
        values.push((value.map(|v| (v * 1000.0).round() / 1000.0), started.elapsed().as_micros()));
    }
    println!("live, values it gives: {values:?}");
    println!("live, events: {:?}", chain.take_parameter_events(0)?.events.len());
    chain.set_parameter(0, knob, 0.1)?;
    std::thread::sleep(Duration::from_millis(100));
    println!("live, set to 0.1 by hand while it's moved: {:?}", chain.parameter_value(0, knob)?);
    println!("live, that comes back as: {:?}", chain.take_parameter_events(0)?.events.iter().take(4).collect::<Vec<_>>());
    println!("live, status: {:?}", chain.realtime_status().map(|s| (s.missed, s.resync)));
    let _ = running.join();
    Ok(())
}
