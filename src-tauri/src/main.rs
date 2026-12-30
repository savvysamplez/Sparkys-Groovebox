// Stops Windows opening a console window behind the app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod fingers;
mod media;
mod outside;

use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    process::ExitCode,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

use anyhow::Context;
use groovebox_engine::{
    deck::deck,
    eq::{FEW, MANY},
    snippet::Edit,
};
use groovebox_player::{
    cable::{self, Cable},
    choose::Switches,
    copies::Copy,
    dj::{self, Ask, Desk, Now},
    files,
    finder::{Finder, State as Finding},
    inserts::{self, Knobs, Setting, Shown, Shows, Wanted},
    library::{Added, Library, List, SongRow, Swap},
    moves::Moves,
    sampler::{Pads, Rhythm, Sampler, Samples, Taken, PADS},
    rack::{self, Rack, Turn},
    sound,
    studio::{self, Finish, Plan, Studio},
    visuals::{self, Made},
    News, Tell,
};
use fingers::Fingers;
use media::MediaKeys;
use outside::{Outside, Playing};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{
    path::BaseDirectory, webview::NewWindowResponse, AppHandle, Emitter, Manager, Monitor, RunEvent, State, Url, WebviewUrl, WebviewWindow, WindowEvent,
};

struct App {
    /// Where the user's own visuals are saved.
    my_visuals: PathBuf,
    /// Where the user's own themes are saved.
    my_themes: PathBuf,
    my_racks: PathBuf,
    library: Arc<Library>,
    desk: Desk,
    finder: Finder,
    outside: Outside,
    cable: Cable,
    rack: Rack,
    sampler: Sampler,
    studio: Studio,
    keys: Arc<Mutex<Option<MediaKeys>>>,
    /// For playing notes while a plugin's window is in front.
    fingers: Fingers,
    /// How the sound comes out.
    output: Arc<Mutex<sound::Output>>,
    /// When closing was last asked about, and whether to go ahead without asking.
    asked: Mutex<Option<Instant>>,
    sure: AtomicBool,
    /// The site that's open in the online window.
    site: Mutex<String>,
    /// Whether the visual creator is filling the player's window.
    creating: AtomicBool,
    /// What each area was in the middle of, for whichever window shows it next.
    shelf: Mutex<HashMap<String, Value>>,
    /// The windows that are showing something that plays samples.
    sampling: Mutex<HashSet<String>>,
    /// Held while the view is changed, as several windows can change it.
    viewing: Mutex<()>,
    /// Which screen each window is on, and how big it was on the others.
    placing: Mutex<HashMap<String, Placing>>,
}

/// What's known of a window's place, for when it's moved to another screen.
#[derive(Default)]
struct Placing {
    screen: Option<String>,
    /// How much of the screen it takes up, across and down.
    share: (f64, f64),
    /// Where it was just put, until it's certain that it went there.
    put: Option<Putting>,
    /// When it last moved or changed size.
    last: Option<Instant>,
    /// Something is waiting for it to be let go of.
    waiting: bool,
}

/// Where a window should end up, by its outside edges.
#[derive(Clone, Copy)]
struct Putting {
    at: (i32, i32),
    size: (u32, u32),
    since: Instant,
    /// How many more times to try.
    tries: u8,
}

/// The areas that can have a window of their own, with what to call it, how big it is at first, and
/// the smallest it can be. Each has `pops` in `layouts.ts`, and is in `capabilities/areas.json`.
const AREAS: [(&str, &str, (f64, f64), (f64, f64)); 9] = [
    ("sampler", "Sampler", (1180.0, 860.0), (900.0, 520.0)),
    ("studio", "Studio", (1180.0, 760.0), (900.0, 480.0)),
    ("mixer", "Mixer", (1180.0, 420.0), (420.0, 300.0)),
    ("transport", "Transport", (760.0, 64.0), (420.0, 56.0)),
    ("master", "Master", (260.0, 420.0), (200.0, 300.0)),
    ("inserts", "Rack", (980.0, 360.0), (280.0, 240.0)),
    ("bands", "Equaliser", (1000.0, 480.0), (640.0, 360.0)),
    ("effects", "Effects", (1000.0, 720.0), (700.0, 440.0)),
    ("queue", "Queue", (440.0, 760.0), (320.0, 460.0)),
];

/// The studio's panels, which can't do anything without it.
const PANELS: [&str; 4] = ["mixer", "transport", "master", "inserts"];

fn is_area(label: &str) -> bool {
    AREAS.iter().any(|(area, ..)| *area == label)
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(default)] // settings from before the eighteen bands don't have them
struct Sound {
    volume: f32,
    muted: bool,
    eq: [f32; FEW],
    bands: [f32; MANY],
    /// The eighteen bands are in use, and the five rest.
    many: bool,
}

impl Default for Sound {
    fn default() -> Self {
        Self { volume: 0.8, muted: false, eq: [0.0; FEW], bands: [0.0; MANY], many: false }
    }
}

