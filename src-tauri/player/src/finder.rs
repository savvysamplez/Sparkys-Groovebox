//! Works through the library in the background, reading titles and finding beats.

use std::{
    collections::HashSet,
    panic::{catch_unwind, AssertUnwindSafe},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering::Relaxed},
        Arc, Condvar, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

use anyhow::Result;
use groovebox_engine::{
    analyse::{on_each_thread, Analyser},
    decode, ears,
    song::Song,
};
use serde::Serialize;

use crate::{
    choose::Switches,
    dj::{Ask, Desk},
    library::{Library, Progress, Wanted},
    News, Tell,
};

/// Lets the background work be woken when songs are added, and stopped.
#[derive(Default)]
pub struct Work {
    stop: AtomicBool,
    more: Mutex<bool>,
    bell: Condvar,
    /// The song being worked on.
    busy: Mutex<Option<i64>>,
}

impl Work {
    pub fn wake(&self) {
        *self.more.lock().unwrap() = true;
        self.bell.notify_all();
    }

    fn wait(&self) {
        let more = self.more.lock().unwrap();
        let (mut more, _) = self.bell.wait_timeout_while(more, Duration::from_secs(5), |more| !*more).unwrap();
        *more = false;
    }

    fn stopped(&self) -> bool {
        self.stop.load(Relaxed)
    }
}

/// The name of the setting for whether every song's beats are found without being asked for.
/// It's off until it's turned on, as it's a lot of work for a big folder.
pub const BY_ITSELF: &str = "beatsByItself";

/// How often to look in the folders for new songs, if the user wants that done while the app is open.
const LOOK_AGAIN: Duration = Duration::from_secs(5 * 60);

/// Which songs to find beats in.
struct Plan {
    /// Only do the songs that are needed now, and the ones that were asked for.
    paused: AtomicBool,
    /// Songs that were picked out to be done, which go before the rest.
    asked: Mutex<Vec<i64>>,
}

/// How finding beats is going.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct State {
    #[serde(flatten)]
    pub progress: Progress,
    pub paused: bool,
    /// How many of the songs that were asked for are still to do.
    pub asked: usize,
    /// How many have had their keys looked for.
    pub keys: i64,
}

pub struct Finder {
    pub titles: Arc<Work>,
    pub beats: Arc<Work>,
    library: Arc<Library>,
    plan: Arc<Plan>,
    tell: Tell,
    threads: Mutex<Vec<JoinHandle<()>>>,
}

impl Finder {
    pub fn start(library: Arc<Library>, desk: Desk, models: PathBuf, tell: Tell) -> Finder {
        let (titles, beats) = (Arc::new(Work::default()), Arc::new(Work::default()));
        let plan = Arc::new(Plan { paused: AtomicBool::new(!library.setting::<bool>(BY_ITSELF)), asked: Mutex::default() });
        let reading = {
            let (library, plan, desk, work, beats, tell) = (library.clone(), plan.clone(), desk.clone(), titles.clone(), beats.clone(), tell.clone());
            thread::spawn(move || {
                give_way();
                let look = || {
                    let new = library.rescan().unwrap_or(false);
                    if new {
                        tell(News::Library);
                        beats.wake();
                    }
                    new
                };
                let when = || library.choice("findNew", "open".to_string());
                if when() != "never" {
                    look();
                }
                let mut looked = Instant::now();
                let mut short = 0;
                while !work.stopped() {
                    if let Some(gone) = read_titles(&library, &tell) {
                        if !gone.is_empty() {
                            short += gone.len();
                            plan.done(&gone);
                            tell(News::Gone(gone.clone()));
                            desk.ask(Ask::Removed(gone));
                        }
                        continue;
                    }
                    if short > 0 {
                        tell(News::Short { count: std::mem::take(&mut short), seconds: library.shortest() });
                        beats.wake(); // which says how many there are to do now
                    }
                    if looked.elapsed() > LOOK_AGAIN {
                        let new = when() == "often" && look();
                        looked = Instant::now();
                        if new {
                            continue;
                        }
                    }
                    work.wait();
                }
            })
        };
        let finding = {
            let (library, plan, work, tell) = (library.clone(), plan.clone(), beats.clone(), tell.clone());
            thread::spawn(move || {
                give_way();
                find_beats(&library, &plan, &desk, &models, &work, &tell);
            })
        };
        Finder { titles, beats, library, plan, tell, threads: Mutex::new(vec![reading, finding]) }
    }

