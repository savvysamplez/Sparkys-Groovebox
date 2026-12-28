// Stops Windows opening a console window behind the app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod media;

use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use anyhow::Context;
use groovebox_engine::deck::deck;
use groovebox_player::{
    choose::Switches,
    dj::{self, Ask, Desk, Now},
    finder::Finder,
    library::{Added, Library, List, Progress, SongRow},
    sound, visuals, News, Tell,
};
use media::MediaKeys;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{path::BaseDirectory, AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};

struct App {
    library: Arc<Library>,
    desk: Desk,
    finder: Finder,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
struct Sound {
    volume: f32,
    muted: bool,
    eq: [f32; 5],
}

impl Default for Sound {
    fn default() -> Self {
        Self { volume: 0.8, muted: false, eq: [0.0; 5] }
    }
}

impl Sound {
    fn apply(&self, desk: &Desk) {
        // The ear hears loudness in steps, so this makes the slider feel even.
        let volume = if self.muted { 0.0 } else { self.volume.clamp(0.0, 1.0).powi(2) };
        desk.controls.set_volume(volume);
        desk.controls.set_eq(self.eq);
    }
}

/// Everything the screen needs when it opens.
#[derive(Serialize)]
struct Everything {
    songs: Vec<SongRow>,
    lists: Vec<List>,
    now: Now,
    switches: Switches,
    sound: Sound,
    /// Which list was showing and how it was sorted.
    view: Value,
    progress: Progress,
}

type Reply<T> = Result<T, String>;

fn plain_words<T>(result: anyhow::Result<T>) -> Reply<T> {
    result.map_err(|e| format!("{e:#}"))
}

#[tauri::command(async)]
fn everything(app: State<App>) -> Reply<Everything> {
    let library = &app.library;
    plain_words((|| {
        Ok(Everything {
            songs: library.songs()?,
            lists: library.lists()?,
            now: app.desk.now.lock().unwrap().clone(),
            switches: library.setting("switches"),
            sound: library.setting("sound"),
            view: library.setting("view"),
            progress: library.progress()?,
        })
    })())
}

#[tauri::command(async)]
fn add_songs(app: State<App>, handle: AppHandle, paths: Vec<PathBuf>) -> Reply<Added> {
    let added = plain_words(app.library.add(&paths))?;
    app.finder.wake();
    let _ = handle.emit("library", ());
    Ok(added)
}

#[tauri::command(async)]
fn remove_songs(app: State<App>, handle: AppHandle, songs: Vec<i64>) -> Reply<()> {
    plain_words(app.library.remove(&songs))?;
    app.desk.ask(Ask::Removed(songs));
    let _ = handle.emit("library", ());
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "do")]
enum ListChange {
    New { name: String, songs: Vec<i64> },
    Rename { list: i64, name: String },
    Delete { list: i64 },
    Add { list: i64, songs: Vec<i64> },
    Remove { list: i64, songs: Vec<i64> },
}

/// Changes the user's lists, and returns them all.
#[tauri::command(async)]
fn change_list(app: State<App>, change: ListChange) -> Reply<Vec<List>> {
    let library = &app.library;
    plain_words((|| {
        match change {
            ListChange::New { name, songs } => library.add_to_list(library.new_list(&name)?, &songs)?,
            ListChange::Rename { list, name } => library.rename_list(list, &name)?,
            ListChange::Delete { list } => library.delete_list(list)?,
            ListChange::Add { list, songs } => library.add_to_list(list, &songs)?,
            ListChange::Remove { list, songs } => library.remove_from_list(list, &songs)?,
        }
        library.lists()
    })())
}

#[tauri::command(async)]
fn fix_beat(app: State<App>, handle: AppHandle, song: i64, nudge: f64, bar_shift: usize) -> Reply<()> {
    plain_words(app.library.fix_beat(song, nudge, bar_shift))?;
    app.desk.ask(Ask::Refresh(song));
    let _ = handle.emit("songs", plain_words(app.library.some_songs(&[song]))?);
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "do")]
enum Press {
    Play { song: i64 },
    Toggle,
    Skip,
    MixNow,
    Seek { number: u32, seconds: f64 },
    Queue { songs: Vec<i64>, next: bool },
    Move { entry: u64, to: usize },
    Unqueue { entry: u64 },
    ClearQueue,
    Order { songs: Vec<i64> },
}

#[tauri::command]
fn press(app: State<App>, press: Press) {
    app.desk.ask(match press {
        Press::Play { song } => Ask::Play(song),
        Press::Toggle => Ask::Toggle,
        Press::Skip => Ask::Skip,
        Press::MixNow => Ask::MixNow,
        Press::Seek { number, seconds } => Ask::Seek { number, seconds },
        Press::Queue { songs, next } => Ask::Queue { songs, next },
        Press::Move { entry, to } => Ask::Move { entry, to },
        Press::Unqueue { entry } => Ask::Unqueue(entry),
        Press::ClearQueue => Ask::ClearQueue,
        Press::Order { songs } => Ask::Order(songs),
    });
}

/// The timeline that's playing, and how many seconds into it things are.
#[tauri::command]
fn position(app: State<App>) -> (u32, f64) {
    app.desk.position()
}