impl Sound {
    /// `most` is what the top of the slider gives, from 0 to 1.
    fn apply(&self, desk: &Desk, most: f32) {
        // The ear hears loudness in steps, so this makes the slider feel even.
        let volume = if self.muted { 0.0 } else { (self.volume.clamp(0.0, 1.0) * most.clamp(0.0, 1.0)).powi(2) };
        desk.controls.set_volume(volume);
        desk.controls.set_eq(&self.eq, self.many.then_some(&self.bands));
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
    progress: Finding,
    outside: Playing,
    cable: cable::Shown,
    effects: rack::Shown,
    /// The areas that have a window of their own now, and the visuals if they're open.
    open: Vec<String>,
}

type Reply<T> = Result<T, String>;

fn plain_words<T>(result: anyhow::Result<T>) -> Reply<T> {
    result.map_err(|e| format!("{e:#}"))
}

#[tauri::command(async)]
fn everything(app: State<App>, handle: AppHandle) -> Reply<Everything> {
    let library = &app.library;
    plain_words((|| {
        Ok(Everything {
            songs: library.songs()?,
            lists: library.lists()?,
            now: app.desk.now.lock().unwrap().clone(),
            switches: library.setting("switches"),
            sound: library.setting("sound"),
            view: library.setting("view"),
            progress: app.finder.state()?,
            outside: app.outside.playing(),
            cable: app.cable.shown(),
            effects: app.rack.shown(),
            open: open_areas(&handle),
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
    app.finder.forget(&songs);
    app.desk.ask(Ask::Removed(songs));
    let _ = handle.emit("library", ());
    Ok(())
}

/// Songs that are in the library more than once, or only the ones like these if there are any.
#[tauri::command(async)]
fn copies(app: State<App>, songs: Vec<i64>) -> Reply<Vec<Vec<Copy>>> {
    plain_words(app.library.copies(&songs))
}

/// Takes out copies, and gives their places in lists to the ones that are kept.
#[tauri::command(async)]
fn remove_copies(app: State<App>, handle: AppHandle, swaps: Vec<Swap>) -> Reply<usize> {
    let gone = plain_words(app.library.remove_copies(&swaps))?;
    let count = gone.len();
    app.finder.forget(&gone);
    app.desk.ask(Ask::Removed(gone));
    let _ = handle.emit("library", ());
    Ok(count)
}

/// Finds the beats of these songs before any others.
#[tauri::command(async)]
fn find_beats(app: State<App>, songs: Vec<i64>) -> Reply<()> {
    plain_words(app.finder.ask(&songs))
}

/// Stops finding beats by itself, or carries on.
#[tauri::command(async)]
fn pause_beats(app: State<App>, paused: bool) -> Reply<()> {
    plain_words(app.finder.pause(paused))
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
fn change_list(app: State<App>, handle: AppHandle, change: ListChange) -> Reply<Vec<List>> {
    let library = &app.library;
    let lists = plain_words((|| {
        match change {
            ListChange::New { name, songs } => library.add_to_list(library.new_list(&name)?, &songs)?,
            ListChange::Rename { list, name } => library.rename_list(list, &name)?,
            ListChange::Delete { list } => library.delete_list(list)?,
            ListChange::Add { list, songs } => library.add_to_list(list, &songs)?,
            ListChange::Remove { list, songs } => library.remove_from_list(list, &songs)?,
        }
        library.lists()
    })())?;
    let _ = handle.emit("lists", &lists);
    Ok(lists)
}

#[tauri::command(async)]
fn fix_beat(app: State<App>, handle: AppHandle, song: i64, nudge: f64, bar_shift: usize) -> Reply<()> {
    plain_words(app.library.fix_beat(song, nudge, bar_shift))?;
    app.desk.ask(Ask::Refresh(song));
    let _ = handle.emit("songs", plain_words(app.library.some_songs(&[song]))?);
    Ok(())
}

/// Marks where a song comes in and goes out when it's mixed.
#[tauri::command(async)]
fn mark_mix(app: State<App>, handle: AppHandle, song: i64, comes_in: Option<f64>, goes_out: Option<f64>) -> Reply<()> {
    plain_words(app.library.set_mix_points(song, comes_in, goes_out))?;
    app.desk.ask(Ask::Marked(song));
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
    Fade { current: i64, next: i64, start: f64, length: Option<f64> },
    AutoFade,
    Seek { number: u32, seconds: f64 },
    Queue { songs: Vec<i64>, next: bool },
    Move { entry: u64, to: usize },
    Unqueue { entry: u64 },
    ClearQueue,
    Order { songs: Vec<i64> },
}

#[tauri::command]
fn press(app: State<App>, press: Press) {
    // A song started here takes over from whatever was being listened to.
    if let Press::Play { .. } = press {
        app.outside.stop(true);
    }
    app.desk.ask(match press {
        Press::Play { song } => Ask::Play(song),
        Press::Toggle => Ask::Toggle,
        Press::Skip => Ask::Skip,
        Press::MixNow => Ask::MixNow,
        Press::Fade { current, next, start, length } => Ask::Fade { current, next, start, length },
        Press::AutoFade => Ask::AutoFade,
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
    tauri::ipc::Response::new(if app.outside.is_on() { app.outside.heard() } else { app.desk.controls.heard() })
}

impl App {
    /// Stops the player's own song, and listens to whatever else is playing on this PC.
    fn listen(&self) {
        self.desk.ask(Ask::Pause);
        self.outside.listen();
        if let Some(keys) = self.keys.lock().unwrap().as_ref() {
            keys.hide();
        }
    }

    /// Whether a window is showing something that plays samples. Any one of them is enough.
    fn ready(&self, window: &str, on: bool) {
        let mut sampling = self.sampling.lock().unwrap();
        if on {
            sampling.insert(window.into());
        } else {
            sampling.remove(window);
        }
        self.desk.controls.ready.store(!sampling.is_empty(), Relaxed);
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum OutsidePress {
    Listen,
    Stop,
    Toggle,
    Skip,
}

/// For music that's playing outside the player.
#[tauri::command]
fn outside(app: State<App>, press: OutsidePress) {
    match press {
        OutsidePress::Listen => app.listen(),
        OutsidePress::Stop => app.outside.stop(false),
        OutsidePress::Toggle => app.outside.toggle(),
        OutsidePress::Skip => app.outside.skip(),
    }
}

/// Turns the cable on or off, or says whether one app comes through it.
#[tauri::command(async)]
fn set_cable(state: State<App>, on: Option<bool>, app: Option<String>, through: bool) -> Reply<()> {
    let mut choice: cable::Choice = state.library.setting("cable");
    if let Some(on) = on {
        choice.on = on;
        choice.used |= on;
    }
    if let Some(app) = app {
        choice.left_out.retain(|a| *a != app);
        if !through {
            choice.left_out.push(app);
        }
    }
    // Saved first, as a later start has to know that it's been used.
    plain_words(state.library.save_setting("cable", &choice))?;
    state.cable.set(choice);
    Ok(())
}

/// Something for the user's plugins. It doesn't wait, as they can take a while.
#[tauri::command]
fn effects(app: State<App>, turn: Turn) {
    app.rack.turn(turn);
}

/// Opens a music site and listens to it, in a window of the player's or the user's own browser.
/// Sites can't use any of the player's commands, and what they remember, such as who's
/// signed in, is kept apart from the player.
#[tauri::command(async)]
fn open_online(handle: AppHandle, app: State<App>, name: String, address: String, browser: bool) -> Reply<()> {
    plain_words((|| {
        let url: Url = address.parse().context("That isn't a web address")?;
        anyhow::ensure!(matches!(url.scheme(), "http" | "https"), "That isn't a web address");
        if browser {
            std::process::Command::new("rundll32.exe")
                .args(["url.dll,FileProtocolHandler", url.as_str()])
                .spawn()
                .context("Your web browser couldn't be opened")?;
        } else {
            // Held until the window is showing it, so two quick clicks can't get out of step.
            let mut site = app.site.lock().unwrap();
            let old = std::mem::replace(&mut *site, url.to_string());
            if let (Some(window), true) = (handle.get_webview_window("online"), old != url.as_str()) {
                window.navigate(url.clone())?;
                window.set_title(&site_title(&name))?;
            }
            let kept = online_folder(&handle)?;
            open_window(&handle, &app, "online", (1180.0, 760.0), (480.0, 360.0), WebviewUrl::External(url), Put::Back, |window| {
                for_site(window, &handle, kept).title(site_title(&name))
            })?;
        }
        app.listen();
        Ok(())
    })())
}

/// Sets up a window for a site, and any that it opens itself, as signing in often does.
fn for_site<'a>(window: WindowBuilder<'a>, handle: &AppHandle, kept: PathBuf) -> WindowBuilder<'a> {
    static OPENED: AtomicUsize = AtomicUsize::new(0);
    let (handle, for_more) = (handle.clone(), kept.clone());
    window
        .data_directory(kept)
        .zoom_hotkeys_enabled(true)
        .disable_drag_drop_handler()
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&site_title(&title));
        })
        .on_new_window(move |_, features| {
            let label = format!("online-{}", OPENED.fetch_add(1, Relaxed));
            let blank = WebviewUrl::External("about:blank".parse().expect("it's an address"));
            let window = WindowBuilder::new(&handle, label, blank).title("Sparkys Groovebox").inner_size(1000.0, 700.0);
            match for_site(window, &handle, for_more.clone()).window_features(features).build() {
                Ok(window) => NewWindowResponse::Create { window },
                Err(_) => NewWindowResponse::Deny,
            }
        })
}

fn site_title(name: &str) -> String {
    format!("{name} – Sparkys Groovebox")
}

/// Where the sites keep things on this PC, such as who's signed in. Nothing else goes in it.
fn online_folder(handle: &AppHandle) -> anyhow::Result<PathBuf> {
    Ok(plain(&handle.path().app_local_data_dir()?).join("Online"))
}

/// Signs out of every site, by deleting all they've kept on this PC.
#[tauri::command(async)]
fn forget_online(handle: AppHandle, app: State<App>) -> Reply<()> {
    plain_words((|| {
        let _site = app.site.lock().unwrap();
        for (_, window) in handle.webview_windows().iter().filter(|(label, _)| label.starts_with("online")) {
            window.close()?;
        }
        let folder = online_folder(&handle)?;
        // The window takes a moment to let go of its files.
        for _ in 0..40 {
            if !folder.exists() || std::fs::remove_dir_all(&folder).is_ok() {
                return Ok(());
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        anyhow::bail!("Some sites may still be signed in. Close the Groovebox, open it, and try again")
    })())
}

#[derive(Serialize)]
struct MyVisuals {
    /// The files in places the user added.
    added: Vec<PathBuf>,
    /// The ones in the My Visuals folder.
    made: Vec<Made>,
}

/// Adds places to look for the user's own Milkdrop files, and returns everything of theirs.
#[tauri::command(async)]
fn visuals(app: State<App>, add: Vec<PathBuf>) -> Reply<MyVisuals> {
    let mut places: Vec<PathBuf> = app.library.setting("visuals");
    if !add.is_empty() {
        // Places with nothing in them aren't worth remembering.
        places.extend(add.into_iter().filter(|p| !visuals::find(std::slice::from_ref(p)).is_empty()));
        plain_words(app.library.save_setting("visuals", &places))?;
    }
    let mut added = visuals::find(&places);
    added.retain(|p| !p.starts_with(&app.my_visuals)); // it may be inside a place they added
    Ok(MyVisuals { added, made: visuals::made(&app.my_visuals) })
}

#[tauri::command(async)]
fn forget_visuals(app: State<App>) -> Reply<()> {
    plain_words(app.library.save_setting("visuals", &Vec::<PathBuf>::new()))
}

#[tauri::command(async)]
fn visual(path: PathBuf) -> Reply<String> {
    plain_words(visuals::read(&path))
}

/// Saves a visual, in place of an old one if there is one, and returns where it went.
#[tauri::command(async)]
fn save_visual(app: State<App>, category: String, name: String, text: String, old: Option<PathBuf>) -> Reply<PathBuf> {
    plain_words(visuals::save(&app.my_visuals, &category, &name, &text, old.as_deref()))
}

#[tauri::command(async)]
fn delete_visual(app: State<App>, path: PathBuf) -> Reply<()> {
    plain_words(visuals::delete(&app.my_visuals, &path))
}

/// Reads a picture from anywhere on the PC, for a visual.
#[tauri::command(async)]
fn open_picture(path: PathBuf) -> Reply<tauri::ipc::Response> {
    plain_words(visuals::open_picture(&path).map(tauri::ipc::Response::new))
}

/// Reads a picture that's kept with the user's visuals.
#[tauri::command(async)]
fn picture(app: State<App>, name: String) -> Reply<tauri::ipc::Response> {
    plain_words(visuals::picture(&app.my_visuals, &name).map(tauri::ipc::Response::new))
}

/// Keeps a picture with the user's visuals. It comes as it is, with its name alongside.
#[tauri::command(async)]
fn save_picture(app: State<App>, request: tauri::ipc::Request) -> Reply<()> {
    let name = request.headers().get("name").and_then(|n| n.to_str().ok()).unwrap_or_default();
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err("The picture couldn't be saved".into());
    };
    plain_words(visuals::save_picture(&app.my_visuals, name, png))
}

type WindowBuilder<'a> = tauri::WebviewWindowBuilder<'a, tauri::Wry, AppHandle>;

/// Where the visuals' window was, in the screen's own dots: left, top, width and height.
type Place = Option<(i32, i32, u32, u32)>;

/// Where to put a window that's opening.
#[derive(Clone, Copy, PartialEq)]
enum Put {
    /// Where it was, but not filling the screen.
    Back,
    /// Just as it was.
    AsLeft,
    /// The same, but on a screen that the others aren't on if there is one, and filling it.
    Spread,
}

/// The visuals have a window of their own, which can go on a TV.
#[tauri::command(async)]
fn open_visuals(handle: AppHandle, app: State<App>, spread: bool) -> Reply<()> {
    let put = if spread { Put::Spread } else { Put::Back };
    plain_words(open_window(&handle, &app, "visuals", (1120.0, 630.0), (640.0, 360.0), WebviewUrl::default(), put, |w| w))?;
    tell_open(&handle, None);
    Ok(())
}

/// Gives an area a window of its own, or brings that forward. With `front` it stays in front of the main one,
/// and is minimised along with it.
#[tauri::command(async)]
fn open_area(handle: AppHandle, app: State<App>, area: String, spread: bool, front: bool) -> Reply<()> {
    plain_words((|| {
        let (label, name, size, smallest) = *AREAS.iter().find(|(a, ..)| *a == area).context("That can't have a window of its own")?;
        let put = if spread { Put::Spread } else { Put::AsLeft };
        let owner = if front { handle.get_webview_window("main") } else { None };
        let new = handle.get_webview_window(label).is_none();
        open_window(&handle, &app, label, size, smallest, WebviewUrl::default(), put, |w| in_front_of(w.title(site_title(name)), owner))?;
        if label == "studio" && new {
            let with: serde_json::Value = app.library.setting("studioPanels");
            for (label, name, size, smallest) in AREAS.iter().filter(|(a, ..)| PANELS.contains(a) && with.as_array().is_some_and(|w| w.iter().any(|p| p == a))) {
                open_window(&handle, &app, label, *size, *smallest, WebviewUrl::default(), Put::AsLeft, |w| w.title(site_title(name)))?;
            }
        }
        Ok(())
    })())?;
    tell_open(&handle, None);
    Ok(())
}

#[cfg(windows)]
fn in_front_of<'a>(window: WindowBuilder<'a>, owner: Option<WebviewWindow>) -> WindowBuilder<'a> {
    match owner.and_then(|owner| owner.hwnd().ok()) {
        Some(owner) => window.owner_raw(owner),
        None => window,
    }
}

#[cfg(not(windows))]
fn in_front_of<'a>(window: WindowBuilder<'a>, _: Option<WebviewWindow>) -> WindowBuilder<'a> {
    window
}

fn open_areas(handle: &AppHandle) -> Vec<String> {
    handle.webview_windows().into_keys().filter(|label| is_area(label) || label == "visuals").collect()
}

/// Tells every window which areas have one of their own. `gone` is one that's closing.
fn tell_open(handle: &AppHandle, gone: Option<&str>) {
    let mut open = open_areas(handle);
    open.retain(|label| Some(label.as_str()) != gone);
    let _ = handle.emit("open-areas", open);
}

/// Keeps what an area is in the middle of, for the next window that shows it. It isn't saved.
#[tauri::command]
fn shelve(app: State<App>, area: String, value: Value) {
    app.shelf.lock().unwrap().insert(area, value);
}

#[tauri::command]
fn shelved(app: State<App>, area: String) -> Value {
    app.shelf.lock().unwrap().get(&area).cloned().unwrap_or_default()
}

/// Something is being dragged outside the window it came from. Every window hears which of them it's
/// over, if any, and where. The places are in the screen's own dots, from that window's corner.
#[tauri::command]
fn carry(window: WebviewWindow, what: Value, drop: bool) -> Reply<()> {
    plain_words((|| {
        let (to, x, y) = match under_mouse(&window)? {
            Some((label, x, y)) => (Some(label), x, y),
            None => (None, 0.0, 0.0),
        };
        window.emit("carried", json!({ "to": to, "x": x, "y": y, "what": what, "drop": drop }))?;
        Ok(())
    })())
}

/// Which other window of the player's the mouse is over, and where in it.
#[cfg(windows)]
fn under_mouse(window: &WebviewWindow) -> anyhow::Result<Option<(String, f64, f64)>> {
    use windows::Win32::{
        Foundation::POINT,
        UI::WindowsAndMessaging::{GetAncestor, WindowFromPoint, GA_ROOT},
    };
    let at = window.cursor_position()?;
    // Asking Windows allows for other apps' windows that are in front.
    // SAFETY: these only look, and give back nothing if there's no window there.
    let top = unsafe { GetAncestor(WindowFromPoint(POINT { x: at.x as i32, y: at.y as i32 }), GA_ROOT) };
    for (label, other) in window.webview_windows() {
        if label != window.label() && (label == "main" || is_area(&label)) && other.hwnd()?.0 == top.0 {
            let corner = other.inner_position()?;
            return Ok(Some((label, at.x - corner.x as f64, at.y - corner.y as f64)));
        }
    }
    Ok(None)
}

#[cfg(not(windows))]
fn under_mouse(_: &WebviewWindow) -> anyhow::Result<Option<(String, f64, f64)>> {
    Ok(None)
}

/// The maths can have one too, to be beside the picture it makes.
#[tauri::command(async)]
fn open_maths(handle: AppHandle, app: State<App>) -> Reply<()> {
    plain_words(open_window(&handle, &app, "maths", (960.0, 640.0), (560.0, 380.0), WebviewUrl::default(), Put::Back, |w| w))
}

/// Opens a window where it was last time. If it's open already, it's brought forward.
/// `dress` can change it before it's made.
#[allow(clippy::too_many_arguments)]
fn open_window(
    handle: &AppHandle,
    app: &App,
    label: &str,
    size: (f64, f64),
    smallest: (f64, f64),
    page: WebviewUrl,
    put: Put,
    dress: impl FnOnce(WindowBuilder) -> WindowBuilder,
) -> anyhow::Result<()> {
    if let Some(window) = handle.get_webview_window(label) {
        window.unminimize()?;
        window.set_focus()?;
        return Ok(());
    }
    // Windows needs both windows to be set up the same way, so this starts from the player's.
    let mut like = handle.config().app.windows.first().cloned().unwrap_or_default();
    like.label = label.into();
    like.url = page;
    like.title = format!("Sparkys Groovebox {label}");
    (like.width, like.height) = size;
    (like.min_width, like.min_height) = (Some(smallest.0), Some(smallest.1));
    (like.visible, like.center) = (false, true);
    // Every page of ours has its own buttons, in `WindowBar.tsx`. Music sites need the bar from Windows.
    like.decorations = label.starts_with("online");
    let window = dress(WindowBuilder::from_config(handle, &like)?).build()?;
    let screens = window.available_monitors()?;
    let on = |(x, y, width, _): (i32, i32, u32, u32)| {
        let (x_mid, y_top) = (x + width as i32 / 2, y + 10);
        screens.iter().find(|m| {
            let (at, size) = (m.position(), m.size());
            (at.x..at.x + size.width as i32).contains(&x_mid) && (at.y..at.y + size.height as i32).contains(&y_top)
        })
    };
    // The TV it was on may not be plugged in any more.
    let place = app.library.setting::<Place>(&format!("{label}Place")).filter(|place| on(*place).is_some() && app.library.choice("windowPlaces", true));
    let mut filled = put != Put::Back && place.is_some() && app.library.setting::<bool>(&format!("{label}Filled"));
    let mut to = place;
    if put == Put::Spread {
        let others = handle.webview_windows().into_iter().filter(|(other, _)| other != label && !other.starts_with("online"));
        let taken: Vec<_> = others.filter_map(|(_, w)| Some(*w.current_monitor().ok()??.position())).collect();
        let free = |m: &Monitor| !taken.contains(m.position());
        // Where it was is best, unless it would cover the others and needn't.
        if !place.and_then(on).is_some_and(free) {
            if let Some(screen) = screens.iter().find(|m| free(m)) {
                (to, filled) = (Some(middle_of(screen)), true);
            }
        }
    }
    if let Some((x, y, width, height)) = to {
        window.set_position(tauri::PhysicalPosition::new(x, y))?;
        window.set_size(tauri::PhysicalSize::new(width, height))?;
    }
    window.show()?;
    if filled && label == "visuals" {
        window.set_fullscreen(true)?;
    } else if filled {
        window.maximize()?;
    }
    window.set_focus()?;
    Ok(())
}

/// A place in the middle of a screen, for a window that isn't filling it.
fn middle_of(screen: &Monitor) -> (i32, i32, u32, u32) {
    let (at, size) = (screen.position(), screen.size());
    let (width, height) = (size.width * 3 / 5, size.height * 3 / 5);
    (at.x + (size.width - width) as i32 / 2, at.y + (size.height - height) as i32 / 2, width, height)
}

/// A window moved or changed size. Once it's let go of, it's made to fit the screen it's on.
fn moved(window: &tauri::Window) {
    let Some(app) = window.try_state::<App>() else { return };
    if window.label().starts_with("online") {
        return;
    }
    let mut all = app.placing.lock().unwrap();
    let placing = all.entry(window.label().into()).or_default();
    placing.last = Some(Instant::now());
    if std::mem::replace(&mut placing.waiting, true) {
        return;
    }
    let window = window.clone();
    std::thread::spawn(move || {
        let (mut held, mut was_down) = (None, false);
        loop {
            std::thread::sleep(Duration::from_millis(10));
            let (down, at) = mouse();
            if down || was_down {
                held = at;
            }
            was_down = down;
            if down {
                continue;
            }
            let Some(app) = window.try_state::<App>() else { return };
            let mut all = app.placing.lock().unwrap();
            let Some(placing) = all.get_mut(window.label()) else { return }; // it has closed
            if placing.last.is_none_or(|last| last.elapsed() > Duration::from_millis(120)) {
                placing.waiting = false;
                break;
            }
        }
        let fitting = window.clone();
        let _ = window.run_on_main_thread(move || drop(fit(&fitting, held)));
    });
}

/// Whether a mouse button is down, and where the mouse is.
#[cfg(windows)]
fn mouse() -> (bool, Option<(i32, i32)>) {
    use windows::Win32::{
        Foundation::POINT,
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON},
            WindowsAndMessaging::GetCursorPos,
        },
    };
    let mut at = POINT::default();
    // SAFETY: these only look, and `at` is there to be written to.
    unsafe {
        // The buttons may be swapped round. The top bit, which makes it negative, means it's down now.
        let down = [VK_LBUTTON, VK_RBUTTON].iter().any(|key| GetAsyncKeyState(key.0 as i32) < 0);
        (down, GetCursorPos(&mut at).is_ok().then_some((at.x, at.y)))
    }
}

#[cfg(not(windows))]
fn mouse() -> (bool, Option<(i32, i32)>) {
    (false, None)
}

/// On another screen, a window takes up as much of it as it did of the last one. `held` is where the
/// mouse let go of it. On the same screen it's left as the user has it.
fn fit(window: &tauri::Window, held: Option<(i32, i32)>) -> anyhow::Result<()> {
    let Some(app) = window.try_state::<App>() else { return Ok(()) };
    if !window.is_visible()? || window.is_minimized()? || window.is_maximized()? || window.is_fullscreen()? {
        return Ok(());
    }
    let (outer, inner) = (window.outer_size()?, window.inner_size()?);
    let (corner, inside) = (window.outer_position()?, window.inner_position()?);
    let known = |change: &mut dyn FnMut(&mut Placing)| {
        app.placing.lock().unwrap().get_mut(window.label()).map(change);
    };

    // Windows changes its size again as it crosses to a screen with bigger or smaller writing, and that
    // can come after it was put there. So this looks whether it's right, and if not, does it again.
    let mut putting = None;
    known(&mut |placing| putting = placing.put.take());
    if let Some(put) = putting.filter(|put| held.is_none() && put.since.elapsed() < Duration::from_secs(2)) {
        let near = |a: i32, b: i32| (a - b).abs() <= 2;
        let right = near(outer.width as i32, put.size.0 as i32) && near(outer.height as i32, put.size.1 as i32) && near(corner.x, put.at.0) && near(corner.y, put.at.1);
        if !right && put.tries > 0 {
            known(&mut |placing| placing.put = Some(Putting { tries: put.tries - 1, ..put }));
            return put_window(window, put);
        }
    }

    // Held by its top row, or a picture that fills it, it belongs to the screen the mouse is on, even if more of it is on
    // another. The edges are for changing its size, which doesn't move it.
    let edge = (8.0 * window.scale_factor()?) as i32;
    let bottom = inside.y + inner.height as i32 - edge;
    let bar = held.filter(|(x, y)| (inside.x + edge..inside.x + inner.width as i32 - edge).contains(x) && (corner.y + edge..bottom).contains(y));
    let over = |(x, y): (i32, i32)| {
        window.available_monitors().ok()?.into_iter().find(|m| {
            let (at, size) = (m.position(), m.size());
            (at.x..at.x + size.width as i32).contains(&x) && (at.y..at.y + size.height as i32).contains(&y)
        })
    };
    let Some(screen) = bar.and_then(over).or(window.current_monitor()?) else { return Ok(()) };
    let name = screen.name().cloned().unwrap_or_else(|| format!("{:?}", screen.position()));
    let work = screen.work_area();
    let room = (work.size.width, work.size.height);
    let (left, top) = (work.position.x, work.position.y);
    let (right, bottom) = (left + room.0 as i32, top + room.1 as i32);
    // Windows may have given it half or a quarter of the screen, which is left alone.
    let sides = [(inside.x, left), (corner.y, top), (inside.x + inner.width as i32, right), (inside.y + inner.height as i32, bottom)];
    let snapped = sides.iter().filter(|(a, b)| (a - b).abs() <= 2).count() >= 2;

    let now = (outer.width as f64 / room.0 as f64, outer.height as f64 / room.1 as f64);
    let (mut before, mut share) = (None, now);
    known(&mut |placing| {
        before = placing.screen.replace(name.clone());
        if before.as_ref().is_some_and(|before| *before != name) && !snapped {
            share = placing.share;
        }
        placing.share = share;
    });
    let same = before.as_ref() == Some(&name);
    if same || snapped || (before.is_none() && window.label() == "main") {
        return Ok(());
    }
    // A small window on a TV would be tiny on a laptop, so it doesn't go below its usual size, or the
    // size it is now if that's less.
    let first = AREAS.iter().find(|(area, ..)| *area == window.label()).map(|(_, _, size, _)| *size);
    let usual = first.or(window.config().app.windows.first().map(|main| (main.width, main.height))).unwrap_or_default();
    let (was, scale) = (window.scale_factor()?, screen.scale_factor());
    let least = |now: u32, usual: f64| ((now as f64 / was).min(usual) * scale) as u32;
    let size = part_of(room, share, (least(outer.width, usual.0), least(outer.height, usual.1)));
    if size == (outer.width, outer.height) {
        return Ok(());
    }
    // The bar stays under the mouse.
    let x = bar.map_or(corner.x, |(x, _)| x - ((x - corner.x) as f64 * size.0 as f64 / outer.width as f64) as i32);
    let at = (x.min(right - size.0 as i32).max(left), corner.y.min(bottom - size.1 as i32).max(top));
    let put = Putting { at, size, since: Instant::now(), tries: 4 };
    known(&mut |placing| placing.put = Some(put));
    put_window(window, put)
}

fn put_window(window: &tauri::Window, Putting { at, size, .. }: Putting) -> anyhow::Result<()> {
    let at = tauri::PhysicalPosition::new(at.0, at.1);
    window.set_position(at)?;
    // What goes round it depends on the screen, so this is asked once it's there.
    let (outer, inner) = (window.outer_size()?, window.inner_size()?);
    let frame = (outer.width.saturating_sub(inner.width), outer.height.saturating_sub(inner.height));
    window.set_size(tauri::PhysicalSize::new(size.0.saturating_sub(frame.0), size.1.saturating_sub(frame.1)))?;
    window.set_position(at)?;
    Ok(())
}

/// The size that takes up a share of a screen, and never more than all of it. It's at least `least`, if
/// there's plenty of room for that.
fn part_of(room: (u32, u32), share: (f64, f64), least: (u32, u32)) -> (u32, u32) {
    let side = |room: u32, share: f64, least: u32| {
        let room = room as f64;
        (room * share).max((room * 0.9).min(least as f64)).min(room).round() as u32
    };
    (side(room.0, share.0, least.0), side(room.1, share.1, least.1))
}

/// Remembers where a window is, for next time.
fn keep_place(window: &tauri::Window) -> anyhow::Result<()> {
    let Some(app) = window.try_state::<App>() else { return Ok(()) };
    if window.is_minimized()? || window.label().starts_with("online-") {
        return Ok(());
    }
    let filled = window.is_fullscreen()? || window.is_maximized()?;
    let place: Place = if filled {
        // Its size says nothing, so when it's next made smaller it's in the middle of this screen.
        let Some(screen) = window.current_monitor()? else { return Ok(()) };
        Some(middle_of(&screen))
    } else {
        let (at, size) = (window.outer_position()?, window.inner_size()?);
        Some((at.x, at.y, size.width, size.height))
    };
    // The library can be busy, and the window mustn't wait for it.
    let (library, label) = (app.library.clone(), window.label().to_string());
    std::thread::spawn(move || {
        let _ = library.save_setting(&format!("{label}Place"), &place);
        let _ = library.save_setting(&format!("{label}Filled"), &filled);
    });
    Ok(())
}

/// Closing the window while the creator fills it goes back to the player, instead of closing everything.
#[tauri::command]
fn creating(app: State<App>, on: bool) {
    app.creating.store(on, Relaxed);
}

/// Shows the My Visuals folder in File Explorer.
#[tauri::command(async)]
fn open_my_visuals(app: State<App>) -> Reply<()> {
    plain_words(std::fs::create_dir_all(&app.my_visuals).map_err(Into::into).and_then(|_| explore(&app.my_visuals)))
}

/// A theme is a small text file that only the screen understands.
const THEME: &str = "groovetheme";
const THEME_SIZE: u64 = 50_000;

fn is_theme(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case(THEME))
}