    /// New songs arrived.
    pub fn wake(&self) {
        self.titles.wake();
        self.beats.wake();
    }

    /// Stops finding beats once the song in hand is done, or carries on. Songs that are playing or
    /// next are still done, as they need their beats to mix. It stays that way until it's changed.
    pub fn pause(&self, paused: bool) -> Result<()> {
        self.plan.paused.store(paused, Relaxed);
        if paused {
            self.plan.asked.lock().unwrap().clear();
        }
        self.beats.wake();
        self.news();
        self.library.save_setting(BY_ITSELF, &!paused)
    }

    /// Finds the beats of these songs before the rest, even while it's paused.
    pub fn ask(&self, songs: &[i64]) -> Result<()> {
        let todo = self.library.some_songs(songs)?;
        {
            let mut asked = self.plan.asked.lock().unwrap();
            let already: HashSet<i64> = asked.iter().copied().collect();
            asked.extend(todo.iter().filter(|s| !s.checked && !s.missing && !already.contains(&s.id)).map(|s| s.id));
        }
        self.beats.wake();
        self.news();
        Ok(())
    }

    /// These were taken out of the library, so they aren't waited for any more.
    pub fn forget(&self, songs: &[i64]) {
        self.plan.done(songs);
        self.news();
    }

    pub fn state(&self) -> Result<State> {
        self.plan.state(&self.library)
    }

    fn news(&self) {
        if let Ok(progress) = self.state() {
            let finding = *self.beats.busy.lock().unwrap();
            (self.tell)(News::Beats { progress, finding });
        }
    }