/// The sound that's playing, for the visuals to draw.
#[tauri::command]
fn heard(app: State<App>) -> tauri::ipc::Response {
    tauri::ipc::Response::new(app.desk.controls.heard())
}

/// Adds places to look for the user's own Milkdrop files, and returns all the files.
#[tauri::command(async)]
fn visuals(app: State<App>, add: Vec<PathBuf>) -> Reply<Vec<PathBuf>> {
    let mut places: Vec<PathBuf> = app.library.setting("visuals");
    if !add.is_empty() {
        // Places with nothing in them aren't worth remembering.
        places.extend(add.into_iter().filter(|p| !visuals::files(std::slice::from_ref(p)).is_empty()));
        plain_words(app.library.save_setting("visuals", &places))?;
    }
    Ok(visuals::files(&places))
}

#[tauri::command(async)]
fn forget_visuals(app: State<App>) -> Reply<()> {
    plain_words(app.library.save_setting("visuals", &Vec::<PathBuf>::new()))
}

#[tauri::command(async)]
fn visual(path: PathBuf) -> Reply<String> {
    plain_words(visuals::read(&path))
}

#[tauri::command]
fn set_switches(app: State<App>, switches: Switches) {
    app.desk.ask(Ask::Switches(switches));
}

#[tauri::command]
fn set_sound(app: State<App>, sound: Sound) -> Reply<()> {
    sound.apply(&app.desk);
    plain_words(app.library.save_setting("sound", &sound))
}

#[tauri::command]
fn save_view(app: State<App>, view: Value) -> Reply<()> {
    plain_words(app.library.save_setting("view", &view))
}

/// Windows gives resource paths a `\\?\` prefix that some libraries can't open.
fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
}

/// Opens the library. If the file is damaged it's kept aside and a new one started, as
/// songs can be added again but an app that won't open can't be fixed.
fn open_library(folder: &Path) -> anyhow::Result<Library> {
    std::fs::create_dir_all(folder).context("The song library couldn't be created")?;
    let file = folder.join("library.db");
    Library::open(&file).or_else(|_| {
        std::fs::rename(&file, folder.join("library-damaged.db"))?;
        Library::open(&file)
    })
}

fn set_up(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    let library = Arc::new(open_library(&plain(&app.path().app_local_data_dir()?))?);
    let models = plain(&app.path().resolve("models", BaseDirectory::Resource)?);
    let (deck, controls, commands, returned) = deck();

    let keys: Arc<Mutex<Option<MediaKeys>>> = Arc::default();
    let now: Arc<Mutex<Option<Arc<Mutex<Now>>>>> = Arc::default();
    let tell: Tell = {
        let (library, keys, now) = (library.clone(), keys.clone(), now.clone());
        Arc::new(move |news| {
            let sent = match news {
                News::Now => {
                    let Some(now) = now.lock().unwrap().as_ref().map(|n| n.lock().unwrap().clone()) else { return };
                    if let Some(keys) = keys.lock().unwrap().as_ref() {
                        let _ = keys.show(&now);
                    }
                    handle.emit("now", now)
                }
                News::Songs(ids) => handle.emit("songs", library.some_songs(&ids).unwrap_or_default()),
                News::Library => handle.emit("library", ()),
                News::Beats { progress, finding } => handle.emit("beats", json!({ "progress": progress, "finding": finding })),
                News::Notice(text) => handle.emit("notice", text),
            };
            drop(sent); // the window may be closing
        })
    };

    let desk = dj::start(library.clone(), controls.clone(), commands, returned, tell.clone());
    *now.lock().unwrap() = Some(desk.now.clone());
    library.setting::<Sound>("sound").apply(&desk);
    let for_sound = desk.clone();
    sound::start(deck, controls, move |problem| for_sound.ask(Ask::SoundFailed(problem)));
    let finder = Finder::start(library.clone(), desk.clone(), models, tell);
    #[cfg(windows)]
    if let Some(window) = app.get_webview_window("main") {
        // The player is still fine without the keys.
        *keys.lock().unwrap() = MediaKeys::new(window.hwnd()?, desk.clone()).ok();
    }
    app.manage(App { library, desk, finder });
    Ok(())
}

fn main() {
    // More threads than this hardly speed up finding beats, and slow everything else down.
    let cores = std::thread::available_parallelism().map_or(2, |n| n.get());
    std::env::set_var("RTEN_NUM_THREADS", (cores / 4).clamp(1, 4).to_string());

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            // Opening the app twice brings the first one forward.
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(set_up)
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                let _ = window.hide(); // closing takes a moment to tidy up
            }
        })
        .invoke_handler(tauri::generate_handler![
            everything, add_songs, remove_songs, change_list, fix_beat, press, position, set_switches, set_sound,
            save_view, heard, visuals, forget_visuals, visual
        ])
        .build(tauri::generate_context!())
        .expect("the app window couldn't open")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(app) = app.try_state::<App>() {
                    app.desk.ask(Ask::Pause); // saves the place in the song
                    app.finder.stop();
                    std::thread::sleep(std::time::Duration::from_millis(60));
                }
            }
        });
}