fn read_theme(path: &Path) -> anyhow::Result<String> {
    anyhow::ensure!(is_theme(path), "That isn’t a Groovebox theme");
    anyhow::ensure!(std::fs::metadata(path).context("It couldn’t be opened")?.len() < THEME_SIZE, "It’s too big to be a theme");
    std::fs::read_to_string(path).context("It couldn’t be opened")
}

/// The user's own themes. Any that can't be read are left out.
#[tauri::command(async)]
fn themes(app: State<App>) -> Vec<Value> {
    let made = files::made(&app.my_themes, is_theme);
    made.into_iter().filter_map(|m| read_theme(&m.path).ok().map(|text| json!({ "path": m.path, "name": m.name, "text": text }))).collect()
}

#[tauri::command(async)]
fn save_theme(app: State<App>, name: String, text: String, old: Option<PathBuf>) -> Reply<PathBuf> {
    plain_words(files::keep(&app.my_themes, "Mine", &name, THEME, text.as_bytes(), old.as_deref().filter(|old| is_theme(old))))
}

/// Reads one from anywhere, such as one that somebody sent.
#[tauri::command(async)]
fn open_theme(path: PathBuf) -> Reply<String> {
    plain_words(read_theme(&path))
}

#[tauri::command(async)]
fn delete_theme(app: State<App>, path: PathBuf) -> Reply<()> {
    plain_words(if is_theme(&path) { files::delete(&app.my_themes, &path) } else { Err(anyhow::anyhow!("That isn’t a Groovebox theme")) })
}

