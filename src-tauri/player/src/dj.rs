//! Keeps the music going: loads the next song in time, plans the mix into it, and hands
//! the sound over from one mix to the next.
//!
//! Only the song playing and the one coming next are ever in memory.

use std::{
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicU64, Ordering::Relaxed},
        mpsc::{channel, Receiver, RecvTimeoutError, Sender, TryRecvError},
        Arc, Mutex, Weak,
    },
    thread,
    time::{Duration, Instant},
};

pub mod booth;

use groovebox_engine::{
    booth::{Mixer, Rules},
    deck::{Command, Controls},
    mix::{self, Options, Summary, Timeline},
    pads::{Hit, Press},
    song::{self, Song},
    Frame, SAMPLE_RATE,
};
use serde::{Deserialize, Serialize};

use crate::{
    choose::{choose, After, Choice, Random, Switches},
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
    /// Mix these two songs where the user says, in seconds on the timeline the screen shows.
    /// With no length, it stays as long as it was.
    Fade { current: i64, next: i64, start: f64, length: Option<f64> },
    /// Go back to choosing where to mix them.
    AutoFade,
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
    /// A song's beats were found or corrected, or its singing was.
    Refresh(i64),
    /// The user marked where a song comes in or goes out.
    Marked(i64),
    /// Songs were taken out of the library.
    Removed(Vec<i64>),
    /// Play this slot of the sampler on the next beat.
    OnBeat { slot: usize, press: Press },
    /// Sound can't be played, with the reason.
    SoundFailed(String),
    /// Something for the decks that are worked by hand.
    Booth(booth::Press),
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
    /// The user chose where that mix goes.
    pub by_hand: bool,
    /// A skip or a double-clicked song is on its way.
    pub busy: bool,
    pub queue: Vec<Queued>,
    pub played: Vec<i64>,
    /// The decks, while they're worked by hand.
    pub hands: Option<booth::Hands>,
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
    /// Where it was when it came in, or was last moved to, in seconds. The most time a song
    /// gets is counted from here.
    since: f64,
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

/// A mix that's being planned, on a thread of its own so the buttons never wait for it.
struct Planning {
    from: u32,
    songs: [Arc<Song>; 2],
    done: Receiver<Timeline>,
}

/// Where the user wants the mix between two songs.
#[derive(Clone, Copy)]
struct ByHand {
    current: i64,
    next: i64,
    start: f64,
    length: Option<f64>,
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
    urgent: Arc<Mutex<Urgent>>,
    on_show: Arc<Mutex<Vec<(i64, Weak<Vec<Frame>>)>>>,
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
    planning: Option<Planning>,
    number: u32,
    wants_play: bool,
    hurry: Hurry,
    by_hand: Option<ByHand>,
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
    booth: Option<booth::Booth>,
    /// The booth opens as soon as the deck has settled.
    opening: Option<Mixer>,
    /// How the user likes the decks to work.
    rules: Rules,
    /// Songs from a booth that closed, until the sound thread has let go of them.
    lent: Vec<Arc<Song>>,
}

/// Songs to find beats in before any others.
#[derive(Clone, Debug, Default)]
pub struct Urgent {
    /// The ones that are playing, coming next or on the DJ decks, which need them to mix.
    pub needed: Vec<i64>,
    /// The ones after those, in the order they'll play.
    pub soon: Vec<i64>,
}

/// What the rest of the app uses to talk to the DJ.
#[derive(Clone)]
pub struct Desk {
    asks: Sender<Ask>,
    pub controls: Arc<Controls>,
    pub now: Arc<Mutex<Now>>,
    pub urgent: Arc<Mutex<Urgent>>,
    /// The songs that are loaded. They aren't kept in memory for this.
    loaded: Arc<Mutex<Vec<(i64, Weak<Vec<Frame>>)>>>,
    pub tempo: Tempo,
}

/// How fast the song that's on is going, in beats a minute, if it has a steady beat.
#[derive(Clone, Default)]
pub struct Tempo(Arc<AtomicU64>);

impl Tempo {
    pub fn get(&self) -> Option<f64> {
        Some(f64::from_bits(self.0.load(Relaxed))).filter(|t| *t > 0.0)
    }

    fn set(&self, tempo: Option<f64>) {
        self.0.store(tempo.unwrap_or(0.0).to_bits(), Relaxed);
    }
}

impl Desk {
    pub fn ask(&self, ask: Ask) {
        let _ = self.asks.send(ask);
    }

    /// A loaded song's loudness a hundred times a second, for drawing it zoomed in.
    pub fn fine_outline(&self, id: i64) -> Option<Vec<u8>> {
        Some(song::outline(&self.frames(id)?, song::FINE_RATE))
    }

    fn frames(&self, id: i64) -> Option<Arc<Vec<Frame>>> {
        self.loaded.lock().unwrap().iter().find(|(loaded, _)| *loaded == id)?.1.upgrade()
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
    let desk = Desk { asks, controls: controls.clone(), now: Arc::default(), urgent: Arc::default(), loaded: Arc::default(), tempo: Tempo::default() };
    let tempo = desk.tempo.clone();

    let (shelf, still_wanted) = (library.clone(), wanted.clone());
    thread::spawn(move || {
        for id in to_load {
            if still_wanted.lock().unwrap().contains(&id) {
                if loaded_send.send(Loaded { id, song: open_to_mix(&shelf, id) }).is_err() {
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
        resuming: Some(if library.choice("carryOn", true) { library.setting("place") } else { Place::default() }),
        library,
        controls,
        commands,
        returned,
        load,
        loaded,
        wanted,
        now: desk.now.clone(),
        urgent: desk.urgent.clone(),
        on_show: desk.loaded.clone(),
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
        planning: None,
        number: 0,
        wants_play: false,
        hurry: Hurry::No,
        by_hand: None,
        unplanned: true,
        out_of_songs: false,
        slack: 0.0,
        jump: None,
        changed: true,
        saved: (Place::default(), Instant::now()),
        booth: None,
        opening: None,
        rules: Rules::default(),
        lent: Vec::new(),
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
        tempo.set(dj.tempo());
    });
    desk
}

fn open_safely(library: &Library, id: i64) -> Result<Song, String> {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| open(library, id))).unwrap_or_else(|_| Err("This file seems to be damaged".to_string()))
}

/// The same, as loud as Auto mix is set to play it.
fn open_to_mix(library: &Library, id: i64) -> Result<Song, String> {
    let level = library.setting::<Switches>("switches").level;
    open_safely(library, id).map(|song| if level { song } else { song.as_recorded() })
}

fn open(library: &Library, id: i64) -> Result<Song, String> {
    let known = library.known(id).map_err(|e| format!("{e:#}"))?;
    let song = match &known.findings {
        Some(findings) => Song::open_known(&known.path, findings),
        None => Song::open(&known.path),
    };
    let mut song = song.map_err(|e| format!("{e:#}"))?;
    song.beats = known.beats();
    song.voices = library.voices(id).ok().flatten().map(Arc::new);
    Ok(song)
}

impl Dj {
    fn answer(&mut self, ask: Ask) {
        let ask = match ask {
            Ask::Booth(press) => return self.press(press),
            ask if self.booth.is_some() => match self.answer_in_booth(ask) {
                Some(ask) => ask,
                None => return,
            },
            ask => ask,
        };
        match ask {
            Ask::Booth(_) => {}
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
            Ask::Fade { current, next, start, length } => {
                let wanted = ByHand { current, next, start, length };
                let old = self.by_hand.replace(wanted);
                if self.fade_by_hand().is_none() || self.locked() || self.hurry == Hurry::Skip {
                    self.by_hand = old; // the music has moved on
                } else {
                    let same = old.filter(|o| (o.current, o.next) == (current, next));
                    self.by_hand = Some(ByHand { length: length.or(same.and_then(|o| o.length)), ..wanted });
                    self.hurry = Hurry::No;
                    self.unplanned = true;
                }
            }
            Ask::AutoFade => {
                self.unplanned |= self.by_hand.take().is_some();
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
                self.unplanned |= old.mixing() != switches.mixing();
                if old.choosing() != switches.choosing() {
                    self.choose_again();
                }
                if old.level != switches.level && !self.locked() {
                    self.load_next_again();
                }
            }
            Ask::Marked(id) => {
                self.unplanned |= [self.current.as_ref().map(|c| c.id), self.next.as_ref().map(|n| n.id)].contains(&Some(id));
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
            Ask::OnBeat { slot, press } => {
                let beat = self.at().filter(|_| self.wants_play).and_then(|(playing, at)| Some((playing.number, playing.timeline.on_beat(at)?)));
                let _ = self.commands.send(Command::Pads(Hit::Play { slot, at: 0, when: beat, press }));
                return;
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

    /// The next song is loaded again, to be as loud as it's wanted now. The one that's playing stays as it is.
    fn load_next_again(&mut self) {
        let Some(next) = self.next.as_mut().filter(|n| n.song.is_some()) else { return };
        next.song = None;
        let id = next.id;
        self.want(id);
        self.back_to_solo();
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

    /// The tempo that's heard now, or would be if it wasn't paused.
    fn tempo(&self) -> Option<f64> {
        if self.booth.is_some() {
            return self.booth_tempo();
        }
        let (playing, at) = self.at()?;
        let mix = &playing.timeline.summary;
        // Beat matched, the next song keeps to this one's tempo until the end of the mix.
        let over = if mix.kind == mix::Kind::BeatMatch { mix.mix_end } else { mix.mix_start };
        if (at as f64) < over * RATE { mix.bpm_a } else { mix.bpm_b }
    }

    fn mixing(&self) -> bool {
        self.at().is_some_and(|(p, at)| p.mixes && at >= p.timeline.join_from())
    }

    /// Too close to the next mix to change it.
    fn locked(&self) -> bool {
        self.at().is_some_and(|(p, at)| p.mixes && at + (LOCKED * RATE) as usize >= p.timeline.join_from())
    }

    /// Where the user wants the coming mix, if they've said.
    fn fade_by_hand(&self) -> Option<ByHand> {
        let (current, next) = (self.current.as_ref()?.id, self.next.as_ref()?.id);
        self.by_hand.filter(|h| (h.current, h.next) == (current, next))
    }

    // ---- Keeping going ----

    fn tick(&mut self) {
        while self.returned.try_recv().is_ok() {} // frees finished songs' memory
        self.lent.retain(|song| Arc::strong_count(song) > 1);
        if self.booth.is_some() {
            return self.tick_in_booth();
        }
        self.settle();
        if self.pending.is_none() {
            if let Some(mixer) = self.opening.take() {
                return self.open_booth(mixer);
            }
        }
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
        let asked_for = self.booth.is_some() || self.queue.iter().any(|q| q.id == id) || self.next.as_ref().is_some_and(|n| n.id == id && n.forced);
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
        let since = playing.timeline.summary.b_start;
        let Some(next) = self.next.take() else { return };
        let Some(song) = next.song else { return };
        self.became_current(next.id, next.entry, song.clone(), since);
        // Letting go of the finished song frees its memory.
        self.send(Timeline::solo(song), false, |number, timeline| Command::Swap { number, timeline, from, shift });
    }

    fn became_current(&mut self, id: i64, entry: Option<u64>, song: Arc<Song>, since: f64) {
        self.current = Some(Current { id, song, since });
        self.played.insert(id);
        self.recent.push(id);
        if let Some(entry) = entry {
            self.queue.retain(|q| q.entry != entry);
        }
        self.hurry = Hurry::No;
        self.by_hand = None;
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
        let choice = |id: i64| known.get(&id).map(|r| Choice { id, bpm: r.bpm, key: r.key });
        let order = self.after_queue()?;
        let songs: Vec<Choice> = order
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
                    // A song that's picked out plays from its start, and others come in where they're marked.
                    let b_from = if next.forced { None } else { self.marks(id).0 };
                    let timeline = mix::skip(current.song.clone(), song, leave, b_from);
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
                    self.became_current(id, entry, song.clone(), 0.0);
                    self.begin(id, song, (b - at).max(0.0));
                }
                _ => {
                    self.next = None;
                    self.became_current(id, entry, song.clone(), 0.0);
                    self.begin(id, song, 0.0);
                }
            }
            return;
        }

        self.take_plan();
        if self.unplanned && self.planning.is_none() && self.pending.is_none() && !self.locked() {
            let (Some((playing, at)), Some(current)) = (self.at(), &self.current) else { return };
            let from = playing.number;
            let by_hand = self.fade_by_hand();
            let set = &self.switches;
            // A long mix takes longer to prepare, and so does a slow glide after it.
            let extra = by_hand.and_then(|h| h.length).unwrap_or(0.0).min(60.0) / 30.0 + (set.bars + set.glide).saturating_sub(8) as f64 / 16.0;
            let options = Options {
                style: set.style,
                mix_beats: if set.bars == 0 { 16 } else { set.bars * 4 },
                may_shorten: set.bars == 0,
                fade: Some(set.fade).filter(|f| *f > 0.0),
                ease_beats: set.glide.clamp(1, 16) * 4,
                whole: set.whole,
                out_at: self.marks(current.id).1,
                in_at: self.marks(id).0,
                leave_by: Some(current.since + set.longest).filter(|_| set.longest > 0.0),
                part_voices: set.part_voices,
                max_change: set.max_change,
                not_before: at as f64 / RATE + NOTICE + self.slack + extra,
                soon: self.hurry == Hurry::Mix,
                start: by_hand.map(|h| h.start),
                length: by_hand.and_then(|h| h.length),
                ..Options::default()
            };
            let (a, b) = (current.song.clone(), song);
            let songs = [a.clone(), b.clone()];
            let (send, done) = channel();
            thread::spawn(move || send.send(mix::mix(a, b, &options)));
            self.planning = Some(Planning { from, songs, done });
            self.unplanned = false;
        }
    }

    /// The songs to carry on with once the queue is empty, or `None` to stop.
    fn after_queue(&self) -> Option<Vec<i64>> {
        Some(match (self.switches.after, self.switches.after_list) {
            (After::Stop, _) => return None,
            (After::Same, _) => self.order.clone(),
            (After::List, None) => self.library.songs().unwrap_or_default().iter().map(|r| r.id).collect(),
            // One that was deleted leaves the list that's being played.
            (After::List, Some(id)) => self.library.lists().unwrap_or_default().into_iter().find(|l| l.id == id).map_or_else(|| self.order.clone(), |l| l.songs),
        })
    }

    /// Where the user has marked a song to come in and go out.
    fn marks(&self, id: i64) -> (Option<f64>, Option<f64>) {
        self.library.song(id).ok().flatten().map_or((None, None), |s| (s.mix_in, s.mix_out))
    }

    /// Sends a finished plan to the deck, unless something has changed since it was asked for.
    fn take_plan(&mut self) {
        let Some(planning) = &self.planning else { return };
        let timeline = match planning.done.try_recv() {
            Ok(timeline) => timeline,
            Err(TryRecvError::Empty) => return,
            Err(TryRecvError::Disconnected) => return self.planning = None,
        };
        let Some(Planning { from, songs: [a, b], .. }) = self.planning.take() else { return };
        let same = self.current.as_ref().is_some_and(|c| Arc::ptr_eq(&c.song, &a))
            && self.next.as_ref().and_then(|n| n.song.as_ref()).is_some_and(|s| Arc::ptr_eq(s, &b));
        let in_time = self.at().is_some_and(|(p, at)| p.number == from && at < timeline.join_from());
        if self.unplanned || !same || !in_time || self.locked() {
            self.unplanned = true;
            return;
        }
        self.send(timeline, true, |number, timeline| Command::Swap { number, timeline, from, shift: 0 });
    }

    /// Plays a song from a point, whatever was playing before.
    fn begin(&mut self, id: i64, song: Arc<Song>, seconds: f64) {
        self.current = Some(Current { id, song: song.clone(), since: seconds });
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
        if let Some(current) = self.current.as_mut().filter(|_| !playing.mixes || at < playing.timeline.join_from()) {
            current.since = seconds.max(0.0);
            self.unplanned |= self.switches.longest > 0.0;
        }
        let _ = self.commands.send(Command::Seek { on: number, at: at.min(playing.timeline.len().saturating_sub(1)) });
        self.saved.1 = Instant::now() - Duration::from_secs(60);
    }

    /// Takes up a song's newly found or corrected beats, and its singing.
    fn refresh(&mut self, id: i64) {
        let locked = self.locked();
        let current = self.current.as_ref().is_some_and(|c| c.id == id);
        let next = self.next.as_ref().is_some_and(|n| n.id == id && n.song.is_some());
        if !(current || next) || locked {
            return;
        }
        let Ok(known) = self.library.known(id) else { return };
        let voices = self.library.voices(id).ok().flatten().map(Arc::new);
        let part_voices = self.switches.part_voices;
        let update = |song: &mut Arc<Song>| {
            let beats = known.beats();
            let (same_beats, same_voices) = (song.beats == beats, song.voices == voices);
            if !(same_beats && same_voices) {
                *song = Arc::new(Song { beats, voices: voices.clone(), ..(**song).clone() });
            }
            !same_beats || (part_voices && !same_voices)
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
        let in_booth = self.booth_place();
        let place = in_booth.unwrap_or_else(|| Place { id: self.current.as_ref().map(|c| c.id), seconds: self.seconds() });
        if (in_booth.is_some() || self.at().is_some()) && place != self.saved.0 {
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
        let (hands, front) = self.hands(on_deck).unzip();
        let in_front = hands.as_ref().zip(front).and_then(|(h, side): (&booth::Hands, usize)| Some(h.decks[side].as_ref()?.song.clone()));
        let current = self.current.as_ref().map(|c| on_deck(c.id, Some(&c.song))).or(in_front);
        let next = self.next.as_ref().map(|n| on_deck(n.id, n.song.as_ref()));
        let playing = self.playing.as_ref();
        let mut played: Vec<i64> = self.played.iter().copied().collect();
        played.sort();
        *self.now.lock().unwrap() = Now {
            number: playing.map_or(0, |p| p.number),
            playing: if hands.is_some() { self.decks_playing() } else { self.wants_play },
            mix: playing.filter(|p| p.mixes && next.is_some()).map(|p| p.timeline.summary.clone()),
            by_hand: self.fade_by_hand().is_some(),
            busy: self.hurry == Hurry::Skip,
            current,
            next,
            queue: self.queue.clone(),
            played,
            hands,
        };
        let current = self.current.iter().map(|c| (c.id, &c.song)).chain(self.songs_in_hand());
        let next = self.next.iter().filter_map(|n| Some((n.id, n.song.as_ref()?)));
        *self.on_show.lock().unwrap() = current.chain(next).map(|(id, song)| (id, Arc::downgrade(&song.frames))).collect();
        let ids = self.songs_in_hand().map(|(id, _)| id).chain(self.current.iter().map(|c| c.id)).chain(self.next.iter().map(|n| n.id));
        *self.urgent.lock().unwrap() = Urgent { needed: ids.collect(), soon: self.queue.iter().map(|q| q.id).chain(self.after_queue().unwrap_or_default()).collect() };
        (self.tell)(News::Now);
    }
}
