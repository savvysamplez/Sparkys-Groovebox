//! The user's own VST3 and CLAP plugins, which everything that plays goes through in order.
//!
//! They run in another process, started from this same app, so one that crashes or sticks can't take
//! the player with it: the plain sound carries on. `plughost` does the talking to them.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::ExitCode,
    sync::{
        atomic::{AtomicU32, AtomicU64, Ordering::Relaxed},
        mpsc::{channel, Receiver, RecvTimeoutError, Sender},
        Arc, Mutex, Weak,
    },
    thread,
    time::{Duration, Instant, UNIX_EPOCH},
};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use groovebox_engine::{
    deck::{Command, Controls},
    rack::{Change, Effects, MOST},
    SAMPLE_RATE,
};
use plughost::{
    BlockContext, BundleScan, Catalog, Chain, ChainCanceller, ChainSlot, Error, Events, Fallback, FailureKind, HostIdentity, Layout, PluginKind,
    PluginRef, PluginState, ProcessMode, RealtimeConfig, RealtimeEndpoint, RealtimeOutput, ScanOutcome, Scanner, SpawnOptions,
    StatePurpose, Timeouts,
};
use serde::{Deserialize, Serialize};

use crate::library::Library;

/// How often it checks on the plugins.
const TICK: Duration = Duration::from_millis(500);
/// One that stops twice within this long is left out.
const TWICE: Duration = Duration::from_secs(60);
/// A change in a plugin's window is saved once it's been left alone for this long.
const SETTLED: Duration = Duration::from_millis(1500);
/// Not every plugin says when it's changed, so while one is open they're saved this often anyway.
const ANYWAY: Duration = Duration::from_secs(10);
/// Plugins that give nothing back for this many frames in a row have stuck.
const STUCK: u32 = 4 * SAMPLE_RATE;
/// More than this in a row is likely a mistake.
const ENOUGH: usize = 12;
/// How many frames the plugins are given at a time, and how many of those they're allowed to be
/// behind. Between them they have to cover what the sound device asks for in one go.
const STEPS: [(usize, usize); 4] = [(256, 2), (256, 3), (512, 3), (MOST, 3)];

/// This process was started to run plugins, so it has to do nothing but `help`.
pub fn is_helper() -> bool {
    plughost_helper::started_as_helper()
}

pub fn help() -> ExitCode {
    plughost_helper::run()
}

/// A plugin in the rack, as it's saved.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    key: u32,
    name: String,
    vendor: String,
    path: PathBuf,
    /// What it's called inside its file, as one file can hold several.
    id: String,
    on: bool,
    /// Its own settings, which only it understands.
    state: String,
    /// Why it was left out, if it was.
    trouble: String,
}

impl Kept {
    fn slot(&self) -> ChainSlot {
        let clap = self.path.extension().is_some_and(|e| e.eq_ignore_ascii_case("clap"));
        let plugin = if clap { PluginRef::clap(&self.path, &self.id) } else { PluginRef::vst3(&self.path, &self.id) };
        let slot = ChainSlot::new(plugin).with_host_bypass(!self.on);
        let state = BASE64.decode(&self.state).ok().filter(|s| !s.is_empty()).and_then(|s| PluginState::from_bytes(&s).ok());
        match state {
            Some(state) => slot.with_state(state),
            None => slot,
        }
    }
}

/// A rack the user saved under a name.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct Saved {
    name: String,
    plugins: Vec<Kept>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
struct Choice {
    on: bool,
    plugins: Vec<Kept>,
    saved: Vec<Saved>,
}

impl Default for Choice {
    fn default() -> Self {
        Self { on: true, plugins: Vec::new(), saved: Vec::new() }
    }
}

/// A plugin on this PC that could go in the rack.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Found {
    pub name: String,
    pub vendor: String,
    /// What it says it is, such as "EQ".
    pub kinds: Vec<String>,
    /// When it was installed, in milliseconds since 1970, or 0 if that isn't known.
    pub added: u64,
    pub path: PathBuf,
    pub id: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct Plugin {
    pub key: u32,
    pub name: String,
    pub vendor: String,
    pub on: bool,
    pub trouble: String,
}