/// Shows the My Themes folder in File Explorer.
#[tauri::command(async)]
fn open_my_themes(app: State<App>) -> Reply<()> {
    plain_words(std::fs::create_dir_all(&app.my_themes).map_err(Into::into).and_then(|_| explore(&app.my_themes)))
}

/// A rack from the studio, with everything its plugins are set to, which can be a lot.
const RACK: &str = "grooverack";
const RACK_SIZE: u64 = 64 << 20;

fn is_rack(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case(RACK))
}

/// The racks that the user has saved.
#[tauri::command(async)]
fn my_racks(app: State<App>) -> Vec<files::Made> {
    files::made(&app.my_racks, is_rack)
}

#[tauri::command(async)]
fn save_rack(app: State<App>, handle: AppHandle, name: String, text: String, old: Option<PathBuf>) -> Reply<PathBuf> {
    let saved = plain_words(files::keep(&app.my_racks, "Mine", &name, RACK, text.as_bytes(), old.as_deref().filter(|old| is_rack(old))));
    let _ = handle.emit("racks", ());
    saved
}

#[tauri::command(async)]
fn open_rack(path: PathBuf) -> Reply<String> {
    let read = || {
        anyhow::ensure!(is_rack(&path), "That isn’t a rack");
        anyhow::ensure!(std::fs::metadata(&path).context("It couldn’t be opened")?.len() < RACK_SIZE, "It’s too big to be a rack");
        std::fs::read_to_string(&path).context("It couldn’t be opened")
    };
    plain_words(read())
}

