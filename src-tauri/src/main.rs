// Stops Windows opening a console window behind the app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod player;

use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Instant,
};

use anyhow::{Context, Result};
use groovebox_engine::{
    analyse::Analyser,
    mix::{self, Options, Summary, Timeline},
    song::Song,
    SAMPLE_RATE,
};
use player::Player;
use serde::Serialize;
use tauri::{path::BaseDirectory, AppHandle, Manager, State};

struct App {
    player: Player,
    analyser: Mutex<Option<Analyser>>,
    songs: Mutex<[Option<Arc<Song>>; 2]>,
    timeline: Mutex<Option<Arc<Timeline>>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SongInfo {
    title: String,
    seconds: f64,
    bpm: Option<f64>,
    waveform: Vec<f32>,
    /// How long loading and analysing took.
    took: f64,
}

#[derive(Serialize)]
struct Status {
    position: f64,
    playing: bool,
}

/// Runs slow work away from the window, so it never freezes.
async fn work<T: Send + 'static>(
    app: AppHandle,
    job: impl FnOnce(&AppHandle, &App) -> Result<T> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || job(&app, &app.state::<App>()))
        .await
        .map_err(|_| "Something went wrong while working on this song".to_string())?
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn load_song(app: AppHandle, slot: usize, path: PathBuf) -> Result<SongInfo, String> {
    work(app, move |handle, app| {
        let mut analyser = app.analyser.lock().unwrap_or_else(|e| e.into_inner());
        if analyser.is_none() {
            let models = handle.path().resolve("models", BaseDirectory::Resource)?;
            *analyser = Some(Analyser::new(&plain(&models)).context("The beat finder couldn't start")?);
        }
        let clock = Instant::now();
        let song = Song::load(&path, analyser.as_mut().context("The beat finder couldn't start")?)?;
        let info = SongInfo {
            title: song.title.clone(),
            seconds: song.seconds(),
            bpm: song.beats.as_ref().map(|b| b.bpm),
            waveform: song.waveform(160),
            took: clock.elapsed().as_secs_f64(),
        };
        app.player.clear();
        *app.timeline.lock().unwrap() = None;
        app.songs.lock().unwrap()[slot.min(1)] = Some(Arc::new(song));
        Ok(info)
    })
    .await
}

/// Windows gives resource paths a `\\?\` prefix that some libraries can't open.
fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
}

#[tauri::command]
async fn make_mix(app: AppHandle, options: Options) -> Result<Summary, String> {
    work(app, move |_, app| {
        let [Some(a), Some(b)] = app.songs.lock().unwrap().clone() else {
            anyhow::bail!("Pick two songs first");
        };
        let timeline = Arc::new(mix::mix(a, b, &options));
        let summary = timeline.summary.clone();
        app.player.load(timeline.clone());
        *app.timeline.lock().unwrap() = Some(timeline);
        Ok(summary)
    })
    .await
}

/// Saves the join, with 10 seconds either side, as a WAV file.
#[tauri::command]
async fn save_clip(app: AppHandle, path: PathBuf) -> Result<(), String> {
    work(app, move |_, app| {
        let timeline = app.timeline.lock().unwrap().clone().context("There's no mix to save yet")?;
        let frame = |seconds: f64| (seconds.max(0.0) * SAMPLE_RATE as f64) as usize;
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: SAMPLE_RATE,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut file = hound::WavWriter::create(&path, spec).context("The file couldn't be saved there")?;
        let to = frame(timeline.summary.settled + 10.0).min(timeline.len());
        for i in frame(timeline.summary.mix_start - 10.0)..to {
            for s in timeline.frame(i) {
                file.write_sample((s.clamp(-1.0, 1.0) * i16::MAX as f32) as i16)?;
            }
        }
        Ok(file.finalize()?)
    })
    .await
}

#[tauri::command]
async fn play(app: AppHandle, from: Option<f64>) -> Result<(), String> {
    work(app, move |_, app| {
        if let Some(seconds) = from {
            app.player.seek(seconds);
        }
        app.player.play()
    })
    .await
}

#[tauri::command]
fn pause(app: State<App>) {
    app.player.pause();
}

#[tauri::command]
fn seek(app: State<App>, seconds: f64) {
    app.player.seek(seconds);
}

#[tauri::command]
fn set_volume(app: State<App>, volume: f32) {
    app.player.set_volume(volume);
}

#[tauri::command]
fn status(app: State<App>) -> Status {
    Status { position: app.player.position(), playing: app.player.playing() }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(App {
            player: Player::new(),
            analyser: Mutex::new(None),
            songs: Mutex::new([None, None]),
            timeline: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            load_song, make_mix, save_clip, play, pause, seek, set_volume, status
        ])
        .run(tauri::generate_context!())
        .expect("the app window couldn't open");
}
