//! Works through the library in the background, reading titles and finding beats.

use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering::Relaxed},
        Arc, Condvar, Mutex,
    },
    thread::{self, JoinHandle},
    time::Duration,
};

use anyhow::Result;
use groovebox_engine::{
    analyse::{on_each_thread, Analyser},
    decode,
    song::Song,
};
use serde::Serialize;

use crate::{
    dj::{Ask, Desk},
    library::{Library, Progress},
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

/// The name of the setting for whether finding beats is paused.
const PAUSED: &str = "beatsPaused";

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
        let plan = Arc::new(Plan { paused: AtomicBool::new(library.setting(PAUSED)), asked: Mutex::default() });
        let reading = {
            let (library, work, beats, tell) = (library.clone(), titles.clone(), beats.clone(), tell.clone());
            thread::spawn(move || {
                give_way();
                if library.rescan().unwrap_or(false) {
                    tell(News::Library);
                    beats.wake();
                }
                while !work.stopped() {
                    if !read_titles(&library, &tell) {
                        work.wait();
                    }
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
        self.library.save_setting(PAUSED, &paused)
    }

    /// Finds the beats of these songs before the rest, even while it's paused.
    pub fn ask(&self, songs: &[i64]) -> Result<()> {
        let todo = self.library.some_songs(songs)?;
        {
            let mut asked = self.plan.asked.lock().unwrap();
            for song in todo.iter().filter(|s| !s.checked && !s.missing) {
                if !asked.contains(&song.id) {
                    asked.push(song.id);
                }
            }
        }
        self.beats.wake();
        self.news();
        Ok(())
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
        Ok(State { progress: library.progress()?, paused: self.paused.load(Relaxed), asked: self.asked.lock().unwrap().len() })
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
        self.asked.lock().unwrap().retain(|id| !songs.contains(id));
    }
}

/// Reads the next few titles, artists and lengths. False when there are none left.
fn read_titles(library: &Library, tell: &Tell) -> bool {
    let batch = library.untagged(40).unwrap_or_default();
    if batch.is_empty() {
        return false;
    }
    let read: Vec<_> = batch
        .into_iter()
        .map(|(id, path)| (id, catch_unwind(|| decode::about(&path)).ok().and_then(Result::ok).unwrap_or_default()))
        .collect();
    if library.save_tags(&read).is_err() {
        return false;
    }
    tell(News::Songs(read.iter().map(|(id, _)| *id).collect()));
    true
}

fn find_beats(library: &Library, plan: &Plan, desk: &Desk, models: &Path, work: &Work, tell: &Tell) {
    let mut analyser = None;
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
