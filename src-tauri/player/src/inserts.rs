//! The user's own plugins on the studio's tracks and groups. Each track that has any gets a process of its own to
//! run them in, so one that crashes only takes that track's effects with it, and they're opened again. What's
//! wanted is the screen's to say, as it's part of the groove. This makes it so, and says what the user has
//! changed in the plugins' own windows.

use std::{
    collections::{BTreeMap, HashMap, HashSet},
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering::Relaxed},
        mpsc::{channel, Receiver, RecvTimeoutError, Sender},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

use anyhow::{anyhow, Result};
use groovebox_engine::{
    deck::{Command, Controls},
    rack::{Beat, Change, Effects, MOST},
    score::Turn,
    SAMPLE_RATE,
};
use plughost::{Chain, ChainCanceller, Error, Events, Fallback, Layout, ParameterEvent, ProcessMode, RealtimeConfig, SpawnOptions, StatePurpose, Timeouts};
use serde::{Deserialize, Serialize};

use crate::moves::{own_of, said, with_own, Hand, Moved, Moves, Program, Shelf};
use crate::rack::{context, helper, host, in_plain_words, is_over, late, late_synth, read_state, slot_of, step_for, watch, write_state, Kept, Steps, Way, ANYWAY, QUICK, SETTLED, STEPS, TICK, TWICE};

/// How long they have to say what they're set to, before the groove is saved without it.
const PATIENCE: Duration = Duration::from_secs(4);
/// How often knobs that are on the screen are looked at while they may be turning.
const LIVELY: Duration = Duration::from_millis(80);
/// How long they may go on turning after the last that was heard of it.
const LIVELY_FOR: Duration = Duration::from_secs(2);
/// A setting with more steps than this is a knob, and not a list to choose from.
const MOST_CHOICES: u32 = 128;
/// How long nobody has touched the PC before a synth's open window doesn't matter, in milliseconds.
#[cfg(windows)]
const AWAY: u32 = 5 * 60 * 1000;
/// With more tracks than this, the ones that are playing are closed while a song is finished, to have the room.
const ROOMY: usize = 6;

/// Two of them can't be one after the other, as the second would have nothing to do with what the first plays.
const NOT_FIRST: &str = "There can be one synth here, with effects after it. To play two together, put them side by side.";

/// The effects that are wanted on a track, in order. If there's a synth it's the first, and what's on the track goes
/// beside it. One with chains side by side has several of these: for what comes
/// before them, for each chain, and for what comes after. To this they're all tracks of their own.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Wanted {
    /// The track's number, as `console::Strip` has it, or a `Split`'s or a `Lane`'s.
    pub id: u32,
    pub effects: Vec<Kept>,
    /// What moves their knobs, for a song that's being finished. While they play, `Inserts::set_moves` says.
    #[serde(default)]
    pub moves: Vec<Moved>,
}

/// How a track's effects are doing.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Shown {
    pub id: u32,
    /// They're being opened.
    pub busy: bool,
    /// How much later its sound comes out, in milliseconds.
    pub delay: f32,
    /// Why some were left out, by their keys.
    pub trouble: BTreeMap<u32, String>,
}

/// What a plugin is set to now.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Setting {
    pub id: u32,
    pub key: u32,
    pub state: String,
    /// The user did it, and not only the plugin.
    pub touched: bool,
}

/// One of a plugin's own settings. They all go from 0 to 1, and only the plugin knows what that means.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Knob {
    pub id: u64,
    pub name: String,
    /// How many steps it has after the first, or 0 if it goes smoothly.
    pub steps: u32,
    /// What it's at in a new one.
    pub plain: Option<f64>,
}

/// Up to eight that the plugin itself says go together.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Page {
    pub name: String,
    pub knobs: Vec<u64>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Knobs {
    pub knobs: Vec<Knob>,
    pub pages: Vec<Page>,
}

/// Where a knob is, and how the plugin says that.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Reading {
    pub knob: u64,
    pub value: f64,
    pub text: String,
}

/// What there is to choose from, for a knob that isn't really one.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Choices {
    pub knob: u64,
    pub all: Vec<(f64, String)>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Shows {
    pub readings: Vec<Reading>,
    pub choices: Vec<Choices>,
}

/// What has happened to a plugin's knobs.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Turned {
    pub id: u32,
    pub key: u32,
    pub readings: Vec<Reading>,
    /// The last one that was turned in its own window.
    pub touched: Option<u64>,
    /// It has other knobs now, or they've other names.
    pub anew: bool,
}

#[derive(Debug)]
pub enum News {
    Turned(Turned),
    Shown(Vec<Shown>),
    Set(Setting),
    /// Something the user should know.
    Say(String),
}

enum Ask {
    Fit(Vec<Kept>),
    /// There's a new score, which may have nothing on this track yet.
    Again,
    Open(u32),
    Keep(Sender<Vec<Setting>>),
    Knobs(u32, Sender<Knobs>),
    /// Says where these are now, and goes on saying it.
    Watch { key: u32, knobs: Vec<u64>, by: u32, back: Sender<Shows> },
    Turn { key: u32, knob: u64, value: f64 },
    /// What moves their knobs from now on.
    Move(Vec<Moved>),
}

struct Shared {
    controls: Arc<Controls>,
    commands: Sender<Command>,
    tell: Box<dyn Fn(News) + Send + Sync>,
    shown: Mutex<BTreeMap<u32, Shown>>,
    /// Held while plugins are being opened, as many at once would only be in each other's way.
    opening: Mutex<()>,
    /// The processes that have plugins' windows open, by the track they're on.
    windows: Mutex<BTreeMap<u32, u32>>,
}

impl Shared {
    fn show(&self, id: u32, change: impl FnOnce(&mut Shown)) {
        let all = {
            let mut shown = self.shown.lock().unwrap();
            let one = shown.entry(id).or_insert_with(|| Shown { id, ..Shown::default() });
            let before = one.clone();
            change(one);
            if *one == before {
                return;
            }
            shown.values().cloned().collect()
        };
        (self.tell)(News::Shown(all));
    }

    fn forget(&self, id: u32) {
        let all = {
            let mut shown = self.shown.lock().unwrap();
            shown.remove(&id);
            shown.values().cloned().collect()
        };
        (self.tell)(News::Shown(all));
    }
}

struct Track {
    asks: Sender<Ask>,
    /// The track has gone, or has no effects any more, so nothing about them is news.
    gone: Arc<AtomicBool>,
    /// Ends whatever its plugins are in the middle of.
    canceller: Arc<Mutex<ChainCanceller>>,
    thread: Option<thread::JoinHandle<()>>,
}

#[derive(Default)]
struct Tracks {
    all: HashMap<u32, Track>,
    wanted: Vec<Wanted>,
    /// What moves the knobs in each place.
    moves: HashMap<u32, Vec<Moved>>,
}

