//! Keeps the music going: loads the next song in time, plans the mix into it, and hands
//! the sound over from one mix to the next.
//!
//! Only the song playing and the one coming next are ever in memory.

use std::{
    collections::{HashMap, HashSet},
    sync::{
        atomic::Ordering::Relaxed,
        mpsc::{channel, Receiver, RecvTimeoutError, Sender},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

use groovebox_engine::{
    deck::{Command, Controls},
    mix::{self, Options, Summary, Timeline},
    song::Song,
    SAMPLE_RATE,
};
use serde::{Deserialize, Serialize};

use crate::{
    choose::{choose, Choice, Random, Switches},
    library::Library,
    News, Tell,
};

const RATE: f64 = SAMPLE_RATE as f64;
/// A new mix has to start at least this far ahead, to leave time to prepare it.
const NOTICE: f64 = 1.5;
/// Once a mix is this close, it goes ahead whatever changes.
const LOCKED: f64 = 1.0;

pub enum Ask {
    /// Play this song now.
    Play(i64),
    Resume,
    Pause,
    Toggle,
    Skip,
    MixNow,
    /// Jump to a time, in seconds on the timeline the screen shows.
    Seek { number: u32, seconds: f64 },
    Queue { songs: Vec<i64>, next: bool },
    /// Move a queued song so it ends up at `to`, counting from 0.
    Move { entry: u64, to: usize },
    Unqueue(u64),
    ClearQueue,
    /// The list that carries on once the queue is empty, in the order it's shown.
    Order(Vec<i64>),
    Switches(Switches),
    /// A song's beats were found or corrected.
    Refresh(i64),
    /// Songs were taken out of the library.
    Removed(Vec<i64>),
    /// Sound can't be played, with the reason.
    SoundFailed(String),
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct Queued {
    /// Tells two queued copies of the same song apart.
    pub entry: u64,
    pub id: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnDeck {
    pub id: i64,
    pub title: String,
    pub artist: String,
    pub bpm: Option<f64>,
    pub seconds: f64,
    /// Loudness from 0 to 255, ten times a second.
    pub outline: Vec<u8>,
    pub loading: bool,
}

/// Everything the screen shows about what's playing.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Now {
    /// Which timeline positions refer to.
    pub number: u32,
    pub playing: bool,
    pub current: Option<OnDeck>,
    pub next: Option<OnDeck>,
    /// How the next song will be mixed in, once that's planned.
    pub mix: Option<Summary>,
    /// A skip or a double-clicked song is on its way.
    pub busy: bool,
    pub queue: Vec<Queued>,
    pub played: Vec<i64>,
}

/// Where to carry on next time.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Place {
    pub id: Option<i64>,
    pub seconds: f64,
}

struct Current {
    id: i64,
    song: Arc<Song>,
}

struct Next {
    id: i64,
    /// The place in the queue it came from.
    entry: Option<u64>,
    /// The user picked this song to play right now.
    forced: bool,
    song: Option<Arc<Song>>,
}

struct Playing {
    number: u32,
    timeline: Arc<Timeline>,
    /// It ends by mixing into the next song.
    mixes: bool,
    /// That mix is the quick fade of a skip.
    skips: bool,
    /// The timeline it replaced, if times in that one mean the same in this one.
    was: Option<u32>,
}

struct Pending {
    playing: Playing,
    sent: Instant,
}

#[derive(Clone, Copy, PartialEq)]
enum Hurry {
    No,
    Mix,
    Skip,
}

struct Loaded {
    id: i64,
    song: Result<Song, String>,
}

pub struct Dj {
    library: Arc<Library>,
    controls: Arc<Controls>,
    commands: Sender<Command>,
    returned: Receiver<Arc<Timeline>>,
    load: Sender<i64>,
    loaded: Receiver<Loaded>,
    /// Songs still worth loading. The rest of the loader's work is skipped.
    wanted: Arc<Mutex<HashSet<i64>>>,
    now: Arc<Mutex<Now>>,
    /// Songs to find beats in first.
    urgent: Arc<Mutex<Vec<i64>>>,
    tell: Tell,

    queue: Vec<Queued>,
    entries: u64,
    order: Vec<i64>,
    switches: Switches,
    played: HashSet<i64>,
    recent: Vec<i64>,
    random: Random,

    current: Option<Current>,
    next: Option<Next>,
    playing: Option<Playing>,
    pending: Option<Pending>,
    number: u32,
    wants_play: bool,
    hurry: Hurry,
    /// The next mix needs planning, or planning again.
    unplanned: bool,
    /// There's nothing to go on to until something changes.
    out_of_songs: bool,
    /// Extra time to allow, after a plan came too late.
    slack: f64,
    /// A jump asked for while the deck was changing over, and when.
    jump: Option<(u32, f64, Instant)>,
    /// The song to carry on with from last time, and where.
    resuming: Option<Place>,
    changed: bool,
    saved: (Place, Instant),
}

/// What the rest of the app uses to talk to the DJ.
#[derive(Clone)]
pub struct Desk {
    asks: Sender<Ask>,
    pub controls: Arc<Controls>,
    pub now: Arc<Mutex<Now>>,
    pub urgent: Arc<Mutex<Vec<i64>>>,
}

impl Desk {
    pub fn ask(&self, ask: Ask) {
        let _ = self.asks.send(ask);
    }

    /// The timeline that's playing, and the time in it in seconds.
    pub fn position(&self) -> (u32, f64) {
        let (number, at) = self.controls.place();
        (number, at as f64 / RATE)
    }
}

/// Starts the DJ on a thread of its own.
pub fn start(
    library: Arc<Library>,
    controls: Arc<Controls>,
    commands: Sender<Command>,
    returned: Receiver<Arc<Timeline>>,
    tell: Tell,
) -> Desk {
    let (asks, inbox) = channel();
    let (load, to_load) = channel::<i64>();
    let (loaded_send, loaded) = channel();
    let wanted = Arc::new(Mutex::new(HashSet::new()));
    let desk = Desk { asks, controls: controls.clone(), now: Arc::default(), urgent: Arc::default() };

    let (shelf, still_wanted) = (library.clone(), wanted.clone());
    thread::spawn(move || {
        for id in to_load {
            if still_wanted.lock().unwrap().contains(&id) {
                let song = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| open(&shelf, id)))
                    .unwrap_or_else(|_| Err("This file seems to be damaged".to_string()));
                if loaded_send.send(Loaded { id, song }).is_err() {
                    return;
                }
            }
        }
    });

    let queue: Vec<i64> = library.setting("queue");
    let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |t| t.as_nanos() as u64);
    let mut dj = Dj {
        order: library.setting("order"),
        switches: library.setting("switches"),
        resuming: Some(library.setting("place")),
        library,
        controls,
        commands,
        returned,
        load,
        loaded,
        wanted,
        now: desk.now.clone(),
        urgent: desk.urgent.clone(),
        tell,
        queue: Vec::new(),
        entries: 0,
        played: HashSet::new(),
        recent: Vec::new(),
        random: Random(seed),
        current: None,
        next: None,
        playing: None,
        pending: None,
        number: 0,
        wants_play: false,
        hurry: Hurry::No,
        unplanned: true,
        out_of_songs: false,
        slack: 0.0,
        jump: None,
        changed: true,
        saved: (Place::default(), Instant::now()),
    };
    dj.enqueue(queue, false);
    if let Some(Place { id: Some(id), .. }) = dj.resuming {
        dj.want(id);
    } else {
        dj.resuming = None;
    }
    thread::spawn(move || loop {
        match inbox.recv_timeout(Duration::from_millis(20)) {
            Ok(ask) => {
                dj.answer(ask);
                while let Ok(ask) = inbox.try_recv() {
                    dj.answer(ask);
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        dj.tick();
    });
    desk
}

fn open(library: &Library, id: i64) -> Result<Song, String> {
    let known = library.known(id).map_err(|e| format!("{e:#}"))?;
    let song = match &known.findings {
        Some(findings) => Song::open_known(&known.path, findings),
        None => Song::open(&known.path),
    };
    let mut song = song.map_err(|e| format!("{e:#}"))?;
    song.beats = known.beats();
    Ok(song)
}

impl Dj {
    fn answer(&mut self, ask: Ask) {
        match ask {
            Ask::Play(id) => {
                self.resuming = None;
                self.next = Some(Next { id, entry: None, forced: true, song: None });
                self.hurry = Hurry::Skip;
                self.wants_play = true;
                // A skip that's under way leads to some other song.
                for playing in self.playing.iter_mut().chain(self.pending.iter_mut().map(|p| &mut p.playing)) {
                    playing.skips = false;
                }
                self.want(id);
            }
            Ask::Resume => self.play(),
            Ask::Pause => self.pause(),
            Ask::Toggle if self.wants_play => self.pause(),
            Ask::Toggle => self.play(),
            Ask::Skip => {
                self.wants_play = true;
                self.out_of_songs = false;
                self.hurry = Hurry::Skip;
            }
            Ask::MixNow => {
                self.play();
                if self.hurry == Hurry::No && !self.mixing() {
                    self.hurry = Hurry::Mix;
                    self.unplanned = true;
                }
            }
            Ask::Seek { number, seconds } => self.seek(number, seconds),
            Ask::Queue { songs, next } => {
                self.enqueue(songs, next);
                self.queue_changed();
            }
            Ask::Move { entry, to } => {
                if let Some(from) = self.queue.iter().position(|q| q.entry == entry) {
                    let moved = self.queue.remove(from);
                    self.queue.insert(to.min(self.queue.len()), moved);
                    self.queue_changed();
                }
            }
            Ask::Unqueue(entry) => {
                self.queue.retain(|q| q.entry != entry);
                self.queue_changed();
            }
            Ask::ClearQueue => {
                self.queue.clear();
                self.queue_changed();
            }
            Ask::Order(ids) => {
                if ids != self.order {
                    let _ = self.library.save_setting("order", &ids);
                    self.order = ids;
                    self.out_of_songs = false;
                    // The song after this one may be different now. A shuffled choice still stands.
                    let next = self.next.as_ref().map(|n| n.id);
                    if !self.switches.shuffle || next.is_some_and(|id| !self.order.contains(&id)) {
                        self.choose_again();
                    }
                }
            }
            Ask::Switches(switches) => {
                let _ = self.library.save_setting("switches", &switches);
                let old = std::mem::replace(&mut self.switches, switches);
                self.out_of_songs = false;
                self.unplanned |= old.max_change != switches.max_change;
                if (Switches { max_change: 0.0, ..old }) != (Switches { max_change: 0.0, ..switches }) {
                    self.choose_again();
                }
            }
            Ask::Refresh(id) => self.refresh(id),
            Ask::Removed(ids) => {
                self.queue.retain(|q| !ids.contains(&q.id));
                self.order.retain(|id| !ids.contains(id));
                if self.next.as_ref().is_some_and(|n| ids.contains(&n.id)) && !self.locked() {
                    self.next = None;
                }
                self.queue_changed();
            }
            Ask::SoundFailed(reason) => {
                self.pause();
                (self.tell)(News::Notice(reason));
            }
        }
        self.changed = true;
    }

    fn play(&mut self) {
        self.wants_play = true;
        self.out_of_songs = false;
    }

    fn pause(&mut self) {
        self.wants_play = false;
        self.hurry = Hurry::No;
        self.save_place(true);
    }

    fn enqueue(&mut self, songs: Vec<i64>, next: bool) {
        let new: Vec<Queued> = songs
            .into_iter()
            .map(|id| {
                self.entries += 1;
                Queued { entry: self.entries, id }
            })
            .collect();
        // "Play next" goes after a song that's already being mixed in.
        let mixing_in = self.locked() && self.queue.first().map(|q| q.entry) == self.next.as_ref().and_then(|n| n.entry);
        let at = if next { (mixing_in as usize).min(self.queue.len()) } else { self.queue.len() };
        self.queue.splice(at..at, new);
    }

    fn queue_changed(&mut self) {
        self.out_of_songs = false;
        let ids: Vec<i64> = self.queue.iter().map(|q| q.id).collect();
        let _ = self.library.save_setting("queue", &ids);
        self.changed = true;
    }

    fn choose_again(&mut self) {
        let Some(next) = self.next.as_ref().filter(|n| !n.forced && n.entry.is_none()) else { return };
        // In order, the answer is often the same as before, which saves loading it again.
        let id = next.id;
        if !self.locked() && (self.switches.shuffle || self.choose() != Some(id)) {
            self.next = None;
        }
    }

    /// Asks for a song to be loaded.
    fn want(&self, id: i64) {
        *self.wanted.lock().unwrap() = HashSet::from([id]);
        let _ = self.load.send(id);
    }

    // ---- Where things are ----

    /// Frames into the timeline that's playing.
    fn at(&self) -> Option<(&Playing, usize)> {
        let playing = self.playing.as_ref()?;
        let (number, at) = self.controls.place();
        (number == playing.number).then_some((playing, at))
    }

    /// How far into the current song things are, in seconds.
    fn seconds(&self) -> f64 {
        self.at().map_or(0.0, |(_, at)| at as f64 / RATE)
    }

    fn mixing(&self) -> bool {
        self.at().is_some_and(|(p, at)| p.mixes && at >= p.timeline.join_from())
    }

    /// Too close to the next mix to change it.
    fn locked(&self) -> bool {
        self.at().is_some_and(|(p, at)| p.mixes && at + (LOCKED * RATE) as usize >= p.timeline.join_from())
    }

    // ---- Keeping going ----

    fn tick(&mut self) {
        while self.returned.try_recv().is_ok() {} // frees finished songs' memory
        self.settle();
        self.take_loaded();
        if self.pending.is_none() {
            if let Some((number, seconds, asked)) = self.jump.take() {
                if asked.elapsed() < Duration::from_secs(1) {
                    self.seek(number, seconds);
                }
            }
            self.move_on();
        }
        if self.pending.is_none() {
            self.pick_next();
            self.go();
        }
        let sounding = self.wants_play && self.playing.is_some();
        if sounding && !self.controls.ended.load(Relaxed) {
            self.controls.playing.store(true, Relaxed);
        } else if !self.wants_play {
            self.controls.playing.store(false, Relaxed);
        }
        self.save_place(false);
        // The screen hears about a change once the deck has made it, so the two always agree.
        let waiting = self.pending.as_ref().is_some_and(|p| p.sent.elapsed() < Duration::from_millis(300));
        if self.changed && !waiting {
            self.changed = false;
            self.publish();
        }
    }

    /// Finds out what became of the last change that was sent to the deck.
    fn settle(&mut self) {
        let Some(pending) = &self.pending else { return };
        let number = pending.playing.number;
        if self.controls.place().0 == number {
            self.playing = self.pending.take().map(|p| p.playing);
            self.slack = 0.0;
            self.changed = true;
        } else if self.controls.refused() == number || pending.sent.elapsed() > Duration::from_secs(5) {
            // The music got there first. Try again with more time in hand.
            self.pending = None;
            self.slack = (self.slack + 1.0).min(4.0);
            self.unplanned = true;
        }
    }

    fn take_loaded(&mut self) {
        while let Ok(Loaded { id, song }) = self.loaded.try_recv() {
            self.changed = true;
            let resuming = self.resuming.filter(|p| p.id == Some(id));
            let song = match song {
                Ok(song) => Arc::new(song),
                Err(problem) => {
                    self.cannot_play(id, &problem);
                    continue;
                }
            };
            if let Some(place) = resuming {
                self.resuming = None;
                self.played.insert(id);
                self.recent.push(id);
                let at = if place.seconds < song.seconds() - 5.0 { place.seconds } else { 0.0 };
                self.begin(id, song, at);
            } else if let Some(next) = self.next.as_mut().filter(|n| n.id == id) {
                next.song = Some(song);
                self.unplanned = true;
                // Its beats may have been found while it was loading.
                self.refresh(id);
            }
        }
    }

    fn cannot_play(&mut self, id: i64, problem: &str) {
        let title = self.library.song(id).ok().flatten().map_or_else(|| "That song".to_string(), |s| s.title);
        let gone = self.library.known(id).is_ok_and(|k| !k.path.exists());
        let _ = if gone { self.library.save_missing(id) } else { self.library.save_problem(id, problem) };
        if self.resuming.is_some_and(|p| p.id == Some(id)) {
            self.resuming = None;
            return;
        }
        let asked_for = self.queue.iter().any(|q| q.id == id) || self.next.as_ref().is_some_and(|n| n.id == id && n.forced);
        if asked_for {
            let why = if gone { "The file isn't there any more" } else { problem };
            (self.tell)(News::Notice(format!("{title} can't play. {why}.")));
        }
        self.queue.retain(|q| q.id != id);
        self.queue_changed();
        if self.next.as_ref().is_some_and(|n| n.id == id) {
            let forced = self.next.take().is_some_and(|n| n.forced);
            if forced {
                self.hurry = Hurry::No; // carry on with what was playing
                self.wants_play &= self.current.is_some();
            }
        }
        (self.tell)(News::Songs(vec![id]));
    }

    /// Once the next song is playing alone, it becomes the current one.
    fn move_on(&mut self) {
        let Some((playing, at)) = self.at() else { return };
        if !playing.mixes || at < playing.timeline.b_alone_from() {
            return;
        }
        let from = playing.number;
        let shift = playing.timeline.b_position(at) as i64 - at as i64;
        let Some(next) = self.next.take() else { return };
        let Some(song) = next.song else { return };
        self.became_current(next.id, next.entry, song.clone());
        // Letting go of the finished song frees its memory.
        self.send(Timeline::solo(song), false, |number, timeline| Command::Swap { number, timeline, from, shift });
    }

    fn became_current(&mut self, id: i64, entry: Option<u64>, song: Arc<Song>) {
        self.current = Some(Current { id, song });
        self.played.insert(id);
        self.recent.push(id);
        if let Some(entry) = entry {
            self.queue.retain(|q| q.entry != entry);
        }
        self.hurry = Hurry::No;
        self.unplanned = true;
        self.queue_changed();
    }

    /// Settles what's next, and starts loading it.
    fn pick_next(&mut self) {
        if self.locked() || self.resuming.is_some() {
            return;
        }
        let first = self.queue.first().copied();
        match &self.next {
            Some(next) if next.forced => return,
            Some(next) if next.entry == first.map(|q| q.entry) => return,
            None if self.out_of_songs || (self.current.is_none() && !self.wants_play) => return,
            _ => {}
        }
        let (id, entry) = match first {
            Some(q) => (Some(q.id), Some(q.entry)),
            None => (self.choose(), None),
        };
        self.changed = true;
        self.unplanned = true;
        self.next = id.map(|id| Next { id, entry, forced: false, song: None });
        let Some(id) = id else {
            self.out_of_songs = true;
            self.back_to_solo();
            return;
        };
        // The same song again needn't be loaded twice.
        let again = self.current.as_ref().filter(|c| c.id == id).map(|c| c.song.clone());
        if let (Some(next), Some(song)) = (&mut self.next, again) {
            next.song = Some(song);
        } else {
            self.want(id);
        }
        self.back_to_solo();
    }

    fn choose(&mut self) -> Option<i64> {
        let rows = self.library.songs().unwrap_or_default();
        let known: HashMap<i64, _> = rows.iter().map(|r| (r.id, r)).collect();
        let choice = |id: i64| known.get(&id).map(|r| Choice { id, bpm: r.bpm });
        let songs: Vec<Choice> = self
            .order
            .iter()
            .filter(|id| known.get(id).is_some_and(|r| !r.missing && r.problem.is_none()))
            .filter_map(|id| choice(*id))
            .collect();
        let current = self.current.as_ref().and_then(|c| choice(c.id));
        choose(&songs, current, &mut self.played, &self.recent, &self.switches, &mut self.random)
    }

    /// Drops a planned mix, so it can't lead into a song that's no longer next.
    fn back_to_solo(&mut self) {
        let (Some((playing, at)), Some(current)) = (self.at(), &self.current) else { return };
        if playing.mixes && at < playing.timeline.join_from() {
            let (from, song) = (playing.number, current.song.clone());
            self.send(Timeline::solo(song), false, |number, timeline| Command::Swap { number, timeline, from, shift: 0 });
        }
    }

    /// Plans the next mix, skips, or starts from silence, whichever is due.
    fn go(&mut self) {
        let ended = self.controls.ended.load(Relaxed);
        let silent = self.playing.is_none() || ended;
        let Some(next) = self.next.as_ref() else {
            if self.wants_play && self.out_of_songs && silent {
                self.wants_play = false;
                self.changed = true;
                // Pressing play again starts this song over.
                if let Some(c) = &self.current {
                    let (id, song) = (c.id, c.song.clone());
                    self.begin(id, song, 0.0);
                }
            } else if self.hurry != Hurry::No && self.out_of_songs {
                self.hurry = Hurry::No;
                self.changed = true;
                (self.tell)(News::Notice("There's nothing left to play next.".into()));
            }
            return;
        };
        let Some(song) = next.song.clone() else { return };
        let (id, entry) = (next.id, next.entry);

        if self.wants_play && (silent || self.hurry == Hurry::Skip) {
            if !silent && self.playing.as_ref().is_some_and(|p| p.skips) {
                return; // the skip is on its way
            }
            let playing = self.controls.playing.load(Relaxed);
            let at = self.at().map(|(p, at)| (p.number, p.timeline.clone(), p.mixes, at));
            match (at, &self.current) {
                (Some((from, _, false, at)), Some(current)) if playing && !ended && at + SAMPLE_RATE as usize * 2 < current.song.frames.len() => {
                    let leave = at as f64 / RATE + 0.25 + self.slack;
                    let timeline = mix::skip(current.song.clone(), song, leave);
                    self.unplanned = false;
                    self.send(timeline, true, |number, timeline| Command::Swap { number, timeline, from, shift: 0 });
                    if let Some(pending) = &mut self.pending {
                        pending.playing.skips = true;
                    }
                }
                // It's planned to mix, but not yet.
                (Some((_, timeline, true, at)), Some(_)) if playing && at < timeline.join_from() => self.back_to_solo(),
                // Part way through the mix, go straight to where the next song has got to.
                (Some((_, timeline, true, at)), _) if !ended && !self.next.as_ref().is_some_and(|n| n.forced) => {
                    let at = (timeline.b_alone_from() - at.min(timeline.b_alone_from())) as f64 / RATE;
                    let b = timeline.b_position(timeline.b_alone_from()) as f64 / RATE;
                    self.next = None;
                    self.became_current(id, entry, song.clone());
                    self.begin(id, song, (b - at).max(0.0));
                }
                _ => {
                    self.next = None;
                    self.became_current(id, entry, song.clone());
                    self.begin(id, song, 0.0);
                }
            }
            return;
        }

        if self.unplanned && !self.locked() {
            let (Some((playing, at)), Some(current)) = (self.at(), &self.current) else { return };
            let from = playing.number;
            let options = Options {
                max_change: self.switches.max_change,
                not_before: at as f64 / RATE + NOTICE + self.slack,
                soon: self.hurry == Hurry::Mix,
                ..Options::default()
            };
            let timeline = mix::mix(current.song.clone(), song, &options);
            self.unplanned = false;
            self.send(timeline, true, |number, timeline| Command::Swap { number, timeline, from, shift: 0 });
        }
    }

    /// Plays a song from a point, whatever was playing before.
    fn begin(&mut self, id: i64, song: Arc<Song>, seconds: f64) {
        self.current = Some(Current { id, song: song.clone() });
        self.unplanned = true;
        self.changed = true;
        self.controls.ended.store(false, Relaxed);
        let at = (seconds * RATE) as usize;
        self.send(Timeline::solo(song), false, |number, timeline| Command::Start { number, timeline, at });
    }

    fn send(&mut self, timeline: Timeline, mixes: bool, command: impl FnOnce(u32, Arc<Timeline>) -> Command) {
        self.number = self.number % 0xff_ffff + 1;
        let timeline = Arc::new(timeline);
        let command = command(self.number, timeline.clone());
        let was = match &command {
            Command::Swap { from, shift: 0, .. } => Some(*from),
            _ => None,
        };
        let _ = self.commands.send(command);
        let playing = Playing { number: self.number, timeline, mixes, skips: false, was };
        self.pending = Some(Pending { playing, sent: Instant::now() });
        self.changed = true;
    }

    fn seek(&mut self, number: u32, seconds: f64) {
        if self.pending.is_some() {
            self.jump = Some((number, seconds, Instant::now()));
            return;
        }
        let Some(playing) = self.playing.as_ref().filter(|p| p.number == number || p.was == Some(number)) else { return };
        let number = playing.number;
        let at = (seconds.max(0.0) * RATE) as usize;
        let _ = self.commands.send(Command::Seek { on: number, at: at.min(playing.timeline.len().saturating_sub(1)) });
        self.saved.1 = Instant::now() - Duration::from_secs(60);
    }

    /// Takes up a song's newly found or corrected beats.
    fn refresh(&mut self, id: i64) {
        let locked = self.locked();
        let current = self.current.as_ref().is_some_and(|c| c.id == id);
        let next = self.next.as_ref().is_some_and(|n| n.id == id && n.song.is_some());
        if !(current || next) || locked {
            return;
        }
        let Ok(known) = self.library.known(id) else { return };
        let update = |song: &mut Arc<Song>| {
            let beats = known.beats();
            if song.beats == beats {
                return false;
            }
            *song = Arc::new(Song { beats, ..(**song).clone() });
            true
        };
        let mut new = false;
        if let Some(c) = self.current.as_mut().filter(|c| c.id == id) {
            new |= update(&mut c.song);
        }
        if let Some(song) = self.next.as_mut().filter(|n| n.id == id).and_then(|n| n.song.as_mut()) {
            new |= update(song);
        }
        self.unplanned |= new;
        self.changed |= new;
    }

    // ---- Telling the rest of the app ----

    fn save_place(&mut self, now: bool) {
        if self.resuming.is_some() || (!now && self.saved.1.elapsed() < Duration::from_secs(5)) {
            return;
        }
        let place = Place { id: self.current.as_ref().map(|c| c.id), seconds: self.seconds() };
        if self.at().is_some() && place != self.saved.0 {
            let _ = self.library.save_setting("place", &place);
        }
        self.saved = (place, Instant::now());
    }

    fn publish(&self) {
        let row = |id: i64| self.library.song(id).ok().flatten();
        let on_deck = |id: i64, song: Option<&Arc<Song>>| {
            let row = row(id);
            OnDeck {
                id,
                title: row.as_ref().map_or_else(String::new, |r| r.title.clone()),
                artist: row.as_ref().map_or_else(String::new, |r| r.artist.clone()),
                bpm: song.and_then(|s| s.beats.as_ref()).map(|b| b.bpm).or(row.as_ref().and_then(|r| r.bpm)),
                seconds: song.map(|s| s.seconds()).or(row.and_then(|r| r.seconds)).unwrap_or(0.0),
                outline: song.map(|s| s.outline.to_vec()).unwrap_or_default(),
                loading: song.is_none(),
            }
        };
        let current = self.current.as_ref().map(|c| on_deck(c.id, Some(&c.song)));
        let next = self.next.as_ref().map(|n| on_deck(n.id, n.song.as_ref()));
        let playing = self.playing.as_ref();
        let mut played: Vec<i64> = self.played.iter().copied().collect();
        played.sort();
        *self.now.lock().unwrap() = Now {
            number: playing.map_or(0, |p| p.number),
            playing: self.wants_play,
            mix: playing.filter(|p| p.mixes && next.is_some()).map(|p| p.timeline.summary.clone()),
            busy: self.hurry == Hurry::Skip,
            current,
            next,
            queue: self.queue.clone(),
            played,
        };
        let ids = self.current.iter().map(|c| c.id).chain(self.next.iter().map(|n| n.id));
        *self.urgent.lock().unwrap() = ids.chain(self.queue.iter().map(|q| q.id)).chain(self.order.iter().copied()).collect();
        (self.tell)(News::Now);
    }
}