#[tauri::command(async)]
fn delete_rack(app: State<App>, handle: AppHandle, path: PathBuf) -> Reply<()> {
    let gone = plain_words(if is_rack(&path) { files::delete(&app.my_racks, &path) } else { Err(anyhow::anyhow!("That isn’t a rack")) });
    let _ = handle.emit("racks", ());
    gone
}

/// Shows the My Racks folder in File Explorer.
#[tauri::command(async)]
fn open_my_racks(app: State<App>) -> Reply<()> {
    plain_words(std::fs::create_dir_all(&app.my_racks).map_err(Into::into).and_then(|_| explore(&app.my_racks)))
}

fn explore(folder: &Path) -> anyhow::Result<()> {
    std::process::Command::new("explorer.exe").arg(folder).spawn().context("The folder couldn't be opened")?;
    Ok(())
}

/// A loaded song's loudness a hundred times a second. It's empty if the song isn't loaded.
#[tauri::command(async)]
fn fine_outline(app: State<App>, song: i64) -> tauri::ipc::Response {
    tauri::ipc::Response::new(app.desk.fine_outline(song).unwrap_or_default())
}

/// Takes hold of the last so many seconds that played.
/// Something for the decks that are worked by hand.
#[tauri::command]
fn booth(app: State<App>, press: dj::booth::Press) {
    app.desk.ask(Ask::Booth(press));
}

#[tauri::command]
fn booth_sides(app: State<App>) -> [dj::booth::SideNow; 2] {
    app.desk.sides()
}

/// How loud a loaded song's low, middle and high parts are, 150 times a second. Empty if it isn't loaded.
#[tauri::command(async)]
fn song_picture(app: State<App>, song: i64) -> tauri::ipc::Response {
    tauri::ipc::Response::new(app.desk.picture(song).unwrap_or_default())
}

#[tauri::command(async)]
fn grab(app: State<App>, seconds: usize) -> Reply<Taken> {
    plain_words(app.sampler.grab(seconds))
}

#[tauri::command(async)]
fn open_sample(app: State<App>, path: PathBuf) -> Reply<Taken> {
    plain_words(app.sampler.open(&path))
}

/// Opens a copy of a song in the sampler.
#[tauri::command(async)]
fn sample_song(app: State<App>, song: i64) -> Reply<Taken> {
    plain_words(app.library.known(song).and_then(|known| app.sampler.open_song(&known.path)))
}

/// Shows a song's file in File Explorer.
#[tauri::command(async)]
fn show_song(app: State<App>, song: i64) -> Reply<()> {
    plain_words((|| {
        let path = app.library.known(song)?.path;
        anyhow::ensure!(path.exists(), "The file isn't where it was");
        let mut explorer = std::process::Command::new("explorer.exe");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // It wants the quotes round the path only, which Rust's own would go round all of it.
            explorer.raw_arg(format!("/select,\"{}\"", path.to_string_lossy().replace('/', "\\")));
        }
        explorer.spawn().context("The folder couldn't be opened")?;
        Ok(())
    })())
}

#[tauri::command(async)]
fn sample_rhythm(app: State<App>, id: u32) -> Reply<Option<Rhythm>> {
    plain_words(app.sampler.rhythm(id))
}

/// The lowest and highest the sound goes in each of `count` columns.
#[tauri::command(async)]
fn sample_outline(app: State<App>, id: u32, from: f64, to: f64, count: usize) -> Reply<tauri::ipc::Response> {
    plain_words(app.sampler.outline(id, from, to, count).map(tauri::ipc::Response::new))
}

/// When to cut a part of it at the drum hits.
#[tauri::command(async)]
fn sample_hits(app: State<App>, id: u32, from: f64, to: f64, most: usize) -> Reply<Vec<f64>> {
    plain_words(app.sampler.hits(id, from, to, most))
}

/// What the user has chosen in Options for cutting, saving and new pads.
#[tauri::command]
fn sampler_rules(app: State<App>, rules: groovebox_player::sampler::Rules) {
    app.sampler.set_rules(rules);
}

#[tauri::command(async)]
fn listen_to_sample(app: State<App>, id: u32, edit: Edit, gain: f32, looped: bool, at: f64) -> Reply<()> {
    plain_words(app.sampler.listen(id, &edit, gain, looped, at))
}

#[tauri::command]
fn tune_sample(app: State<App>, gain: f32, looped: bool) {
    app.sampler.tune(gain, looped);
}

/// Stops the sample that's being listened to.
#[tauri::command]
fn stop_sample(app: State<App>) {
    app.sampler.stop_listening();
}

#[derive(Deserialize)]
struct Saving {
    id: u32,
    edit: Edit,
    /// When its beats are, as the user may have moved them.
    beats: Vec<f64>,
    gain: f32,
    looped: bool,
    category: String,
    name: String,
    old: Option<PathBuf>,
}

/// Tells every window that a sample was saved or deleted. The one it took the place of may have had another name.
fn tell_samples(handle: &AppHandle, path: &Path, old: Option<&Path>) {
    for path in [Some(path), old.filter(|old| *old != path)].into_iter().flatten() {
        let _ = handle.emit("samples", path);
    }
}