/// All of the studio's plugins.
pub struct Inserts {
    shared: Arc<Shared>,
    tracks: Mutex<Tracks>,
}

impl Inserts {
    pub fn new(controls: Arc<Controls>, commands: Sender<Command>, tell: impl Fn(News) + Send + Sync + 'static) -> Self {
        Self { shared: Arc::new(Shared { controls, commands, tell: Box::new(tell), shown: Mutex::default(), opening: Mutex::default(), windows: Mutex::default() }), tracks: Mutex::default() }
    }

    /// Has just these. Tracks that aren't said have none.
    pub fn set(&self, wanted: Vec<Wanted>) {
        let mut tracks = self.tracks.lock().unwrap();
        self.fit(&mut tracks, wanted);
    }

    fn fit(&self, tracks: &mut Tracks, wanted: Vec<Wanted>) {
        tracks.all.retain(|id, track| {
            let stays = wanted.iter().any(|w| w.id == *id && !w.effects.is_empty());
            if !stays {
                track.gone.store(true, Relaxed);
                self.shared.forget(*id); // and letting go of the way to ask ends it
            }
            stays
        });
        for Wanted { id, effects, .. } in wanted.iter().filter(|w| !w.effects.is_empty()) {
            let moves = &tracks.moves;
            let track = tracks.all.entry(*id).or_insert_with(|| {
                let track = Worker::start(*id, self.shared.clone());
                if let Some(moves) = moves.get(id) {
                    let _ = track.asks.send(Ask::Move(moves.clone()));
                }
                track
            });
            let _ = track.asks.send(Ask::Fit(effects.clone()));
        }
        tracks.wanted = wanted;
    }

    /// Has just these move the plugins' knobs. It's told apart from the plugins, as it changes all the time while
    /// something is turned, and what they're set to can be a lot.
    pub fn set_moves(&self, moves: Vec<Moves>) {
        let mut tracks = self.tracks.lock().unwrap();
        let moves: HashMap<u32, Vec<Moved>> = moves.into_iter().map(|m| (m.id, m.moves)).collect();
        for (id, track) in &tracks.all {
            let now = moves.get(id).map_or(&[][..], Vec::as_slice);
            if now != tracks.moves.get(id).map_or(&[][..], Vec::as_slice) {
                let _ = track.asks.send(Ask::Move(now.to_vec()));
            }
        }
        tracks.moves = moves;
    }

    /// There's a new score, so those that couldn't be put on a track yet can try again.
    pub(crate) fn again(&self) {
        for track in self.tracks.lock().unwrap().all.values() {
            let _ = track.asks.send(Ask::Again);
        }
    }

    /// Opens a plugin's own window, or brings it forward.
    pub fn open(&self, id: u32, key: u32) {
        if let Some(track) = self.tracks.lock().unwrap().all.get(&id) {
            let _ = track.asks.send(Ask::Open(key));
        }
    }

    /// The settings of a plugin that can be turned. There's nothing if it isn't open.
    pub fn knobs(&self, id: u32, key: u32) -> Option<Knobs> {
        self.answer(id, |back| Ask::Knobs(key, back))
    }

    /// Tells of these of a plugin's knobs from now on, and of no others. Gives back where they are. With none it stops,
    /// unless another than `by` has asked since.
    pub fn watch(&self, id: u32, key: u32, knobs: Vec<u64>, by: u32) -> Option<Shows> {
        self.answer(id, |back| Ask::Watch { key, knobs, by, back })
    }

    /// Turns one, as if it was in the plugin's own window.
    pub fn turn(&self, id: u32, key: u32, knob: u64, value: f64) {
        if let Some(track) = self.tracks.lock().unwrap().all.get(&id).filter(|_| value.is_finite()) {
            let _ = track.asks.send(Ask::Turn { key, knob, value: value.clamp(0.0, 1.0) });
        }
    }

    fn answer<T>(&self, id: u32, ask: impl FnOnce(Sender<T>) -> Ask) -> Option<T> {
        let (send, back) = channel();
        self.tracks.lock().unwrap().all.get(&id)?.asks.send(ask(send)).ok()?;
        back.recv_timeout(PATIENCE).ok()
    }

    /// Presses a key on the synths in these places, or lets go of it if `loud` is 0.
    pub fn note(&self, ids: &[u32], key: u8, loud: f32) {
        if key < 128 {
            ids.iter().for_each(|id| _ = self.shared.commands.send(Command::Studio(Turn::Note { id: *id, key, loud })));
        }
    }

    /// The track that's being played by hand, which is heard as soon as it can be. It lets go of every key.
    pub fn live(&self, track: Option<u32>) {
        let _ = self.shared.commands.send(Command::Studio(Turn::Live(track)));
    }

    /// Whether one of the plugins' windows is in front, and nothing is being typed in it as far as Windows can tell.
    /// The computer's keys go there then, and not to the app.
    pub fn in_front(&self) -> bool {
        in_front(&self.shared.windows.lock().unwrap())
    }

    pub fn shown(&self) -> Vec<Shown> {
        self.shared.shown.lock().unwrap().values().cloned().collect()
    }

    /// What was changed in the plugins' windows and hasn't been told yet. One that's stuck isn't waited for.
    pub fn keep(&self) -> Vec<Setting> {
        Self::kept(&self.tracks.lock().unwrap())
    }

    fn kept(tracks: &Tracks) -> Vec<Setting> {
        let (send, back) = channel();
        let waiting = tracks.all.values().filter(|t| t.asks.send(Ask::Keep(send.clone())).is_ok()).count();
        let until = Instant::now() + PATIENCE;
        (0..waiting).map_while(|_| back.recv_timeout(until.saturating_duration_since(Instant::now())).ok()).flatten().collect()
    }

    /// Closes all of them, and doesn't wait for one that's stuck.
    pub fn close(&self) {
        Self::close_all(&mut self.tracks.lock().unwrap());
        self.shared.shown.lock().unwrap().clear();
    }

    fn close_all(tracks: &mut Tracks) {
        let all: Vec<Track> = tracks.all.drain().map(|(_, track)| track).collect();
        all.iter().for_each(|track| track.gone.store(true, Relaxed));
        let until = Instant::now() + PATIENCE;
        let ending: Vec<_> = all.into_iter().map(|Track { canceller, thread, .. }| (canceller, thread)).collect();
        for (canceller, thread) in ending {
            let Some(thread) = thread else { continue };
            while !thread.is_finished() && Instant::now() < until {
                thread::sleep(Duration::from_millis(10));
            }
            if !thread.is_finished() {
                canceller.lock().unwrap().cancel();
            }
        }
        tracks.wanted.clear();
    }

