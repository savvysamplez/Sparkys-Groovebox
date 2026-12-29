// Stops Windows opening a console window behind the app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod media;
mod outside;

use std::{
    path::{Path, PathBuf},
    process::ExitCode,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed},
        Arc, Mutex,
    },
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
    dj::{self, Ask, Desk, Now},
    files,
    finder::Finder,
    library::{Added, Library, List, Progress, SongRow},
    sampler::{Pads, Rhythm, Sampler, Samples, Taken, PADS},
    rack::{self, Rack, Turn},
    sound,
    studio::{self, Plan, Studio},
    visuals::{self, Made},
    News, Tell,
};
use media::MediaKeys;
use outside::{Outside, Playing};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{
    path::BaseDirectory, webview::NewWindowResponse, AppHandle, Emitter, Manager, RunEvent, State, Url, WebviewUrl, WindowEvent,
};

struct App {
    /// Where the user's own visuals are saved.
    my_visuals: PathBuf,
    /// Where the user's own themes are saved.
    my_themes: PathBuf,
    library: Arc<Library>,
    desk: Desk,
    finder: Finder,
    outside: Outside,
    cable: Cable,
    rack: Rack,
    sampler: Sampler,
    studio: Studio,
    keys: Arc<Mutex<Option<MediaKeys>>>,
    /// The site that's open in the online window.
    site: Mutex<String>,
    /// Whether the visual creator is filling the player's window.
    creating: AtomicBool,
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
    fn apply(&self, desk: &Desk) {
        // The ear hears loudness in steps, so this makes the slider feel even.
        let volume = if self.muted { 0.0 } else { self.volume.clamp(0.0, 1.0).powi(2) };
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
    progress: Progress,
    outside: Playing,
    cable: cable::Shown,
    effects: rack::Shown,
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
            outside: app.outside.playing(),
            cable: app.cable.shown(),
            effects: app.rack.shown(),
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
            open_window(&handle, &app, "online", (1180.0, 760.0), (480.0, 360.0), WebviewUrl::External(url), |window| {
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

/// The visuals have a window of their own, which can go on a TV.
#[tauri::command(async)]
fn open_visuals(handle: AppHandle, app: State<App>) -> Reply<()> {
    plain_words(open_window(&handle, &app, "visuals", (1120.0, 630.0), (640.0, 360.0), WebviewUrl::default(), |w| w))
}

/// The maths can have one too, to be beside the picture it makes.
#[tauri::command(async)]
fn open_maths(handle: AppHandle, app: State<App>) -> Reply<()> {
    plain_words(open_window(&handle, &app, "maths", (960.0, 640.0), (560.0, 380.0), WebviewUrl::default(), |w| w))
}

/// Opens a window where it was last time. If it's open already, it's brought forward.
/// `dress` can change it before it's made.
fn open_window(
    handle: &AppHandle,
    app: &App,
    label: &str,
    size: (f64, f64),
    smallest: (f64, f64),
    page: WebviewUrl,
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
    let window = dress(WindowBuilder::from_config(handle, &like)?).build()?;
    let place: Place = app.library.setting(&format!("{label}Place"));
    if let Some((x, y, width, height)) = place {
        // The TV it was on may not be plugged in any more.
        let (x_mid, y_top) = (x + width as i32 / 2, y + 10);
        let there = window.available_monitors()?.iter().any(|m| {
            let (at, size) = (m.position(), m.size());
            (at.x..at.x + size.width as i32).contains(&x_mid) && (at.y..at.y + size.height as i32).contains(&y_top)
        });
        if there {
            window.set_position(tauri::PhysicalPosition::new(x, y))?;
            window.set_size(tauri::PhysicalSize::new(width, height))?;
        }
    }
    window.show()?;
    window.set_focus()?;
    Ok(())
}

/// Remembers where a window is, for next time.
fn keep_place(window: &tauri::Window) -> anyhow::Result<()> {
    let Some(app) = window.try_state::<App>() else { return Ok(()) };
    if window.is_minimized()? || window.label().starts_with("online-") {
        return Ok(());
    }
    let place: Place = if window.is_fullscreen()? || window.is_maximized()? {
        // Only the screen it was on is worth keeping, so next time it's in the middle of that.
        let Some(screen) = window.current_monitor()? else { return Ok(()) };
        let (at, size) = (screen.position(), screen.size());
        let (width, height) = (size.width * 3 / 5, size.height * 3 / 5);
        Some((at.x + (size.width - width) as i32 / 2, at.y + (size.height - height) as i32 / 2, width, height))
    } else {
        let (at, size) = (window.outer_position()?, window.inner_size()?);
        Some((at.x, at.y, size.width, size.height))
    };
    // The library can be busy, and the window mustn't wait for it.
    let (library, name) = (app.library.clone(), format!("{}Place", window.label()));
    std::thread::spawn(move || library.save_setting(&name, &place));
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

/// Saves a sample, in place of an old one if there is one, and returns where it went.
#[tauri::command(async)]
fn save_sample(app: State<App>, saving: Saving) -> Reply<PathBuf> {
    let Saving { id, edit, beats, gain, looped, category, name, old } = saving;
    plain_words(app.sampler.save(id, &edit, &beats, gain, looped, &category, &name, old.as_deref()))
}

#[tauri::command(async)]
fn delete_sample(app: State<App>, path: PathBuf) -> Reply<()> {
    plain_words(app.sampler.delete(&path))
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

/// The sampler is showing, so the sound device is kept ready for a while.
#[tauri::command]
fn sampler_ready(app: State<App>, on: bool) {
    app.desk.controls.ready.store(on, Relaxed);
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
fn studio_sound(app: State<App>, path: PathBuf) -> Reply<studio::Sound> {
    plain_words(app.studio.sound(&path))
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
fn finish_groove(app: State<App>, handle: AppHandle, plan: Plan, as_song: bool, category: String, name: String, old: Option<PathBuf>) -> Reply<PathBuf> {
    plain_words((|| {
        if !as_song {
            let (sound, beats) = app.studio.finish(&plan)?;
            return app.sampler.keep(&sound, &beats, plan.looped, &category, &name, old.as_deref());
        }
        let path = app.studio.save_song(&plan, &category, &name, old.as_deref())?;
        app.library.add(std::slice::from_ref(&path))?;
        if old.is_some_and(|old| old != path) {
            app.library.rescan()?; // it has moved
        }
        app.finder.wake();
        let _ = handle.emit("library", ());
        Ok(path)
    })())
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

fn set_up(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    if let Some(window) = app.get_webview_window("main") {
        fit_screen(&window)?;
    }
    let data = plain(&app.path().app_local_data_dir()?);
    let library = Arc::new(open_library(&data)?);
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
        Cable::start(
            controls.clone(),
            library.setting("cable"),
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
                News::Library => handle.emit("library", ()),
                News::Beats { progress, finding } => handle.emit("beats", json!({ "progress": progress, "finding": finding })),
                News::Notice(text) => handle.emit("notice", text),
            };
            drop(sent); // the window may be closing
        })
    };

    let desk = dj::start(library.clone(), controls.clone(), commands.clone(), returned, tell.clone());
    *now.lock().unwrap() = Some(desk.now.clone());
    library.setting::<Sound>("sound").apply(&desk);
    let for_sound = desk.clone();
    sound::start(deck, controls, move |problem| for_sound.ask(Ask::SoundFailed(problem)));
    let sampler = Sampler::start(beside(&data, "My Samples"), models.clone(), library.clone(), desk.clone(), commands.clone());
    let studio = Studio::new(beside(&data, "My Grooves"), desk.clone(), commands);
    let finder = Finder::start(library.clone(), desk.clone(), models, tell);
    #[cfg(windows)]
    if let Some(window) = app.get_webview_window("main") {
        // The player is still fine without the keys.
        *keys.lock().unwrap() = MediaKeys::new(window.hwnd()?, desk.clone()).ok();
    }
    app.manage(App { my_visuals: beside(&data, "My Visuals"), my_themes: beside(&data, "My Themes"), library, desk, finder, outside, cable, rack, sampler, studio, keys, site: Mutex::default(), creating: AtomicBool::new(false) });
    Ok(())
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
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    // The creator turns this back on when it hears, so if it's stuck, closing again works.
                    if window.try_state::<App>().is_some_and(|app| app.creating.swap(false, Relaxed)) {
                        api.prevent_close();
                        let _ = window.emit_to("main", "leave-creator", ());
                        return;
                    }
                    // The others can't do anything without the player.
                    for (_, other) in window.webview_windows().iter().filter(|(label, _)| *label != "main") {
                        let _ = other.close();
                    }
                } else {
                    let _ = keep_place(window);
                    let _ = window.emit_to("main", &format!("{}-closed", window.label()), ());
                }
                let _ = window.hide(); // closing takes a moment to tidy up
            }
        })
        .invoke_handler(tauri::generate_handler![
            everything, add_songs, remove_songs, change_list, fix_beat, press, position, set_switches, set_sound,
            save_view, heard, visuals, forget_visuals, visual, save_visual, open_visuals, open_maths, outside, set_cable, effects, open_online, forget_online,
            delete_visual, creating, open_my_visuals, open_picture, picture, save_picture, fine_outline, grab, open_sample,
            sample_rhythm, sample_outline, listen_to_sample, tune_sample, stop_sample, save_sample, delete_sample,
            samples, set_pads, press_pad, release_pad, sample_hits, pad_places, sampler_ready, open_my_samples, themes, save_theme, open_theme, delete_theme, open_my_themes,
            hear_sample, booth, booth_sides, song_picture, studio_last, keep_studio, studio_sound, set_studio, play_studio, studio_place, rest_studio, grooves, save_groove, open_groove,
            delete_groove, finish_groove
        ])
        .build(tauri::generate_context!())
        .expect("the app window couldn't open")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(app) = app.try_state::<App>() {
                    app.cable.stop();
                    app.rack.stop();
                    app.desk.ask(Ask::Pause); // saves the place in the song
                    app.finder.stop();
                    std::thread::sleep(std::time::Duration::from_millis(60));
                }
            }
        });
    ExitCode::SUCCESS
}