/// Saves a sample, in place of an old one if there is one, and returns where it went.
#[tauri::command(async)]
fn save_sample(app: State<App>, handle: AppHandle, saving: Saving) -> Reply<PathBuf> {
    let Saving { id, edit, beats, gain, looped, category, name, old } = saving;
    let path = plain_words(app.sampler.save(id, &edit, &beats, gain, looped, &category, &name, old.as_deref()))?;
    tell_samples(&handle, &path, old.as_deref());
    Ok(path)
}

#[tauri::command(async)]
fn delete_sample(app: State<App>, handle: AppHandle, path: PathBuf) -> Reply<()> {
    plain_words(app.sampler.delete(&path))?;
    tell_samples(&handle, &path, None);
    Ok(())
}

#[tauri::command(async)]
fn samples(app: State<App>) -> Samples {
    app.sampler.samples()
}

#[tauri::command(async)]
fn set_pads(app: State<App>, pads: Pads) -> Samples {
    app.sampler.set_pads(pads);
    app.sampler.samples()
}

/// Plays a pad, or stops one. With `stop` and no pad, everything stops.
#[tauri::command]
fn press_pad(app: State<App>, pad: Option<usize>, stop: bool) -> Option<u64> {
    match pad {
        Some(pad) if !stop => app.sampler.press(pad),
        _ => {
            app.sampler.stop(pad);
            None
        }
    }
}

/// A pad that stops when it's let go was let go of.
#[tauri::command]
fn release_pad(app: State<App>, pad: usize, press: u64) {
    app.sampler.release(pad, press);
}

#[tauri::command]
fn pad_places(app: State<App>) -> [f64; PADS + 1] {
    app.sampler.places()
}

/// The sampler is showing in this window, so the sound device is kept ready for a while.
#[tauri::command]
fn sampler_ready(window: WebviewWindow, app: State<App>, on: bool) {
    app.ready(window.label(), on);
}

/// Shows the My Samples folder in File Explorer.
#[tauri::command(async)]
fn open_my_samples(app: State<App>) -> Reply<()> {
    plain_words(app.sampler.folder().and_then(explore))
}

/// Plays a sample that was saved, to hear what it is.
#[tauri::command(async)]
fn hear_sample(app: State<App>, path: PathBuf) -> Reply<()> {
    plain_words(app.sampler.hear(&path))
}

/// What the studio was working on last, which is only for the screen to understand.
#[tauri::command(async)]
fn studio_last(app: State<App>) -> Value {
    app.library.setting("studio")
}

#[tauri::command(async)]
fn keep_studio(app: State<App>, piece: Value) -> Reply<()> {
    plain_words(app.library.save_setting("studio", &piece))
}

#[tauri::command(async)]
fn studio_sound(app: State<App>, path: PathBuf, cut: Option<studio::Cut>) -> Reply<studio::Sound> {
    plain_words(app.studio.sound(&path, cut.as_ref()))
}

#[tauri::command(async)]
fn set_studio(app: State<App>, plan: Plan) -> Reply<()> {
    plain_words(app.studio.set(&plan))
}

/// Plays the studio from a time in seconds, or stops it.
#[tauri::command]
fn play_studio(app: State<App>, at: Option<f64>) {
    match at {
        Some(at) => app.studio.play(at),
        None => app.studio.stop(),
    }
}

#[tauri::command]
fn studio_place(app: State<App>) -> f64 {
    app.studio.place()
}

/// How loud each part of the studio's mixer is.
#[tauri::command]
fn studio_meters(app: State<App>) -> studio::Meters {
    app.studio.meters()
}

/// Puts out the light that says the master was too loud.
#[tauri::command]
fn unclip_studio(app: State<App>) {
    app.studio.unclip();
}

/// The studio isn't showing any more.
#[tauri::command]
fn rest_studio(app: State<App>) {
    app.studio.rest();
}

#[tauri::command(async)]
fn grooves(app: State<App>) -> Vec<files::Made> {
    app.studio.made()
}

#[tauri::command(async)]
fn save_groove(app: State<App>, category: String, name: String, text: String, old: Option<PathBuf>) -> Reply<PathBuf> {
    plain_words(app.studio.save(&category, &name, &text, old.as_deref()))
}

/// Keeps a copy of what's being made, in case it's wanted later.
#[tauri::command(async)]
fn safe_groove(app: State<App>, name: String, when: String, text: String, most: usize) -> Reply<PathBuf> {
    plain_words(app.studio.keep_safe(&name, &when, &text, most))
}

#[tauri::command(async)]
fn open_groove(app: State<App>, path: PathBuf) -> Reply<String> {
    plain_words(app.studio.open(&path))
}

#[tauri::command(async)]
fn delete_groove(app: State<App>, path: PathBuf) -> Reply<()> {
    plain_words(app.studio.delete(&path))
}

/// Saves what the studio plays as a song in the library, or as a sample. Gives back where it went.
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
fn finish_groove(app: State<App>, handle: AppHandle, plan: Plan, effects: Vec<Wanted>, as_song: bool, category: String, name: String, old: Option<PathBuf>, how: Finish, list: Option<i64>) -> Reply<PathBuf> {
    plain_words((|| {
        if !as_song {
            let (sound, beats) = app.studio.finish(&plan, &effects, how.ring)?;
            let path = app.sampler.keep(&sound, &beats, plan.looped, &category, &name, old.as_deref())?;
            tell_samples(&handle, &path, old.as_deref());
            return Ok(path);
        }
        let path = app.studio.save_song(&plan, &effects, how, &category, &name, old.as_deref())?;
        let added = app.library.add(std::slice::from_ref(&path))?;
        if let Some(list) = list.filter(|id| app.library.lists().is_ok_and(|all| all.iter().any(|l| l.id == *id))) {
            app.library.add_to_list(list, &added.songs)?;
        }
        if old.is_some_and(|old| old != path) {
            app.library.rescan()?; // it has moved
        }
        app.finder.wake();
        let _ = handle.emit("library", ());
        Ok(path)
    })())
}

/// The effects that are wanted on the studio's tracks: all of them, each time.
#[tauri::command(async)]
fn set_inserts(app: State<App>, wanted: Vec<Wanted>) {
    app.studio.inserts.set(wanted);
}

/// What moves the knobs of those. These have to stay in order.
#[tauri::command]
fn set_moves(app: State<App>, moves: Vec<Moves>) {
    app.studio.inserts.set_moves(moves);
}

/// Opens the own window of a plugin on a track.
#[tauri::command(async)]
fn open_insert(app: State<App>, id: u32, key: u32) {
    app.studio.inserts.open(id, key);
}

/// The settings of a plugin on a track, or nothing if it isn't open yet.
#[tauri::command(async)]
fn insert_knobs(app: State<App>, id: u32, key: u32) -> Option<Knobs> {
    app.studio.inserts.knobs(id, key)
}

/// Says where these of its knobs are, and has `insert-knobs` say when any of them turns.
#[tauri::command(async)]
fn watch_knobs(app: State<App>, id: u32, key: u32, knobs: Vec<u64>, by: u32) -> Option<Shows> {
    app.studio.inserts.watch(id, key, knobs, by)
}

/// Turns one of them. These have to stay in order.
#[tauri::command]
fn turn_knob(app: State<App>, id: u32, key: u32, knob: u64, value: f64) {
    app.studio.inserts.turn(id, key, knob, value);
}

/// Presses a key on the synths in these places in the studio's racks, or lets go of it if `loud` is 0. These have to
/// stay in order, so it isn't one that runs beside the others.
#[tauri::command]
fn play_note(app: State<App>, ids: Vec<u32>, key: u8, loud: f32) {
    app.studio.inserts.note(&ids, key, loud);
}

/// The track that the computer's keys play in this window, or none. The sound device is kept ready for them. Those that
/// are pressed while a plugin's window is in front come as `finger`.
#[tauri::command]
fn play_keys(window: WebviewWindow, app: State<App>, track: Option<u32>) {
    app.ready(&format!("{} keys", window.label()), track.is_some());
    app.studio.inserts.live(track);
    if track.is_none() {
        return app.fingers.stop();
    }
    let (studio, handle) = (app.studio.clone(), window.app_handle().clone());
    app.fingers.watch(move || studio.inserts.in_front(), move |key, down| _ = handle.emit("finger", (key, down)));
}

/// What has just been changed in the plugins' windows.
#[tauri::command(async)]
fn keep_inserts(app: State<App>) -> Vec<Setting> {
    app.studio.inserts.keep()
}

#[tauri::command(async)]
fn inserts_now(app: State<App>) -> Vec<Shown> {
    app.studio.inserts.shown()
}

/// Tells the other windows about something that was changed in this one.
fn share(window: &WebviewWindow, what: &str, value: impl Serialize) {
    let _ = window.emit(what, json!({ "from": window.label(), "value": value }));
}

#[tauri::command]
fn set_switches(window: WebviewWindow, app: State<App>, switches: Switches) {
    share(&window, "switches", switches);
    app.desk.ask(Ask::Switches(switches));
}

#[tauri::command]
fn set_sound(window: WebviewWindow, app: State<App>, sound: Sound) -> Reply<()> {
    sound.apply(&app.desk, loudest(&app.library));
    share(&window, "sound", sound);
    plain_words(app.library.save_setting("sound", &sound))
}