/// What the screen shows.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Shown {
    pub on: bool,
    pub plugins: Vec<Plugin>,
    /// The names of the racks that were saved.
    pub saved: Vec<String>,
    pub found: Vec<Found>,
    /// The files that couldn't be used.
    pub unusable: Vec<String>,
    /// How far the search for plugins has got, out of how many.
    pub looking: Option<(usize, usize)>,
    /// Plugins are being opened.
    pub busy: bool,
    /// How much later the sound comes out, in milliseconds.
    pub delay: f32,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", tag = "do")]
pub enum Turn {
    /// Finds the plugins on this PC. With `again`, it tries the ones that didn't work too.
    Look { again: bool },
    On { on: bool },
    Add { path: PathBuf, id: String },
    Remove { key: u32 },
    Move { key: u32, to: usize },
    Switch { key: u32, on: bool },
    /// Opens the plugin's own window.
    Open { key: u32 },
    Save { name: String },
    Use { name: String },
    Forget { name: String },
}

enum Ask {
    Turn(Turn),
    Stop(Sender<()>),
}

/// What the worker shares with everything else.
struct Shared {
    shown: Mutex<Shown>,
    tell: Box<dyn Fn(Shown) + Send + Sync>,
    say: Box<dyn Fn(String) + Send + Sync>,
    /// Ends whatever the plugins are in the middle of.
    canceller: Mutex<ChainCanceller>,
    asked: AtomicU64,
    done: AtomicU64,
}

impl Shared {
    fn show(&self, change: impl FnOnce(&mut Shown)) {
        let shown = {
            let mut shown = self.shown.lock().unwrap();
            change(&mut shown);
            shown.clone()
        };
        (self.tell)(shown);
    }
}

pub struct Rack {
    controls: Arc<Controls>,
    asks: Sender<Ask>,
    shared: Arc<Shared>,
}

impl Rack {
    /// `folder` is where it can remember which plugins there are.
    pub fn start(
        controls: Arc<Controls>,
        commands: Sender<Command>,
        library: Arc<Library>,
        folder: PathBuf,
        tell: impl Fn(Shown) + Send + Sync + 'static,
        say: impl Fn(String) + Send + Sync + 'static,
    ) -> Self {
        let choice: Choice = library.setting("effects");
        controls.effects.store(choice.on, Relaxed);
        let shared = Arc::new(Shared {
            shown: Mutex::default(),
            tell: Box::new(tell),
            say: Box::new(say),
            canceller: Mutex::new(ChainCanceller::new()),
            asked: AtomicU64::new(0),
            done: AtomicU64::new(0),
        });
        let (asks, asked) = channel();
        let worker = Worker {
            controls: controls.clone(),
            commands,
            library,
            choice,
            shared: shared.clone(),
            folder,
            chain: None,
            loaded: Vec::new(),
            newest: None,
            opened: Vec::new(),
            edited: None,
            kept: Instant::now(),
            step: 0,
            missed: 0,
            slow: 0,
            dry: Arc::default(),
            stopped: HashMap::new(),
            closing: false,
        };
        worker.show(false);
        thread::spawn(move || worker.run(asked));
        Self { controls, asks, shared }
    }

    pub fn shown(&self) -> Shown {
        self.shared.shown.lock().unwrap().clone()
    }