    /// Runs `with` with these on hand to be waited for, to finish a song. An error is in words for the user.
    pub(crate) fn finish<T>(&self, wanted: &[Wanted], with: impl FnOnce(Vec<(u32, Box<dyn Effects>)>) -> T) -> Result<T> {
        let trouble: HashMap<u32, Vec<u32>> = self.shown().into_iter().map(|s| (s.id, s.trouble.into_keys().collect())).collect();
        let used: Vec<(u32, &[Moved], Vec<Kept>)> = wanted
            .iter()
            .map(|w| (w.id, &w.moves[..], w.effects.iter().filter(|e| (e.on || e.synth) && !trouble.get(&w.id).is_some_and(|t| t.contains(&e.key))).cloned().collect::<Vec<_>>()))
            .filter(|(_, _, effects)| !effects.is_empty())
            .collect();
        if used.is_empty() {
            return Ok(with(Vec::new()));
        }
        // With many, the ones that are playing make way, and nothing may open them meanwhile.
        let mut playing = (used.len() > ROOMY).then(|| self.tracks.lock().unwrap()).map(|tracks| (tracks.wanted.clone(), tracks));
        if let Some((_, tracks)) = &mut playing {
            Self::close_all(tracks);
        }
        let failed: Arc<Mutex<Option<String>>> = Arc::default();
        let made = used.iter().map(|(id, moves, effects)| Ok((*id, Sure::open(effects, moves, failed.clone())?))).collect::<Result<Vec<_>>>().map(with);
        if let Some((wanted, mut tracks)) = playing {
            self.fit(&mut tracks, wanted);
        }
        let made = made?;
        let failed = failed.lock().unwrap().take();
        match failed {
            Some(why) => Err(anyhow!(why)),
            None => Ok(made),
        }
    }
}

impl Drop for Inserts {
    fn drop(&mut self) {
        self.close();
    }
}

fn options(canceller: Option<ChainCanceller>) -> SpawnOptions {
    let mut timeouts = Timeouts::default();
    timeouts.load = Duration::from_secs(180);
    if canceller.is_some() {
        // A plugin can't answer while its window has a question or a list of files open.
        timeouts.control = Duration::from_secs(60 * 60);
    }
    let mut options = SpawnOptions::new(host(), timeouts);
    options.canceller = canceller;
    options
}

/// Plugins that are waited for.
struct Sure {
    chain: Chain,
    names: Vec<String>,
    failed: Arc<Mutex<Option<String>>>,
    beat: Option<Beat>,
    none: Events,
    made: Events,
    /// The first one is a synth.
    plays: bool,
    hand: Hand,
}

impl Sure {
    fn open(effects: &[Kept], moves: &[Moved], failed: Arc<Mutex<Option<String>>>) -> Result<Box<dyn Effects>> {
        let plays = effects.first().is_some_and(|e| e.synth);
        let names: Vec<String> = effects.iter().map(|e| e.name.clone()).collect();
        let slots: Vec<_> = effects.iter().map(Kept::slot).collect();
        let (chain, hand) = (|| {
            let mut chain = Chain::spawn(&helper()?, &slots, &options(None))?;
            let mut config = chain.main_bus_config(SAMPLE_RATE as f64, MOST, given(plays), &vec![Layout::Stereo; slots.len()])?;
            config.mode = ProcessMode::Offline;
            chain.prepare_audio(&config)?;
            for (slot, effect) in effects.iter().enumerate() {
                put_back(&mut chain, slot, &effect.state)?;
            }
            let slot = |key| effects.iter().position(|e| e.key == key);
            let mut own = HashMap::new();
            for m in moves {
                let Some(slot) = slot(m.key) else { continue };
                if let Some(at) = chain.parameter_value(slot, m.knob)? {
                    own.insert((m.key, m.knob), at);
                }
            }
            let program = Program::new(moves, slot, |key, knob| own.get(&(key, knob)).copied());
            Ok((chain, Hand::new(Arc::default(), program)))
        })()
        .map_err(|e: Error| anyhow!("{} couldn’t be opened, so it wasn’t finished. Turn that effect off or try again.", blamed(&names, &e)))?;
        Ok(Box::new(Self { chain, names, failed, beat: None, none: Events::new(), made: Events::for_block(), plays, hand }))
    }
}

/// Puts the knobs that something moves where the user had them, as what a plugin says of itself may be from the middle
/// of a sweep. One that it doesn't have any more isn't a reason to stop.
fn put_back(chain: &mut Chain, slot: usize, state: &str) -> Result<(), Error> {
    for (knob, at) in own_of(state) {
        chain.set_parameter(slot, knob, at).or_else(|e| if is_over(&e) { Err(e) } else { Ok(()) })?;
    }
    Ok(())
}

/// What the first plugin is given.
fn given(plays: bool) -> Layout {
    if plays { Layout::None } else { Layout::Stereo }
}

fn blamed(names: &[String], error: &Error) -> String {
    let name = slot_of(error).and_then(|slot| names.get(slot)).or(if names.len() == 1 { names.first() } else { None });
    name.cloned().unwrap_or_else(|| format!("One of {}", names.join(", ")))
}

impl Effects for Sure {
    fn size(&self) -> usize {
        MOST
    }

    fn late(&self) -> usize {
        // A synth's sound is there straight away.
        let waits = if self.plays { 0 } else { MOST };
        waits + self.chain.latency() as usize
    }

    fn plays(&self) -> bool {
        self.plays
    }

    fn place(&mut self, beat: Beat) {
        self.beat = Some(beat);
    }

    fn run(&mut self, sound: [&[f32]; 2], [left, right]: [&mut [f32]; 2]) -> bool {
        // Once one has failed the rest doesn't matter.
        let mut failed = self.failed.lock().unwrap();
        if failed.is_none() {
            let points = self.hand.next(MOST, self.beat);
            if let Err(e) = self.chain.process_audio_f32(&context(MOST, self.beat), if self.plays { &[] } else { &sound }, &mut [left, right], points, &self.none, &mut self.made) {
                *failed = Some(format!("{} stopped working, so it wasn’t finished. Turn that effect off or try again.", blamed(&self.names, &e)));
            }
        }
        true
    }

    fn sure(&self) -> bool {
        true
    }
}

#[cfg(windows)]
fn in_front(windows: &BTreeMap<u32, u32>) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId, GUITHREADINFO};
    if windows.is_empty() {
        return false;
    }
    let mut process = 0;
    let mut info = GUITHREADINFO { cbSize: size_of::<GUITHREADINFO>() as u32, ..Default::default() };
    unsafe {
        let thread = GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut process));
        // Somewhere to type has a caret.
        windows.values().any(|p| *p == process) && !(GetGUIThreadInfo(thread, &mut info).is_ok() && !info.hwndCaret.is_invalid())
    }
}
#[cfg(not(windows))]
fn in_front(_: &BTreeMap<u32, u32>) -> bool {
    false
}