/// What the top of the volume slider gives, from 0 to 1.
fn loudest(library: &Library) -> f32 {
    library.choice("loudest", 1.0)
}

/// How the user wants the sound to come out.
fn output(library: &Library) -> sound::Output {
    let usual = sound::Output::default();
    sound::Output {
        speakers: library.setting::<Value>("view")["speakers"]["id"].as_str().map(str::to_string),
        mono: library.choice("mono", usual.mono),
        awake: library.choice("awake", String::new()) == "open",
        screen: library.choice("screenOn", usual.screen),
        linger: library.choice("linger", usual.linger),
    }
}

/// Does what the settings say, for the ones that aren't looked at when they're needed.
fn obey(handle: &AppHandle, app: &App) {
    *app.output.lock().unwrap() = output(&app.library);
    app.library.setting::<Sound>("sound").apply(&app.desk, loudest(&app.library));
    app.outside.wait_for(app.library.choice("quietFor", 15));
    if let Some(window) = handle.get_webview_window("main") {
        let _ = window.set_always_on_top(app.library.choice("inFront", false));
    }
}

/// The speakers and headphones that there are to choose from.
#[tauri::command(async)]
fn speakers() -> Vec<sound::Speakers> {
    sound::speakers()
}

/// The windows that were open when the player was last closed.
#[tauri::command(async)]
fn last_windows(app: State<App>) -> Vec<String> {
    app.library.setting("openWindows")
}

/// Closes the player, whatever is playing.
#[tauri::command]
fn close_anyway(app: State<App>, handle: AppHandle) -> Reply<()> {
    app.sure.store(true, Relaxed);
    plain_words(handle.get_webview_window("main").context("It has closed").and_then(|w| w.close().map_err(Into::into)))
}

/// What a file of settings ends with, and the most it can hold. Only the screen understands what's in it.
const SETTINGS: &str = "groovesettings";
const SETTINGS_SIZE: u64 = 2_000_000;

fn settings_file(path: &Path) -> anyhow::Result<&Path> {
    anyhow::ensure!(path.extension().is_some_and(|e| e.eq_ignore_ascii_case(SETTINGS)), "That isn’t a file of Groovebox settings");
    Ok(path)
}

#[tauri::command(async)]
fn save_settings(path: PathBuf, text: String) -> Reply<()> {
    plain_words(settings_file(&path).and_then(|path| std::fs::write(path, text).context("The settings couldn’t be saved there")))
}

#[tauri::command(async)]
fn open_settings(path: PathBuf) -> Reply<String> {
    plain_words(settings_file(&path).and_then(|path| {
        anyhow::ensure!(std::fs::metadata(path).context("It couldn’t be opened")?.len() < SETTINGS_SIZE, "It’s too big to be a file of settings");
        std::fs::read_to_string(path).context("It couldn’t be opened")
    }))
}

#[tauri::command(async)]
fn open_my_grooves(app: State<App>) -> Reply<()> {
    plain_words(app.studio.folder().and_then(explore))
}

/// Changes some of the view, and leaves the rest as other windows may have made it.
#[tauri::command]
fn change_view(window: WebviewWindow, app: State<App>, part: serde_json::Map<String, Value>) -> Reply<()> {
    let _viewing = app.viewing.lock().unwrap();
    let follow = part.contains_key("set") || part.contains_key("speakers");
    let names = |app: &App| app.library.choice("namesFrom", "tags".to_string());
    let named = names(&app);
    let keys = app.library.choice("colKey", false);
    share(&window, "view", &part);
    let mut view: serde_json::Map<String, Value> = app.library.setting("view");
    // These have to be there, even in the first one that's saved.
    for name in ["list", "source", "sort"] {
        view.entry(name).or_insert(Value::Null);
    }
    view.extend(part);
    plain_words(app.library.save_setting("view", &view))?;
    if follow {
        obey(window.app_handle(), &app);
        if !keys && app.library.choice("colKey", false) {
            app.finder.wake();
        }
        if names(&app) != named {
            // It can take a moment with a lot of songs.
            let handle = window.app_handle().clone();
            std::thread::spawn(move || {
                let app = handle.state::<App>();
                if app.library.name_again().is_ok() {
                    app.finder.wake();
                    let _ = handle.emit("library", ());
                }
            });
        }
    }
    Ok(())
}

/// Windows gives resource paths a `\\?\` prefix that some libraries can't open.
fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
}