    pub fn turn(&self, turn: Turn) {
        let number = self.shared.asked.fetch_add(1, Relaxed) + 1;
        if let Turn::On { on } = turn {
            // This is heard straight away, whatever the plugins are up to.
            self.controls.effects.store(on, Relaxed);
            if !on {
                // A plugin that's stuck would keep the worker waiting for good.
                let shared = self.shared.clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(4));
                    if shared.done.load(Relaxed) < number {
                        shared.canceller.lock().unwrap().cancel();
                    }
                });
            }
        }
        let _ = self.asks.send(Ask::Turn(turn));
    }

    /// Saves the plugins' settings and closes them. A plugin that's stuck isn't waited for.
    pub fn stop(&self) {
        let (done, stopped) = channel();
        if self.asks.send(Ask::Stop(done)).is_ok() && stopped.recv_timeout(Duration::from_secs(3)) == Err(RecvTimeoutError::Timeout) {
            self.shared.canceller.lock().unwrap().cancel();
        }
    }
}

fn host() -> HostIdentity {
    HostIdentity::new("Sparkys Groovebox", "Sparkys Groovebox", env!("CARGO_PKG_VERSION"))
}

fn helper() -> Result<PathBuf, Error> {
    std::env::current_exe().map_err(Error::HelperStart)
}

/// The plugin that was to blame, if that's known.
fn slot_of(error: &Error) -> Option<usize> {
    match error {
        Error::Crashed { slot, .. } | Error::TimedOut { slot } | Error::Cancelled { slot } | Error::Operation { slot, .. } | Error::Input { slot, .. } => *slot,
        _ => None,
    }
}

/// The plugins' process is no use after this.
fn is_over(error: &Error) -> bool {
    matches!(error, Error::HelperStart(_) | Error::Handshake | Error::ProtocolVersion { .. } | Error::Crashed { .. } | Error::TimedOut { .. } | Error::Cancelled { .. } | Error::Protocol)
}

fn in_plain_words(error: &Error) -> &'static str {
    match error.kind() {
        FailureKind::Crashed => "It stopped working while it was opening.",
        FailureKind::TimedOut | FailureKind::Cancelled => "It took too long to open.",
        FailureKind::NotFound => "It isn’t on this PC any more.",
        FailureKind::Configuration | FailureKind::InvalidInput => "It can’t be used on stereo sound.",
        _ => "It couldn’t be opened.",
    }
}

/// The sound thread's way to the plugins.
struct Way {
    endpoint: RealtimeEndpoint,
    size: usize,
    dry: Arc<AtomicU32>,
    none: Events,
    made: Events,
}

impl Effects for Way {
    fn size(&self) -> usize {
        self.size
    }

    fn run(&mut self, sound: [&[f32]; 2], [left, right]: [&mut [f32]; 2]) -> bool {
        let played = match self.endpoint.process_audio_f32(&BlockContext::new(self.size), &sound, &mut [&mut *left, &mut *right], &[], &self.none, &mut self.made) {
            Ok(played) => played == RealtimeOutput::Processed,
            Err(_) => {
                left.copy_from_slice(sound[0]);
                right.copy_from_slice(sound[1]);
                false
            }
        };
        self.dry.store(if played { 0 } else { self.dry.load(Relaxed).saturating_add(self.size as u32) }, Relaxed);
        played
    }
}

/// Closes plugins that have stuck, as the worker may be waiting for an answer from them that won't
/// come. It has to be allowed to wait, as they can't answer while they have a question of their own
/// on the screen, but they still change the sound then. This ends when `dry` has gone.
fn watch(dry: Weak<AtomicU32>, canceller: ChainCanceller) {
    while let Some(dry) = dry.upgrade() {
        if dry.load(Relaxed) > STUCK {
            return canceller.cancel();
        }
        drop(dry);
        thread::sleep(TICK);
    }
}

struct Worker {
    controls: Arc<Controls>,
    commands: Sender<Command>,
    library: Arc<Library>,
    choice: Choice,
    shared: Arc<Shared>,
    folder: PathBuf,
    chain: Option<Chain>,
    /// The keys of the plugins in the chain, in order.
    loaded: Vec<u32>,
    /// The last one that was opened, which gets the blame if nothing else is known.
    newest: Option<u32>,
    /// The ones whose windows are open.
    opened: Vec<u32>,
    /// When a setting was last changed in one, if that hasn't been saved.
    edited: Option<Instant>,
    kept: Instant,
    /// Which of `STEPS` is in use.
    step: usize,
    /// How many times the plugins had been late when this last looked.
    missed: u64,
    /// How many looks in a row they've been late a lot.
    slow: u32,
    /// How many frames have played since they last gave any back.
    dry: Arc<AtomicU32>,
    /// When each plugin last stopped by itself. 0 is for when it isn't known which one it was.
    stopped: HashMap<u32, Instant>,
    closing: bool,
}