    /// Finishes the song in hand, but doesn't wait long for it.
    pub fn stop(&self) {
        for work in [&self.titles, &self.beats] {
            work.stop.store(true, Relaxed);
            work.wake();
        }
        let threads = std::mem::take(&mut *self.threads.lock().unwrap());
        for _ in 0..20 {
            if threads.iter().all(|t| t.is_finished()) {
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
        if let Some(id) = self.beats.busy.lock().unwrap().take() {
            let _ = self.library.interrupted(id);
        }
    }
}

impl Plan {
    fn state(&self, library: &Library) -> Result<State> {
        Ok(State { progress: library.progress()?, paused: self.paused.load(Relaxed), asked: self.asked.lock().unwrap().len(), keys: library.keys_done()? })
    }

    /// The songs to do first, and whether to do the rest after them.
    fn next(&self, desk: &Desk) -> (Vec<i64>, bool) {
        let paused = self.paused.load(Relaxed);
        let mut first = desk.urgent.lock().unwrap().clone();
        first.needed.extend(self.asked.lock().unwrap().iter());
        if !paused {
            first.needed.append(&mut first.soon);
        }
        (first.needed, !paused)
    }

    /// These are done, or can't be.
    fn done(&self, songs: &[i64]) {
        let songs: HashSet<&i64> = songs.iter().collect();
        self.asked.lock().unwrap().retain(|id| !songs.contains(id));
    }
}

/// Reads the next few titles, artists and lengths, and gives back the ones that were too short
/// to stay. None when there are none left to read.
fn read_titles(library: &Library, tell: &Tell) -> Option<Vec<i64>> {
    let batch = library.untagged(40).unwrap_or_default();
    if batch.is_empty() {
        return None;
    }
    let read: Vec<_> = batch
        .into_iter()
        .map(|(id, path)| (id, catch_unwind(|| decode::about(&path)).ok().and_then(Result::ok).unwrap_or_default()))
        .collect();
    let gone = library.save_tags(&read).ok()?;
    tell(News::Songs(read.iter().map(|(id, _)| *id).filter(|id| !gone.contains(id)).collect()));
    Some(gone)
}

fn find_beats(library: &Library, plan: &Plan, desk: &Desk, models: &Path, work: &Work, tell: &Tell) {
    let mut analyser = None;
    let mut ears = None;
    let news = |finding| {
        if let Ok(progress) = plan.state(library) {
            tell(News::Beats { progress, finding });
        }
    };
    news(None);
    // Or the ones that do most of the work would hold up whatever else the PC is doing.
    on_each_thread(give_way);
    while !work.stopped() {
        let (first, rest) = plan.next(desk);
        let Ok(Some((id, path))) = library.next_unchecked(&first, rest) else {
            plan.done(&first);
            news(None);
            analyser = None; // frees the beat model's memory while there's nothing to do
            if listen(library, desk, models, &mut ears, tell) {
                continue;
            }
            ears = None;
            work.wait();
            continue;
        };
        if analyser.is_none() {
            match Analyser::new(models) {
                Ok(ready) => analyser = Some(ready),
                Err(e) => {
                    tell(News::Notice(format!("The beat finder couldn't start, so songs will fade instead of mixing. {e:#}")));
                    return;
                }
            }
        }
        if !library.starting(id).unwrap_or(false) {
            plan.done(&[id]);
            tell(News::Songs(vec![id]));
            continue;
        }
        *work.busy.lock().unwrap() = Some(id);
        news(Some(id));
        let found = analyser.as_mut().map(|a| {
            catch_unwind(AssertUnwindSafe(|| Song::load(&path, a).map(|song| song.findings())))
        });
        let saved = match found {
            Some(Ok(Ok(findings))) => library.save_findings(id, &findings),
            _ if !path.exists() => library.save_missing(id),
            Some(Ok(Err(problem))) => library.save_problem(id, &format!("{problem:#}")),
            _ => {
                analyser = None; // it may have been left in a bad state
                library.save_problem(id, "This file seems to be damaged")
            }
        };
        *work.busy.lock().unwrap() = None;
        match saved {
            Ok(()) => plan.done(&[id]),
            Err(_) => thread::sleep(Duration::from_secs(1)), // perhaps the disk is full
        }
        desk.ask(Ask::Refresh(id));
        tell(News::Songs(vec![id]));
        news(None);
    }
}

/// Listens to one song for its key or its singing, if either is wanted and there's one still to do.
/// Shuffle needs every song's key, but singing only matters in the songs that are about to be mixed.
fn listen(library: &Library, desk: &Desk, models: &Path, ears: &mut Option<ears::Ears>, tell: &Tell) -> bool {
    let switches: Switches = library.setting("switches");
    let urgent = desk.urgent.lock().unwrap().clone();
    let next = |songs: &[i64], wanted| library.next_unheard(songs, wanted).ok().flatten();
    let keys = switches.shuffle && switches.match_keys;
    let singing = next(&urgent.needed, Wanted { key: keys, voices: switches.part_voices });
    // The song list can show every song's key, and those come last.
    let shown = || {
        let all: Vec<i64> = if library.choice("colKey", false) { library.songs().ok()?.iter().filter(|s| s.key.is_none()).map(|s| s.id).collect() } else { Vec::new() };
        next(&all, Wanted { key: true, voices: false })
    };
    let Some((id, path, wanted)) = singing.or_else(|| next(&urgent.soon, Wanted { key: keys, voices: false })).or_else(shown) else { return false };
    if wanted.voices && ears.is_none() {
        *ears = ears::Ears::new(models).ok();
    }
    let heard = catch_unwind(AssertUnwindSafe(|| {
        let frames = decode::load(&path).ok()?;
        let key = wanted.key.then(|| ears::key(&frames));
        let voices = ears.as_mut().filter(|_| wanted.voices).and_then(|ears| ears.voices(&frames).ok());
        Some((key, voices))
    }));
    if heard.as_ref().is_ok_and(|h| h.is_none()) && !path.exists() {
        let _ = library.save_missing(id);
        tell(News::Songs(vec![id]));
        return true;
    }
    // One that can't be listened to is put down as having neither, so it isn't tried for ever.
    let (key, voices) = heard.ok().flatten().unwrap_or_default();
    let (key, voices) = (wanted.key.then(|| key.flatten()), wanted.voices.then(|| voices.unwrap_or_default()));
    if library.save_heard(id, key, voices.as_deref()).is_err() {
        thread::sleep(Duration::from_secs(1)); // perhaps the disk is full
    }
    desk.ask(Ask::Refresh(id));
    tell(News::Songs(vec![id]));
    true
}

/// Lets everything else on the PC go first, so finding beats never slows it down.
pub fn give_way() {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL};
        SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn every_thread_that_finds_beats_gives_way() {
        use windows_sys::Win32::System::Threading::{GetCurrentThread, GetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL};
        on_each_thread(give_way);
        let seen = Mutex::new(Vec::new());
        // SAFETY: it only asks about the thread it's on.
        on_each_thread(|| seen.lock().unwrap().push(unsafe { GetThreadPriority(GetCurrentThread()) }));
        let seen = seen.into_inner().unwrap();
        assert!(!seen.is_empty() && seen.iter().all(|p| *p == THREAD_PRIORITY_BELOW_NORMAL), "{seen:?}");
    }
}