/// A folder for things the user makes, which is beside the app. Updating or removing the app
/// leaves it alone. If the app is somewhere that can't be written to, it goes with the library.
fn beside(library: &Path, name: &str) -> PathBuf {
    let beside = std::env::current_exe().ok().and_then(|exe| Some(exe.parent()?.join(name)));
    match beside {
        Some(folder) if std::fs::create_dir_all(&folder).is_ok() => folder,
        _ => library.join(name),
    }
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

/// Keeps the whole window on the screen, as a laptop's can be smaller than the size it asks for.
fn fit_screen(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let Some(screen) = window.current_monitor()? else { return Ok(()) };
    // Without the taskbar.
    let room = screen.work_area();
    let (outer, inner) = (window.outer_size()?, window.inner_size()?);
    let (width, height) = (outer.width.min(room.size.width), outer.height.min(room.size.height));
    if (width, height) != (outer.width, outer.height) {
        window.set_size(tauri::PhysicalSize::new(width - (outer.width - inner.width), height - (outer.height - inner.height)))?;
    }
    let middle = |from: i32, room: u32, size: u32| from + (room - size) as i32 / 2;
    window.set_position(tauri::PhysicalPosition::new(
        middle(room.position.x, room.size.width, width),
        middle(room.position.y, room.size.height, height),
    ))
}

/// Puts the main window where it was when it was closed, if its screen is still there.
fn put_back(window: &WebviewWindow, library: &Library) -> tauri::Result<()> {
    let Some((x, y, width, height)) = library.setting::<Place>("mainPlace") else { return Ok(()) };
    let middle = (x + width as i32 / 2, y + 10);
    let here = |m: &Monitor| {
        let (at, size) = (m.position(), m.size());
        (at.x..at.x + size.width as i32).contains(&middle.0) && (at.y..at.y + size.height as i32).contains(&middle.1)
    };
    if !window.available_monitors()?.iter().any(here) {
        return Ok(());
    }
    window.set_position(tauri::PhysicalPosition::new(x, y))?;
    window.set_size(tauri::PhysicalSize::new(width, height))?;
    if library.setting::<bool>("mainFilled") {
        window.maximize()?;
    }
    Ok(())
}

fn set_up(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    if let Some(window) = app.get_webview_window("main") {
        fit_screen(&window)?;
    }
    let data = plain(&app.path().app_local_data_dir()?);
    let library = Arc::new(open_library(&data)?);
    if library.choice("mainPlace", false) {
        if let Some(window) = app.get_webview_window("main") {
            put_back(&window, &library)?;
        }
    }
    if !library.choice("staySigned", true) {
        // Nothing has it open yet. If it can't all go now, the rest goes next time.
        let _ = std::fs::remove_dir_all(online_folder(&handle)?);
    }
    let models = plain(&app.path().resolve("models", BaseDirectory::Resource)?);
    let (deck, controls, commands, returned) = deck();

    let keys: Arc<Mutex<Option<MediaKeys>>> = Arc::default();
    let now: Arc<Mutex<Option<Arc<Mutex<Now>>>>> = Arc::default();
    let outside = {
        let (changes, notices) = (handle.clone(), handle.clone());
        Outside::start(
            controls.clone(),
            move |playing| drop(changes.emit("outside", playing)),
            move |text| drop(notices.emit("notice", text)),
        )
    };
    let cable = {
        let (changes, notices) = (handle.clone(), handle.clone());
        let mut choice: cable::Choice = library.setting("cable");
        let on = match library.choice("cableOpens", String::new()).as_str() {
            "on" => true,
            "off" => false,
            _ => choice.on,
        };
        if on != choice.on {
            choice.on = on;
            choice.used |= on;
            // Saved first, as a later start has to know that it's been used.
            library.save_setting("cable", &choice)?;
        }
        Cable::start(
            controls.clone(),
            choice,
            move |shown| drop(changes.emit("cable", shown)),
            move |text| drop(notices.emit("notice", text)),
        )
    };
    let rack = {
        let (changes, notices) = (handle.clone(), handle.clone());
        Rack::start(
            controls.clone(),
            commands.clone(),
            library.clone(),
            data.clone(),
            move |shown| drop(changes.emit("effects", shown)),
            move |text| drop(notices.emit("notice", text)),
        )
    };
    let plugins = handle.clone();
    let tell: Tell = {
        let (library, keys, now, outside) = (library.clone(), keys.clone(), now.clone(), outside.clone());
        Arc::new(move |news| {
            let sent = match news {
                News::Now => {
                    let Some(now) = now.lock().unwrap().as_ref().map(|n| n.lock().unwrap().clone()) else { return };
                    if let Some(keys) = keys.lock().unwrap().as_ref().filter(|_| !outside.is_on()) {
                        let _ = keys.show(&now);
                    }
                    handle.emit("now", now)
                }
                News::Songs(ids) => handle.emit("songs", library.some_songs(&ids).unwrap_or_default()),
                News::Gone(ids) => handle.emit("gone", ids),
                News::Short { count, seconds } => handle.emit("short", json!({ "count": count, "seconds": seconds })),
                News::Library => handle.emit("library", ()),
                News::Beats { progress, finding } => handle.emit("beats", json!({ "progress": progress, "finding": finding })),
                News::Notice(text) => handle.emit("notice", text),
            };
            drop(sent); // the window may be closing
        })
    };

    let desk = dj::start(library.clone(), controls.clone(), commands.clone(), returned, tell.clone());
    *now.lock().unwrap() = Some(desk.now.clone());
    let mut volume: Sound = library.setting("sound");
    let opens = library.choice("opensVolume", -1.0);
    if opens >= 0.0 {
        (volume.volume, volume.muted) = (opens, false);
        library.save_setting("sound", &volume)?;
    }
    volume.apply(&desk, loudest(&library));
    let output = Arc::new(Mutex::new(output(&library)));
    let for_sound = desk.clone();
    sound::start(deck, controls, output.clone(), move |problem| for_sound.ask(Ask::SoundFailed(problem)));
    let sampler = Sampler::start(beside(&data, "My Samples"), models.clone(), library.clone(), desk.clone(), commands.clone());
    let studio = Studio::new(beside(&data, "My Grooves"), desk.clone(), commands, move |news| {
        let _ = match news {
            inserts::News::Shown(all) => plugins.emit("inserts", all),
            inserts::News::Set(setting) => plugins.emit("insert-set", setting),
            inserts::News::Turned(turned) => plugins.emit("insert-knobs", turned),
            inserts::News::Say(text) => plugins.emit("notice", text),
        };
    });
    let finder = Finder::start(library.clone(), desk.clone(), models, tell);
    #[cfg(windows)]
    if let Some(window) = app.get_webview_window("main") {
        // The player is still fine without the keys.
        *keys.lock().unwrap() = MediaKeys::new(window.hwnd()?, desk.clone()).ok();
    }
    app.manage(App { my_visuals: beside(&data, "My Visuals"), my_themes: beside(&data, "My Themes"), my_racks: beside(&data, "My Racks"), library, desk, finder, outside, cable, rack, sampler, studio, keys, fingers: Fingers::default(), output, asked: Mutex::default(), sure: AtomicBool::new(false), site: Mutex::default(), creating: AtomicBool::new(false), shelf: Mutex::default(), sampling: Mutex::default(), viewing: Mutex::default(), placing: Mutex::default() });
    obey(app.handle(), &app.state::<App>());
    Ok(())
}

/// Turns the music down over some seconds, and then closes the player. Its window has gone by then.
fn fade_out(handle: AppHandle, seconds: f64) {
    std::thread::spawn(move || {
        let app = handle.state::<App>();
        let (sound, most) = (app.library.setting::<Sound>("sound"), loudest(&app.library));
        let steps = (seconds * 50.0) as u32;
        for step in (0..steps).rev() {
            sound.apply(&app.desk, most * step as f32 / steps as f32);
            std::thread::sleep(Duration::from_millis(20));
        }
        app.desk.ask(Ask::Pause);
        std::thread::sleep(Duration::from_millis(60));
        handle.exit(0);
    });
}

fn main() -> ExitCode {
    if rack::is_helper() {
        return rack::help();
    }
    if std::env::args().nth(1).as_deref() == Some(cable::WATCH) {
        cable::watch();
        return ExitCode::SUCCESS;
    }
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
            if let (WindowEvent::Destroyed, label, Some(app)) = (event, window.label(), window.try_state::<App>()) {
                // It didn't get to tidy up after itself.
                app.ready(label, false);
                app.placing.lock().unwrap().remove(label);
                match label {
                    "sampler" => app.sampler.stop_listening(),
                    "studio" => app.studio.rest(),
                    _ => {}
                }
                if is_area(label) || label == "visuals" {
                    tell_open(window.app_handle(), Some(label));
                }
            }
            if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
                moved(window);
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    // The creator turns this back on when it hears, so if it's stuck, closing again works.
                    if window.try_state::<App>().is_some_and(|app| app.creating.swap(false, Relaxed)) {
                        api.prevent_close();
                        let _ = window.emit_to("main", "leave-creator", ());
                        return;
                    }
                    let app = window.try_state::<App>();
                    let sure = app.as_ref().is_none_or(|app| app.sure.load(Relaxed));
                    let playing = app.as_ref().is_some_and(|app| app.desk.now.lock().unwrap().playing);
                    if let Some(app) = app.as_ref().filter(|_| playing && !sure) {
                        // Closing it twice in a row always works, in case the question can't be shown.
                        let last = app.asked.lock().unwrap().replace(Instant::now());
                        if app.library.choice("closeAsk", false) && last.is_none_or(|last| last.elapsed() > Duration::from_secs(5)) {
                            api.prevent_close();
                            let _ = window.emit_to("main", "ask-close", ());
                            return;
                        }
                    }
                    if let Some(app) = &app {
                        let _ = app.library.save_setting("openWindows", &open_areas(window.app_handle()));
                    }
                    let _ = keep_place(window);
                    // The others can't do anything without the player.
                    for (_, other) in window.webview_windows().iter().filter(|(label, _)| *label != "main") {
                        let _ = other.close();
                    }
                    let fade: f64 = app.as_ref().map_or(0.0, |app| app.library.choice("closeFade", 0.0));
                    if playing && fade > 0.0 {
                        api.prevent_close();
                        fade_out(window.app_handle().clone(), fade);
                    }
                } else {
                    let _ = keep_place(window);
                    if window.label() == "studio" {
                        let panels: Vec<WebviewWindow> = PANELS.iter().filter_map(|p| window.get_webview_window(p)).collect();
                        if let Some(app) = window.try_state::<App>() {
                            // They come back with it.
                            let _ = app.library.save_setting("studioPanels", &panels.iter().map(|p| p.label()).collect::<Vec<_>>());
                        }
                        panels.iter().for_each(|p| _ = p.close());
                    }
                    let _ = window.emit_to("main", &format!("{}-closed", window.label()), ());
                }
                let _ = window.hide(); // closing takes a moment to tidy up
            }
        })
        .invoke_handler(tauri::generate_handler![
            everything, add_songs, remove_songs, copies, remove_copies, find_beats, pause_beats, change_list, fix_beat, mark_mix, press, position, set_switches, set_sound,
            change_view, open_area, shelve, shelved, carry, heard, visuals, forget_visuals, visual, save_visual, open_visuals, open_maths, outside, set_cable, effects, open_online, forget_online,
            delete_visual, creating, open_my_visuals, open_picture, picture, save_picture, fine_outline, grab, open_sample, sample_song, show_song,
            sample_rhythm, sample_outline, listen_to_sample, tune_sample, stop_sample, save_sample, delete_sample,
            samples, set_pads, press_pad, release_pad, sample_hits, sampler_rules, pad_places, sampler_ready, open_my_samples, themes, save_theme, open_theme, delete_theme, open_my_themes, my_racks, save_rack, open_rack, delete_rack, open_my_racks,
            hear_sample, booth, booth_sides, song_picture, studio_last, keep_studio, studio_sound, set_studio, play_studio, studio_place, studio_meters, unclip_studio, rest_studio, grooves, save_groove, safe_groove, open_groove,
            delete_groove, finish_groove, set_inserts, set_moves, open_insert, insert_knobs, watch_knobs, turn_knob, play_note, play_keys, keep_inserts, inserts_now, speakers, last_windows, close_anyway, save_settings, open_settings, open_my_grooves
        ])
        .build(tauri::generate_context!())
        .expect("the app window couldn't open")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(app) = app.try_state::<App>() {
                    app.cable.stop();
                    app.rack.stop();
                    app.studio.inserts.close();
                    app.desk.ask(Ask::Pause); // saves the place in the song
                    app.finder.stop();
                    std::thread::sleep(std::time::Duration::from_millis(60));
                }
            }
        });
    ExitCode::SUCCESS
}

#[cfg(test)]
mod tests {
    use super::part_of;

    #[test]
    fn a_window_takes_up_as_much_of_each_screen() {
        // Most of a 4K TV, then a laptop, and back again.
        let (tv, laptop) = ((3840, 2080), (1920, 1020));
        let share = (3300.0 / 3840.0, 1950.0 / 2080.0);
        let usual = (1475, 1075);
        assert_eq!(part_of(laptop, share, usual), (1650, 956));
        assert_eq!(part_of(tv, share, (1180, 860)), (3300, 1950));
        // One that's bigger than its screen comes down to fit.
        assert_eq!(part_of(laptop, (1.7, 0.5), (0, 0)), (1920, 510));
        // A small one on the TV isn't tiny on the laptop.
        assert_eq!(part_of(laptop, (0.31, 0.41), usual), (1475, 918));
    }
}