/// Whether anyone has touched the PC lately. If not, a window that was left open doesn't keep it awake.
fn anyone_here() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::{System::SystemInformation::GetTickCount, UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO}};
        let mut last = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        !GetLastInputInfo(&mut last).as_bool() || GetTickCount().wrapping_sub(last.dwTime) < AWAY
    }
    #[cfg(not(windows))]
    true
}

/// Where the user has the knobs of this plugin that are being moved.
fn own(held: &HashMap<(u32, u64), f64>, key: u32) -> impl Iterator<Item = (u64, f64)> + '_ {
    held.iter().filter(move |((k, _), _)| *k == key).map(|((_, knob), own)| (*knob, *own))
}

/// Looks after one track's plugins.
struct Worker {
    id: u32,
    shared: Arc<Shared>,
    gone: Arc<AtomicBool>,
    canceller: Arc<Mutex<ChainCanceller>>,
    wanted: Vec<Kept>,
    trouble: BTreeMap<u32, String>,
    chain: Option<Chain>,
    /// The keys of the plugins in the chain, in order.
    loaded: Vec<u32>,
    /// What each is set to, as it said it last.
    states: HashMap<u32, String>,
    /// What was told of each that the groove hasn't said back yet.
    told: HashMap<u32, Vec<String>>,
    /// What each was set to before anyone touched it, if it was new.
    first: HashMap<u32, String>,
    /// Ones that have to be opened again, to be as they are when they're new.
    anew: Vec<u32>,
    /// The last one that was opened, which gets the blame if nothing else is known.
    newest: Option<u32>,
    /// The ones whose windows are open.
    opened: Vec<u32>,
    /// Its first plugin is a synth and there's a window open, so that may be played with the mouse. The sound thread has this too.
    awake: Arc<AtomicBool>,
    /// When a setting was last changed in one, if that hasn't been told.
    edited: HashMap<u32, Instant>,
    kept: Instant,
    /// The knobs that are on the screen, by their plugin.
    watched: HashMap<u32, (u32, Vec<u64>)>,
    /// Where each of those was when it was told last.
    seen: HashMap<(u32, u64), f64>,
    /// How far they've been turned on the screen, if that hasn't been done yet.
    turns: Vec<(u32, u64, f64)>,
    /// What moves their knobs.
    moves: Vec<Moved>,
    /// Where the user has each of those that's being moved, by its plugin, as asking the plugin says where it is in the middle of that.
    held: HashMap<(u32, u64), f64>,
    /// Those that the user has hold of in the plugin's own window.
    gripped: HashSet<(u32, u64)>,
    /// The way to tell the sound thread how to move them.
    shelf: Arc<Shelf>,
    /// When a knob last turned, there or in a plugin's window.
    turned: Option<Instant>,
    /// When this last checked that all is well.
    looked: Instant,
    /// Which of `STEPS` is in use.
    step: usize,
    /// The first one that's loaded is a synth.
    plays: bool,
    /// How many times the plugins had been late when this last looked, and how many looks in a row that was a lot.
    missed: u64,
    slow: u32,
    /// How many frames have played since they last gave any back.
    dry: Arc<AtomicU32>,
    /// How many frames late their sound is. The sound thread has this too, as long as they're on the track.
    late: Arc<AtomicU32>,
    /// When each plugin last stopped by itself. 0 is for when it isn't known which one it was.
    stopped: HashMap<u32, Instant>,
}

impl Worker {
    fn start(id: u32, shared: Arc<Shared>) -> Track {
        let (asks, asked) = channel();
        let canceller = Arc::new(Mutex::new(ChainCanceller::new()));
        let gone = Arc::new(AtomicBool::new(false));
        let worker = Self {
            id, shared, gone: gone.clone(), canceller: canceller.clone(), wanted: Vec::new(), trouble: BTreeMap::new(), chain: None, loaded: Vec::new(), states: HashMap::new(), told: HashMap::new(), first: HashMap::new(), anew: Vec::new(), newest: None, opened: Vec::new(), awake: Arc::default(),
            edited: HashMap::new(), kept: Instant::now(), watched: HashMap::new(), seen: HashMap::new(), turns: Vec::new(), moves: Vec::new(), held: HashMap::new(), gripped: HashSet::new(), shelf: Arc::default(), turned: None, looked: Instant::now(), step: 0, plays: false, missed: 0, slow: 0, dry: Arc::default(), late: Arc::default(), stopped: HashMap::new(),
        };
        Track { asks, gone, canceller, thread: Some(thread::spawn(move || worker.run(asked))) }
    }

    fn run(mut self, asks: Receiver<Ask>) {
        loop {
            // However many there are of one knob, only the last matters.
            let wait = if !self.turns.is_empty() { Duration::ZERO } else if self.is_lively() { LIVELY } else { TICK };
            let ask = asks.recv_timeout(wait);
            if !matches!(ask, Ok(Ask::Turn { .. })) {
                self.turn();
            }
            match ask {
                Ok(Ask::Turn { key, knob, value }) => {
                    self.turns.retain(|(k, n, _)| (*k, *n) != (key, knob));
                    self.turns.push((key, knob, value));
                }
                Ok(Ask::Knobs(key, back)) => {
                    if let Some(knobs) = self.knobs(key) {
                        let _ = back.send(knobs);
                    }
                }
                Ok(Ask::Watch { key, knobs, by, back }) => {
                    if let Some(shows) = self.watch(key, knobs, by) {
                        let _ = back.send(shows);
                    }
                }
                Ok(Ask::Fit(wanted)) => {
                    self.want(wanted);
                    self.show(false);
                }
                Ok(Ask::Move(moves)) => {
                    self.moves = moves;
                    self.hold();
                }
                Ok(Ask::Again) => self.offer_again(),
                Ok(Ask::Open(key)) => self.open(key),
                Ok(Ask::Keep(back)) => {
                    let _ = back.send(self.keep());
                }
                Err(RecvTimeoutError::Timeout) => self.follow(),
                Err(RecvTimeoutError::Disconnected) => {
                    let shared = self.shared.clone();
                    // So this doesn't take off what another has just put on, if the effects are wanted again.
                    let _turn = shared.opening.lock().unwrap_or_else(|e| e.into_inner());
                    self.let_go();
                    self.opened.clear();
                    self.see_windows();
                    self.chain = None;
                    return;
                }
            }
            if self.looked.elapsed() >= TICK {
                self.looked = Instant::now();
                self.look_after();
            }
        }
    }