impl Worker {
    fn turn_on(&mut self, on: bool) {
        self.choice.on = on;
        self.controls.effects.store(on, Relaxed);
    }

    fn run(mut self, asks: Receiver<Ask>) {
        self.fit();
        loop {
            // With no plugins there's nothing to look after.
            let ask = if self.chain.is_some() { asks.recv_timeout(TICK) } else { asks.recv().map_err(|_| RecvTimeoutError::Disconnected) };
            match ask {
                Ok(Ask::Turn(turn)) => {
                    self.obey(turn);
                    self.shared.done.fetch_add(1, Relaxed);
                    self.show(false);
                }
                Ok(Ask::Stop(done)) => {
                    self.closing = true;
                    self.keep();
                    self.chain = None;
                    let _ = done.send(());
                    return;
                }
                Err(RecvTimeoutError::Timeout) => self.look_after(),
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }

    fn show(&self, busy: bool) {
        let delay = match &self.chain {
            Some(chain) => {
                let (size, behind) = STEPS[self.step];
                (size * (behind + 1) + chain.latency() as usize) as f32 * 1000.0 / SAMPLE_RATE as f32
            }
            None => 0.0,
        };
        let plugins = self.choice.plugins.iter().map(|p| Plugin { key: p.key, name: p.name.clone(), vendor: p.vendor.clone(), on: p.on, trouble: p.trouble.clone() }).collect();
        let saved = self.choice.saved.iter().map(|s| s.name.clone()).collect();
        self.shared.show(|shown| {
            (shown.on, shown.plugins, shown.saved, shown.busy, shown.delay) = (self.choice.on, plugins, saved, busy, delay);
        });
    }

    fn say(&self, text: String) {
        (self.shared.say)(text);
    }

    fn save(&self) {
        if let Err(e) = self.library.save_setting("effects", &self.choice) {
            self.say(format!("Your effects couldn’t be saved. {e:#}"));
        }
    }

    fn find(&mut self, key: u32) -> Option<&mut Kept> {
        self.choice.plugins.iter_mut().find(|p| p.key == key)
    }

    fn name(&self, key: u32) -> String {
        self.choice.plugins.iter().find(|p| p.key == key).map_or_else(|| "A plugin".into(), |p| p.name.clone())
    }

    fn next_key(&self) -> u32 {
        self.choice.plugins.iter().map(|p| p.key).max().unwrap_or(0) + 1
    }

    fn obey(&mut self, turn: Turn) {
        match turn {
            Turn::Look { again } => return self.look(again),
            Turn::On { on } => {
                self.keep();
                self.turn_on(on);
            }
            Turn::Add { path, id } => {
                if self.choice.plugins.len() >= ENOUGH {
                    return self.say(format!("{ENOUGH} effects is the most that can be used at once."));
                }
                let found = self.shared.shown.lock().unwrap().found.iter().find(|f| f.path == path && f.id == id).cloned();
                let Some(Found { name, vendor, path, id, .. }) = found else { return };
                let key = self.next_key();
                self.choice.plugins.push(Kept { key, name, vendor, path, id, on: true, ..Kept::default() });
                self.keep();
                self.turn_on(true);
                self.fit();
                if self.loaded.contains(&key) {
                    self.open(key);
                }
                return;
            }
            Turn::Remove { key } => {
                self.keep();
                self.choice.plugins.retain(|p| p.key != key);
            }
            Turn::Move { key, to } => {
                let Some(from) = self.choice.plugins.iter().position(|p| p.key == key) else { return };
                let moved = self.choice.plugins.remove(from);
                self.choice.plugins.insert(to.min(self.choice.plugins.len()), moved);
                self.keep();
            }
            Turn::Switch { key, on } => {
                self.stopped.remove(&key);
                let Some(plugin) = self.find(key) else { return };
                plugin.on = on;
                let had_trouble = !std::mem::take(&mut plugin.trouble).is_empty();
                if !had_trouble {
                    self.save();
                    if let (Some(slot), Some(chain)) = (self.loaded.iter().position(|k| *k == key), &mut self.chain) {
                        let result = chain.set_host_bypass(slot, !on);
                        self.check(result);
                    }
                    return;
                }
            }
            Turn::Open { key } => return self.open(key),
            Turn::Save { name } => {
                self.keep();
                let same = |s: &Saved| s.name.to_lowercase() == name.to_lowercase();
                let new = Saved { name: name.clone(), plugins: self.choice.plugins.clone() };
                match self.choice.saved.iter_mut().find(|s| same(s)) {
                    Some(old) => *old = new,
                    None => self.choice.saved.push(new),
                }
                return self.save();
            }
            Turn::Use { name } => {
                let Some(saved) = self.choice.saved.iter().find(|s| s.name == name).cloned() else { return };
                // New keys, so none of them are mistaken for what's there now.
                let first = self.next_key();
                self.choice.plugins = (first..).zip(saved.plugins).map(|(key, p)| Kept { key, trouble: String::new(), ..p }).collect();
                self.turn_on(true);
            }
            Turn::Forget { name } => {
                self.choice.saved.retain(|s| s.name != name);
                return self.save();
            }
        }
        self.fit();
    }

    /// Opens a plugin's own window, or brings it forward.
    fn open(&mut self, key: u32) {
        let (Some(slot), Some(chain)) = (self.loaded.iter().position(|k| *k == key), &mut self.chain) else { return };
        // Windows only lets the app that's being used pass that on.
        #[cfg(windows)]
        unsafe {
            let _ = windows::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(chain.helper_monitor().process_id());
        }
        let result = chain.open_editor(slot);
        if result.as_ref().is_err_and(|e| !is_over(e)) {
            return self.say(format!("{} doesn’t have a window that can be opened.", self.name(key)));
        }
        if self.check(result).is_some() && !self.opened.contains(&key) {
            self.opened.push(key);
        }
    }

    /// Passes on what a plugin said, unless it stopped working.
    fn check<T>(&mut self, result: Result<T, Error>) -> Option<T> {
        match result {
            Ok(said) => Some(said),
            Err(error) => {
                if is_over(&error) {
                    self.recover(&error);
                }
                None
            }
        }
    }

    /// Takes the sound away from the plugins, and waits until it has gone.
    fn let_go(&mut self) {
        let (old, gone) = channel();
        if self.commands.send(Command::Effects(Change { to: None, old })).is_ok() {
            let _ = gone.recv_timeout(Duration::from_secs(1));
        }
    }

    /// Opens, closes and moves plugins until they match what the user chose.
    fn fit(&mut self) {
        if self.chain.is_none() && !(self.choice.on && self.choice.plugins.iter().any(|p| p.trouble.is_empty())) {
            self.show(false);
            return self.save();
        }
        self.show(true);
        self.let_go();
        while let Err((key, error)) = self.try_fit() {
            if is_over(&error) {
                self.forget_chain();
            }
            let Some(plugin) = key.or(self.newest).and_then(|key| self.find(key)).filter(|p| p.trouble.is_empty()) else {
                self.forget_chain();
                self.turn_on(false);
                self.say("Your effects couldn’t be started, so they’ve been turned off.".into());
                break;
            };
            plugin.trouble = in_plain_words(&error).into();
        }
        (self.missed, self.slow) = (0, 0);
        self.save();
        self.show(false);
    }

    fn forget_chain(&mut self) {
        self.chain = None;
        self.dry = Arc::default();
        self.loaded.clear();
        self.opened.clear();
        self.edited = None;
    }

    /// Gives the key of the plugin that it went wrong with.
    fn try_fit(&mut self) -> Result<(), (Option<u32>, Error)> {
        let wanted: Vec<Kept> = self.choice.plugins.iter().filter(|p| self.choice.on && p.trouble.is_empty()).cloned().collect();
        if !self.loaded.iter().any(|key| wanted.iter().any(|p| p.key == *key)) {
            self.forget_chain();
        }
        if wanted.is_empty() {
            return Ok(());
        }
        if let Some(chain) = &mut self.chain {
            chain.stop_realtime().map_err(|e| (None, e))?;
            for slot in (0..self.loaded.len()).rev() {
                let key = self.loaded[slot];
                if !wanted.iter().any(|p| p.key == key) {
                    chain.remove_slot(slot).map_err(|e| (Some(key), e))?;
                    self.loaded.remove(slot);
                    self.opened.retain(|k| *k != key);
                }
            }
        }
        for (to, plugin) in wanted.iter().enumerate() {
            let blame = |e| (Some(plugin.key), e);
            let from = self.loaded.iter().position(|key| *key == plugin.key);
            match (&mut self.chain, from) {
                (Some(_), Some(from)) if from == to => {}
                (Some(chain), Some(from)) => {
                    chain.move_slot(from, to).map_err(blame)?;
                    let key = self.loaded.remove(from);
                    self.loaded.insert(to, key);
                }
                (Some(chain), None) => {
                    self.newest = Some(plugin.key);
                    chain.insert_slot(to, &plugin.slot()).map_err(blame)?;
                    self.loaded.insert(to, plugin.key);
                }
                (None, _) => {
                    self.newest = Some(plugin.key);
                    let mut timeouts = Timeouts::default();
                    timeouts.load = Duration::from_secs(180);
                    // A plugin can't answer while its window has a question or a list of files open.
                    timeouts.control = Duration::from_secs(60 * 60);
                    let mut options = SpawnOptions::new(host(), timeouts);
                    let canceller = ChainCanceller::new();
                    *self.shared.canceller.lock().unwrap() = canceller.clone();
                    options.canceller = Some(canceller.clone());
                    let dry = Arc::downgrade(&self.dry);
                    thread::spawn(move || watch(dry, canceller));
                    self.chain = Some(Chain::spawn(&helper().map_err(blame)?, &[plugin.slot()], &options).map_err(blame)?);
                    self.loaded = vec![plugin.key];
                }
            }
        }
        let chain = self.chain.as_mut().expect("there's at least one plugin");
        let asked = self.controls.asked.load(Relaxed) as usize;
        self.step = self.step.max(step_for(asked));
        let (size, behind) = STEPS[self.step];
        let endpoint = (|| {
            let stereo = vec![Layout::Stereo; self.loaded.len()];
            let mut config = chain.main_bus_config(SAMPLE_RATE as f64, size, Layout::Stereo, &stereo)?;
            config.mode = ProcessMode::Realtime;
            chain.prepare_audio(&config)?;
            let endpoint = chain.realtime_endpoint(&RealtimeConfig::new(size).with_latency(behind).with_fallback(Fallback::Dry))?;
            chain.start_realtime()?;
            Ok(endpoint)
        })()
        .map_err(|e: Error| (slot_of(&e).and_then(|slot| self.loaded.get(slot).copied()), e))?;
        let (old, gone) = channel();
        self.dry.store(0, Relaxed);
        let way = Way { endpoint, size, dry: self.dry.clone(), none: Events::new(), made: Events::for_block() };
        let _ = self.commands.send(Command::Effects(Change { to: Some(Box::new(way)), old }));
        let _ = gone.recv_timeout(Duration::from_secs(1));
        Ok(())
    }

    /// Checks that all is well, and saves what was changed in the plugins' windows.
    fn look_after(&mut self) {
        let Some(chain) = &mut self.chain else { return };
        let Some(status) = chain.realtime_status() else { return };
        if chain.helper_monitor().exit_status().is_some() {
            // Asking anything now says which plugin it was.
            let error = chain.host_bypass(0).err().unwrap_or(Error::Protocol);
            return self.recover(&error);
        }
        if status.stalled >= TICK {
            return; // `watch` deals with it if it goes on
        }
        if status.resync || status.latency_changed {
            let result = chain.resync_realtime();
            self.check(result);
        } else if status.restart_required {
            if let Some(changes) = Some(chain.take_changes()).and_then(|r| self.check(r)) {
                for change in changes.changes {
                    let Some(chain) = &mut self.chain else { return };
                    let result = chain.reprepare_slot(change.slot);
                    self.check(result);
                }
            }
        }
        // It's late a lot, or the sound device has started to ask for more at a time.
        let late = status.missed.saturating_sub(self.missed);
        self.missed = status.missed;
        let short = step_for(self.controls.asked.load(Relaxed) as usize) > self.step;
        self.slow = if late > 20 || short { self.slow + 1 } else { 0 };
        if self.slow > 2 {
            if self.step + 1 < STEPS.len() {
                self.step += 1;
                self.keep();
                return self.fit();
            }
            if self.slow == 3 {
                self.say("Your effects are too much for this PC to keep up with, so you’re hearing some of the sound without them.".into());
            }
        }
        self.watch_windows();
    }

    fn watch_windows(&mut self) {
        if self.opened.is_empty() {
            return;
        }
        let mut closed = false;
        for key in self.opened.clone() {
            let (Some(slot), Some(chain)) = (self.loaded.iter().position(|k| *k == key), &mut self.chain) else { continue };
            let result = chain.take_parameter_events(slot);
            if self.check(result).is_some_and(|batch| !batch.events.is_empty() || batch.dropped > 0) {
                self.edited = Some(Instant::now());
            }
            let Some(chain) = &mut self.chain else { return };
            let result = chain.editor_open(slot);
            if self.check(result) == Some(false) {
                self.opened.retain(|k| *k != key);
                closed = true;
            }
        }
        if closed || self.edited.is_some_and(|at| at.elapsed() > SETTLED) || self.kept.elapsed() > ANYWAY {
            self.keep();
        }
    }

    /// Saves the plugins' own settings.
    fn keep(&mut self) {
        (self.edited, self.kept) = (None, Instant::now());
        let mut changed = false;
        for (slot, key) in self.loaded.clone().into_iter().enumerate() {
            let Some(chain) = &mut self.chain else { return };
            let result = chain.save_state(slot, StatePurpose::Project);
            let Some(state) = self.check(result) else { continue };
            let state = BASE64.encode(state.to_bytes());
            if let Some(plugin) = self.find(key).filter(|p| p.state != state) {
                plugin.state = state;
                changed = true;
            }
        }
        if changed {
            self.save();
        }
    }

    /// Starts the plugins again after one stopped working, or leaves it out if it keeps doing that.
    fn recover(&mut self, error: &Error) {
        let key = slot_of(error).and_then(|slot| self.loaded.get(slot).copied());
        self.forget_chain();
        if self.closing {
            return;
        }
        let again = self.stopped.insert(key.unwrap_or(0), Instant::now()).is_some_and(|last| last.elapsed() < TWICE);
        let name = key.map_or_else(|| "An effect".into(), |key| self.name(key));
        match key.and_then(|key| self.find(key)) {
            _ if !again => self.say(format!("{name} stopped working, so it was opened again.")),
            Some(plugin) => {
                plugin.trouble = "It kept stopping, so it was left out.".into();
                self.say(format!("{name} kept stopping, so it’s been left out."));
            }
            None => {
                self.turn_on(false);
                self.let_go();
                self.say("Your effects kept stopping, so they’ve been turned off.".into());
            }
        }
        self.fit();
    }

    /// Finds the plugins on this PC, on a thread of its own as each new one has to be opened once.
    fn look(&self, again: bool) {
        let Ok(helper) = helper() else { return };
        {
            let mut shown = self.shared.shown.lock().unwrap();
            if shown.looking.is_some() {
                return;
            }
            shown.looking = Some((0, 0));
        }
        let (shared, cache) = (self.shared.clone(), self.folder.join("plugins.json"));
        thread::spawn(move || {
            let scanner = Scanner::new(&helper, &cache).host(host());
            // This much is quick, and opens nothing.
            let known = scanner.discover();
            let total = known.bundles.len();
            shared.show(|shown| (shown.found, shown.unusable, shown.looking) = (effects_in(&known), unusable_in(&known), Some((0, total))));
            let done = Mutex::new(0);
            let try_again: Vec<&Path> = known.bundles.iter().filter(|b| again && is_unusable(&b.outcome)).map(|b| &*b.path).collect();
            for path in try_again {
                let _ = scanner.inspect(path);
            }
            let result = scanner.scan(&|bundle| {
                let mut done = done.lock().unwrap();
                *done += 1;
                shared.show(|shown| {
                    shown.looking = Some((*done, total));
                    add_effects(&mut shown.found, bundle);
                });
            });
            shared.show(|shown| {
                if let Ok(all) = &result {
                    (shown.found, shown.unusable) = (effects_in(all), unusable_in(all));
                }
                shown.looking = None;
            });
        });
    }
}

/// The first of `STEPS` that covers what the sound device asks for in one go.
fn step_for(asked: usize) -> usize {
    STEPS.iter().position(|(size, behind)| size * behind >= asked).unwrap_or(STEPS.len() - 1)
}

/// The ones that change sound, as instruments need notes to play.
fn effects_in(catalog: &Catalog) -> Vec<Found> {
    let mut all = Vec::new();
    catalog.bundles.iter().for_each(|bundle| add_effects(&mut all, bundle));
    all
}

fn add_effects(all: &mut Vec<Found>, bundle: &BundleScan) {
    let added = std::fs::metadata(&bundle.path).and_then(|m| m.created()).ok();
    let added = added.and_then(|at| at.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
    for (plugin, info) in bundle.plugins() {
        let id = plugin.id().class_id().as_str().to_string();
        if matches!(info.kind, PluginKind::Effect | PluginKind::MusicEffect) && !all.iter().any(|f| f.id == id) {
            all.push(Found { name: info.name.clone(), vendor: info.vendor.clone(), kinds: info.categories.clone(), added, path: bundle.path.clone(), id });
        }
    }
}

fn is_unusable(outcome: &ScanOutcome) -> bool {
    !matches!(outcome, ScanOutcome::Found(_) | ScanOutcome::NotInspected | ScanOutcome::Cancelled | ScanOutcome::Skipped | ScanOutcome::Blocked)
}

fn unusable_in(catalog: &Catalog) -> Vec<String> {
    let name = |path: &Path| path.file_stem().map(|n| n.to_string_lossy().into_owned());
    catalog.bundles.iter().filter(|b| is_unusable(&b.outcome)).filter_map(|b| name(&b.path)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plugins_get_enough_time_for_the_sound_device() {
        assert_eq!([0, 441, 512, 513, 882, 2048, 9000].map(step_for), [0, 0, 0, 1, 2, 3, 3]);
        assert!(STEPS.iter().all(|(size, _)| *size <= MOST));
    }

    #[test]
    fn settings_from_before_still_open() {
        let old: Choice = serde_json::from_str(r#"{"plugins":[{"key":3,"name":"Echo","path":"C:/a/Echo.CLAP","id":"x","on":true}]}"#).unwrap();
        assert!(old.on && old.saved.is_empty() && old.plugins[0].trouble.is_empty());
        let slot = old.plugins[0].slot();
        assert!(slot.state.is_none() && !slot.host_bypass);
        assert_eq!(slot.plugin, PluginRef::clap("C:/a/Echo.CLAP", "x"));
    }
}