    /// What they can be given at a time.
    fn steps(&self) -> &'static Steps {
        if self.plays { &QUICK } else { &STEPS }
    }

    fn late(&self, chain: &Chain) -> u32 {
        if self.plays { late_synth(self.step, chain) } else { late(self.step, chain) }
    }

    fn show(&self, busy: bool) {
        if self.gone.load(Relaxed) {
            return;
        }
        let delay = self.chain.as_ref().map_or(0.0, |chain| self.late(chain) as f32 * 1000.0 / SAMPLE_RATE as f32);
        self.shared.show(self.id, |shown| (shown.busy, shown.delay, shown.trouble) = (busy, delay, self.trouble.clone()));
    }

    fn say(&self, text: String) {
        (self.shared.tell)(News::Say(text));
    }

    fn name(&self, key: u32) -> String {
        self.wanted.iter().find(|p| p.key == key).map_or_else(|| "A plugin".into(), |p| p.name.clone())
    }

    /// Those that work, as they should be now.
    fn working(&self) -> Vec<Kept> {
        self.wanted.iter().filter(|p| !self.trouble.contains_key(&p.key)).cloned().collect()
    }

    fn want(&mut self, wanted: Vec<Kept>) {
        let last = std::mem::replace(&mut self.wanted, wanted);
        let before = |key: u32| last.iter().find(|p| p.key == key);
        // Turning one that was left out off or on has another go at it.
        let again: Vec<u32> = self.wanted.iter().filter(|p| before(p.key).is_none_or(|b| b.on != p.on)).map(|p| p.key).collect();
        self.trouble.retain(|key, _| self.wanted.iter().any(|p| p.key == *key) && !again.contains(key));
        // A synth that isn't first is left out for as long as it's so.
        self.trouble.retain(|_, why| why != NOT_FIRST);
        for p in self.wanted.iter().skip(1).filter(|p| p.synth) {
            self.trouble.entry(p.key).or_insert_with(|| NOT_FIRST.into());
        }
        let mut set = Vec::new();
        for p in &self.wanted {
            let Some(before) = before(p.key) else {
                // It's new, or back, and is as the groove has it.
                self.states.remove(&p.key);
                self.told.remove(&p.key);
                continue;
            };
            // What only comes back from here isn't a change: the plugin may have moved on since it was told.
            if let Some(told) = self.told.get_mut(&p.key) {
                if let Some(at) = told.iter().position(|t| *t == p.state).filter(|_| before.state != p.state) {
                    told.drain(..=at);
                    continue;
                }
            }
            let to = if p.state.is_empty() { self.first.get(&p.key) } else { Some(&p.state) };
            if to.is_none() && before.state != p.state {
                self.states.remove(&p.key);
                self.anew.push(p.key);
            }
            if let Some(to) = to.filter(|to| before.state != p.state && self.states.get(&p.key) != Some(to)) {
                set.push((p.key, to.clone()));
            }
        }
        let switched: Vec<(u32, bool)> = self.wanted.iter().filter(|p| before(p.key).is_some_and(|b| b.on != p.on)).map(|p| (p.key, p.on)).collect();
        for (key, to) in set {
            self.states.insert(key, to.clone());
            let (Some(slot), Some(state)) = (self.slot(key), read_state(&to)) else { continue };
            let held: Vec<u64> = self.held.keys().filter(|(k, _)| *k == key).map(|(_, knob)| *knob).collect();
            if !held.is_empty() {
                // It has to stand still for this, or what it's put back to is lost in the movement.
                self.shelf.put(Program::default());
                self.wait_until_still();
            }
            let Some(chain) = &mut self.chain else { continue };
            let result = chain.restore_state(slot, &state, StatePurpose::Project).and_then(|()| put_back(chain, slot, &to));
            if result.as_ref().is_err_and(|e| !is_over(e)) {
                self.say(format!("{} couldn’t be put back as it was.", self.name(key)));
            }
            if self.check(result).is_some() {
                self.turned = Some(Instant::now()); // all of its knobs may have
                self.edited.remove(&key);
                for knob in held {
                    let Some(chain) = &mut self.chain else { break };
                    let own = chain.parameter_value(slot, knob);
                    if let Some(own) = self.check(own).flatten() {
                        self.held.insert((key, knob), own);
                    }
                }
                self.look_at(key, true);
            }
            self.tell_hand();
        }
        for (key, on) in switched {
            let (Some(slot), Some(chain)) = (self.slot(key), &mut self.chain) else { continue };
            let result = chain.set_host_bypass(slot, !on);
            self.check(result);
        }
        if !self.anew.is_empty() || self.loaded != self.working().iter().map(|p| p.key).collect::<Vec<_>>() {
            self.keep_quietly();
            self.anew.iter().for_each(|key| _ = self.states.remove(key));
            self.fit();
        }
    }

    fn slot(&self, key: u32) -> Option<usize> {
        self.loaded.iter().position(|k| *k == key)
    }

    /// Opens a plugin's own window, or brings it forward.
    fn open(&mut self, key: u32) {
        let (Some(slot), Some(chain)) = (self.slot(key), &mut self.chain) else { return };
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
        self.see_windows();
    }

    /// Has the synth go on for as long as it can be played from its own window.
    fn see_windows(&self) {
        let process = self.chain.as_ref().filter(|_| !self.opened.is_empty()).map(|chain| chain.helper_monitor().process_id());
        let mut windows = self.shared.windows.lock().unwrap();
        match process {
            Some(process) => _ = windows.insert(self.id, process),
            None => _ = windows.remove(&self.id),
        }
        drop(windows);
        let awake = self.plays && process.is_some() && anyone_here();
        if !self.awake.swap(awake, Relaxed) && awake {
            self.wake();
        }
    }

    fn wake(&self) {
        let _ = self.shared.commands.send(Command::Studio(Turn::Wake(self.id)));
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

    /// Puts other plugins on the track, or none, and waits until the old ones have gone.
    fn put(&self, to: Option<Box<dyn Effects>>) {
        let (old, gone) = channel();
        if self.shared.commands.send(Command::Studio(Turn::Effects { id: self.id, change: Change { to, old } })).is_ok() {
            let _ = gone.recv_timeout(Duration::from_secs(1));
        }
    }

    /// Whether the sound thread has them. It gives them back if the track isn't there.
    fn is_on(&self) -> bool {
        Arc::strong_count(&self.late) > 1
    }

    fn let_go(&self) {
        if self.is_on() {
            self.put(None);
        }
    }

    fn offer_again(&mut self) {
        if self.chain.is_none() || self.is_on() {
            return;
        }
        let result = self.offer();
        self.check(result);
    }

    /// Starts the chain as it is, and puts it on the track.
    fn offer(&mut self) -> Result<(), Error> {
        let (size, behind) = self.steps()[self.step];
        let fallback = if self.plays { Fallback::Silence } else { Fallback::Dry };
        let Some(chain) = &mut self.chain else { return Ok(()) };
        chain.stop_realtime()?;
        let endpoint = chain.realtime_endpoint(&RealtimeConfig::new(size).with_latency(behind).with_fallback(fallback))?;
        chain.start_realtime()?;
        self.dry.store(0, Relaxed);
        let late = self.chain.as_ref().map_or(0, |chain| self.late(chain));
        self.late = Arc::new(AtomicU32::new(late)); // the old ones still have theirs
        self.shelf = Arc::default();
        let hand = Hand::new(self.shelf.clone(), self.program());
        self.put(Some(Box::new(Way::new(endpoint, size, self.late.clone(), self.dry.clone(), self.plays).while_awake(self.awake.clone()).moved_by(hand))));
        if self.awake.load(Relaxed) {
            self.wake();
        }
        Ok(())
    }

    /// Opens, closes and moves plugins until they're the ones that are wanted.
    fn fit(&mut self) {
        self.show(true);
        let shared = self.shared.clone();
        let _turn = shared.opening.lock().unwrap_or_else(|e| e.into_inner());
        while let Err((key, error)) = self.try_fit() {
            if is_over(&error) {
                self.forget_chain();
            }
            let blamed = key.or(self.newest).filter(|key| self.working().iter().any(|p| p.key == *key));
            // If nobody knows which it is, none of them can be used.
            let left_out = blamed.map_or_else(|| self.working().iter().map(|p| p.key).collect(), |key| vec![key]);
            for key in left_out {
                self.trouble.insert(key, in_plain_words(&error).into());
            }
        }
        (self.missed, self.slow) = (0, 0);
        self.show(false);
    }

    fn forget_chain(&mut self) {
        self.let_go();
        self.chain = None;
        self.dry = Arc::default();
        self.late = Arc::default();
        self.loaded.clear();
        self.opened.clear();
        self.edited.clear();
        self.seen.clear();
        self.turns.clear();
        self.held.clear();
        self.gripped.clear();
        self.see_windows();
    }

    // ---- What moves its knobs ----

    fn program(&self) -> Program {
        Program::new(&self.moves, |key| self.slot(key), |key, knob| self.held.get(&(key, knob)).copied())
    }

    fn tell_hand(&self) {
        self.shelf.put(self.program());
    }

    /// Notes where the user has the knobs that are to be moved, before that begins, and puts back those that aren't any more.
    fn hold(&mut self) {
        let moved: HashSet<(u32, u64)> = self.moves.iter().map(|m| (m.key, m.knob)).collect();
        for (key, knob) in &moved {
            if self.held.contains_key(&(*key, *knob)) {
                continue;
            }
            let (Some(slot), Some(chain)) = (self.slot(*key), &mut self.chain) else { continue };
            let own = chain.parameter_value(slot, *knob);
            if let Some(own) = self.check(own).flatten() {
                self.held.insert((*key, *knob), own);
            }
        }
        let over: Vec<_> = self.held.iter().filter(|(which, _)| !moved.contains(which)).map(|(which, own)| (*which, *own)).collect();
        over.iter().for_each(|(which, _)| _ = self.held.remove(which));
        self.tell_hand();
        if over.is_empty() {
            return;
        }
        self.wait_until_still();
        for ((key, knob), own) in over {
            let (Some(slot), Some(chain)) = (self.slot(key), &mut self.chain) else { continue };
            let result = chain.set_parameter(slot, knob, own);
            self.check(result);
        }
    }

    /// Waits until the plugins have had all that was on its way to them. If nothing is playing, nothing is.
    fn wait_until_still(&self) {
        if !self.is_on() {
            return;
        }
        let until = Instant::now() + Duration::from_millis(80);
        while !self.shelf.is_taken() {
            if Instant::now() > until {
                return;
            }
            thread::sleep(Duration::from_millis(4));
        }
        let (size, behind) = self.steps()[self.step];
        thread::sleep(Duration::from_secs_f64((size * (behind + 2)) as f64 / f64::from(SAMPLE_RATE)));
    }

    // ---- Its knobs on the screen ----

    fn is_lively(&self) -> bool {
        !self.watched.is_empty() && self.turned.is_some_and(|at| at.elapsed() < LIVELY_FOR)
    }

    fn knobs(&mut self, key: u32) -> Option<Knobs> {
        let (slot, chain) = (self.slot(key)?, self.chain.as_mut()?);
        let all = chain.parameters(slot);
        let all = self.check(all)?;
        // Some have thousands that are only for a MIDI keyboard to reach.
        let knobs: Vec<Knob> = all
            .into_iter()
            .filter(|(p, value)| p.flags.automatable && !(p.flags.read_only || p.flags.hidden || p.flags.bypass || p.flags.program_change) && value.is_some() && !p.title.trim().is_empty())
            .map(|(p, _)| Knob { id: p.id, name: p.title.trim().into(), steps: p.step_count, plain: p.default_value.filter(|v| (0.0..=1.0).contains(v)) })
            .collect();
        let pages = self.chain.as_mut()?.remote_control_pages(slot);
        let there: HashSet<u64> = knobs.iter().map(|k| k.id).collect();
        let pages = self.check(pages).unwrap_or_default().into_iter().filter(|p| !p.for_preset).map(|p| Page { name: p.name, knobs: p.parameters.into_iter().flatten().filter(|id| there.contains(id)).collect() }).filter(|p| !p.knobs.is_empty()).collect();
        Some(Knobs { knobs, pages })
    }

    fn watch(&mut self, key: u32, knobs: Vec<u64>, by: u32) -> Option<Shows> {
        if knobs.is_empty() {
            if self.watched.get(&key).is_some_and(|(last, _)| *last == by) {
                self.watched.remove(&key);
            }
            return Some(Shows::default());
        }
        self.seen.retain(|(k, _), _| *k != key);
        self.watched.insert(key, (by, knobs.clone()));
        let slot = self.slot(key)?;
        let mut choices = Vec::new();
        for knob in &knobs {
            let details = self.chain.as_mut()?.parameter_details(slot, *knob);
            let Some(steps) = self.check(details).map(|d| d.info.step_count).filter(|n| (1..=MOST_CHOICES).contains(n)) else { continue };
            let all = self.chain.as_mut()?.parameter_choices(slot, *knob, 0, steps + 1);
            if let Some(page) = self.check(all) {
                choices.push(Choices { knob: *knob, all: page.choices.into_iter().map(|c| (c.normalized, c.text)).collect() });
            }
        }
        Some(Shows { readings: self.moved(key), choices })
    }

    /// The knobs of a plugin that aren't where they were told to be.
    fn moved(&mut self, key: u32) -> Vec<Reading> {
        let Some(slot) = self.slot(key) else { return Vec::new() };
        let mut moved = Vec::new();
        for knob in self.watched.get(&key).map(|(_, knobs)| knobs.clone()).unwrap_or_default() {
            let Some(chain) = &mut self.chain else { break };
            // Whoever is looking wants to see their own setting, and works out for themselves where it's moved to.
            let value = match self.held.get(&(key, knob)) {
                Some(own) => Ok(Some(*own)),
                None => chain.parameter_value(slot, knob),
            };
            let Some(value) = self.check(value).flatten().filter(|v| self.seen.get(&(key, knob)) != Some(v)) else { continue };
            moved.extend(self.reading(key, slot, knob, value));
        }
        moved
    }

    fn reading(&mut self, key: u32, slot: usize, knob: u64, value: f64) -> Option<Reading> {
        let text = self.chain.as_mut()?.parameter_text(slot, knob, value);
        // One that can't say it is still turned.
        let text = self.check(text).unwrap_or_default();
        self.seen.insert((key, knob), value);
        Some(Reading { knob, value, text: text.trim().into() })
    }

    fn turn(&mut self) {
        let mut readings: BTreeMap<u32, Vec<Reading>> = BTreeMap::new();
        let mut moved = false;
        for (key, knob, value) in std::mem::take(&mut self.turns) {
            let (Some(slot), Some(chain)) = (self.slot(key), &mut self.chain) else { continue };
            if let Some(own) = self.held.get_mut(&(key, knob)) {
                *own = value; // and it goes on being moved from there
                moved = true;
            } else {
                let result = chain.set_parameter(slot, knob, value);
                if self.check(result).is_none() {
                    continue;
                }
            }
            self.edited.insert(key, Instant::now());
            self.turned = Some(Instant::now());
            if let Some(reading) = self.reading(key, slot, knob, value) {
                readings.entry(key).or_default().push(reading);
            }
        }
        if moved {
            self.tell_hand();
        }
        readings.into_iter().for_each(|(key, readings)| self.tell_turned(key, readings, None, false));
    }

    fn tell_turned(&self, key: u32, readings: Vec<Reading>, touched: Option<u64>, anew: bool) {
        if !self.gone.load(Relaxed) && (!readings.is_empty() || touched.is_some() || anew) {
            (self.shared.tell)(News::Turned(Turned { id: self.id, key, readings, touched, anew }));
        }
    }

    /// Tells of what has been turned in the plugins' own windows, or by the plugins.
    fn follow(&mut self) {
        let mut keys = self.opened.clone();
        keys.extend(self.watched.keys().filter(|key| !self.opened.contains(key)));
        let mut moved = false;
        for key in keys {
            let (Some(slot), Some(chain)) = (self.slot(key), &mut self.chain) else { continue };
            let batch = chain.take_parameter_events(slot);
            let Some(batch) = self.check(batch) else { continue };
            let anew = batch.resync_required || batch.events.iter().any(|e| matches!(e, ParameterEvent::MetadataChanged));
            let mut touched = None;
            let mut by_user = batch.dropped > 0;
            for event in &batch.events {
                match event {
                    ParameterEvent::BeginEdit { id } => _ = self.gripped.insert((key, *id)),
                    ParameterEvent::EndEdit { id } => _ = self.gripped.remove(&(key, *id)),
                    ParameterEvent::Value { id, normalized } => {
                        if let Some(own) = self.held.get_mut(&(key, *id)) {
                            // Some may only be saying where it has been moved to.
                            if !self.gripped.contains(&(key, *id)) {
                                continue;
                            }
                            *own = *normalized;
                            moved = true;
                        }
                    }
                    _ => {}
                }
                by_user = true;
            }
            if self.opened.contains(&key) && by_user {
                self.edited.insert(key, Instant::now());
                self.turned = Some(Instant::now());
                touched = batch.events.iter().rev().find_map(|e| match e {
                    ParameterEvent::Value { id, .. } | ParameterEvent::BeginEdit { id } => Some(*id),
                    _ => None,
                });
            }
            let readings = self.moved(key);
            if !readings.is_empty() {
                self.turned = Some(Instant::now());
            }
            self.tell_turned(key, readings, touched, anew);
        }
        if moved {
            self.tell_hand();
        }
    }

    /// Gives the key of the plugin that it went wrong with.
    fn try_fit(&mut self) -> Result<(), (Option<u32>, Error)> {
        let wanted = self.working();
        let anew = std::mem::take(&mut self.anew);
        let stays = |key: u32| !anew.contains(&key) && wanted.iter().any(|p| p.key == key);
        if !self.loaded.iter().any(|key| stays(*key)) {
            self.forget_chain();
        }
        if wanted.is_empty() {
            return Ok(());
        }
        if let Some(chain) = &mut self.chain {
            // The plain sound goes on meanwhile, just as late.
            chain.stop_realtime().map_err(|e| (None, e))?;
            for slot in (0..self.loaded.len()).rev() {
                let key = self.loaded[slot];
                if !stays(key) {
                    chain.remove_slot(slot).map_err(|e| (Some(key), e))?;
                    self.loaded.remove(slot);
                    self.opened.retain(|k| *k != key);
                    self.edited.remove(&key);
                    self.held.retain(|(k, _), _| *k != key);
                }
            }
        }
        let mut fresh = Vec::new();
        for (to, plugin) in wanted.iter().enumerate() {
            let blame = |e| (Some(plugin.key), e);
            let from = self.slot(plugin.key);
            let slot = || {
                // One that has to be opened again is as it was last heard.
                let state = self.states.get(&plugin.key).unwrap_or(&plugin.state).clone();
                Kept { state, ..plugin.clone() }.slot()
            };
            match (&mut self.chain, from) {
                (Some(_), Some(from)) if from == to => {}
                (Some(chain), Some(from)) => {
                    chain.move_slot(from, to).map_err(blame)?;
                    let key = self.loaded.remove(from);
                    self.loaded.insert(to, key);
                }
                (Some(chain), None) => {
                    self.newest = Some(plugin.key);
                    chain.insert_slot(to, &slot()).map_err(blame)?;
                    self.loaded.insert(to, plugin.key);
                    fresh.push(plugin.key);
                }
                (None, _) => {
                    self.newest = Some(plugin.key);
                    let canceller = ChainCanceller::new();
                    *self.canceller.lock().unwrap() = canceller.clone();
                    let dry = Arc::downgrade(&self.dry);
                    let watched = canceller.clone();
                    thread::spawn(move || watch(dry, watched));
                    self.chain = Some(Chain::spawn(&helper().map_err(blame)?, &[slot()], &options(Some(canceller))).map_err(blame)?);
                    self.loaded = vec![plugin.key];
                    fresh.push(plugin.key);
                }
            }
        }
        self.plays = wanted[0].synth;
        self.step = self.step.max(step_for(self.steps(), self.shared.controls.asked.load(Relaxed) as usize));
        let (size, plays) = (self.steps()[self.step].0, self.plays);
        let blame = |e: Error, loaded: &[u32]| (slot_of(&e).and_then(|slot| loaded.get(slot).copied()), e);
        let chain = self.chain.as_mut().expect("there's at least one plugin");
        (|| {
            let stereo = vec![Layout::Stereo; self.loaded.len()];
            let mut config = chain.main_bus_config(SAMPLE_RATE as f64, size, given(plays), &stereo)?;
            config.mode = ProcessMode::Realtime;
            chain.prepare_audio(&config)
        })()
        .map_err(|e| blame(e, &self.loaded))?;
        // What it says when it has just been opened is what the groove has, even if it says it in another way.
        for key in fresh {
            let slot = self.slot(key).unwrap_or(0);
            let state = self.states.get(&key).or(wanted.iter().find(|p| p.key == key).map(|p| &p.state)).cloned().unwrap_or_default();
            let knobs: Vec<u64> = self.moves.iter().filter(|m| m.key == key).map(|m| m.knob).collect();
            let Some(chain) = &mut self.chain else { break };
            put_back(chain, slot, &state).map_err(|e| (Some(key), e))?;
            for knob in knobs {
                match chain.parameter_value(slot, knob) {
                    Ok(Some(own)) => _ = self.held.insert((key, knob), own),
                    Err(e) if is_over(&e) => return Err((Some(key), e)),
                    _ => {}
                }
            }
            match chain.save_state(slot, StatePurpose::Project) {
                Ok(state) => {
                    let state = with_own(&write_state(&state), own(&self.held, key));
                    if wanted.iter().any(|p| p.key == key && p.state.is_empty()) && !self.states.contains_key(&key) {
                        self.first.insert(key, state.clone());
                    }
                    self.states.insert(key, state);
                }
                Err(e) if is_over(&e) => return Err((Some(key), e)),
                Err(_) => {} // not all of them can
            }
        }
        self.offer().map_err(|e| blame(e, &self.loaded))
    }

    /// Checks that all is well, and tells what was changed in the plugins' windows.
    fn look_after(&mut self) {
        let Some(chain) = &mut self.chain else { return };
        if chain.helper_monitor().exit_status().is_some() {
            // Asking anything now says which plugin it was.
            let error = chain.host_bypass(0).err().unwrap_or(Error::Protocol);
            return self.recover(&error);
        }
        let Some(status) = chain.realtime_status() else { return };
        if status.stalled >= TICK {
            return; // `watch` deals with it if it goes on
        }
        if status.resync || status.latency_changed {
            let result = chain.resync_realtime();
            let late = self.chain.as_ref().map_or(0, |chain| self.late(chain));
            self.late.store(late, Relaxed);
            self.check(result);
            self.show(false);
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
        let missed = status.missed.saturating_sub(self.missed);
        self.missed = status.missed;
        let short = step_for(self.steps(), self.shared.controls.asked.load(Relaxed) as usize) > self.step;
        self.slow = if missed > 20 || short { self.slow + 1 } else { 0 };
        if self.slow > 2 {
            if self.step + 1 < STEPS.len() {
                self.step += 1;
                self.keep_quietly();
                return self.fit();
            }
            if self.slow == 3 {
                self.say("The effects on your tracks are too much for this PC to keep up with, so you’re hearing some of the sound without them. It’ll still be right in the finished song.".into());
            }
        }
        self.watch_windows();
    }

    fn watch_windows(&mut self) {
        let mut closed = false;
        for key in self.opened.clone() {
            let (Some(slot), Some(chain)) = (self.slot(key), &mut self.chain) else { continue };
            let result = chain.editor_open(slot);
            if self.check(result) == Some(false) {
                self.opened.retain(|k| *k != key);
                closed = true;
            }
        }
        self.see_windows();
        let settled = !self.edited.is_empty() && self.edited.values().all(|at| at.elapsed() > SETTLED);
        if closed || settled || (!self.opened.is_empty() && self.kept.elapsed() > ANYWAY) {
            self.keep_quietly();
        }
    }

    /// Finds out what a plugin is set to. Gives that back if it has changed. One whose knobs are being moved says something
    /// else each time, so that's only asked if it's been `touched`.
    fn look_at(&mut self, key: u32, touched: bool) -> Option<String> {
        let (Some(slot), Some(chain)) = (self.slot(key), &mut self.chain) else { return None };
        let known = self.states.get(&key).filter(|_| !touched && self.held.keys().any(|(k, _)| *k == key)).map(|state| said(state).to_owned());
        let now = match known {
            Some(known) => known,
            None => {
                let result = chain.save_state(slot, StatePurpose::Project);
                write_state(&self.check(result)?)
            }
        };
        let state = with_own(&now, own(&self.held, key));
        (self.states.insert(key, state.clone()).as_ref() != Some(&state)).then_some(state)
    }

    /// Finds out what the plugins are set to, and gives back those that have changed.
    fn keep(&mut self) -> Vec<Setting> {
        let edited = std::mem::take(&mut self.edited);
        self.kept = Instant::now();
        let id = self.id;
        let changed: Vec<Setting> = self.loaded.clone().into_iter().filter(|key| !self.anew.contains(key)).collect::<Vec<_>>().into_iter().filter_map(|key| Some(Setting { id, key, state: self.look_at(key, edited.contains_key(&key) || self.opened.contains(&key))?, touched: edited.contains_key(&key) })).collect();
        for setting in &changed {
            self.told.entry(setting.key).or_default().push(setting.state.clone());
        }
        changed
    }

    fn keep_quietly(&mut self) {
        for setting in self.keep() {
            (self.shared.tell)(News::Set(setting));
        }
    }

    /// Starts the plugins again after one stopped working, or leaves it out if it keeps doing that.
    fn recover(&mut self, error: &Error) {
        let only = self.loaded.first().copied().filter(|_| self.loaded.len() == 1);
        let key = slot_of(error).and_then(|slot| self.loaded.get(slot).copied()).or(only);
        let all = self.loaded.clone();
        self.forget_chain();
        let again = self.stopped.insert(key.unwrap_or(0), Instant::now()).is_some_and(|last| last.elapsed() < TWICE);
        let name = key.map_or_else(|| "An effect".into(), |key| self.name(key));
        if again {
            for key in key.map_or(all, |key| vec![key]) {
                self.trouble.insert(key, "It kept stopping, so it was left out.".into());
            }
            self.say(format!("{name} kept stopping, so it’s been left out."));
        } else {
            self.say(format!("{name} stopped working, so it was opened again."));
        }
        self.fit();
    }
}
