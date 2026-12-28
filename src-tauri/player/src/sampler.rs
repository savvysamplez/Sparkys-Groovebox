//! The sampler: takes hold of what was just playing, changes it, saves it, and plays it on pads.
//! Samples are saved as `My Samples\Category\Name.wav` in the app's own folder.

use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU32, Ordering::Relaxed},
        mpsc::{channel, Sender},
        Arc, Mutex,
    },
    thread,
};

use anyhow::{anyhow, ensure, Context, Result};
use groovebox_engine::{
    analyse::Analyser,
    deck::Command,
    grab::{full, Small, LONGEST},
    pads::{Hit, Sample, SLOTS, WAITING},
    snippet::{self, Edit},
    SAMPLE_RATE,
};
use serde::{Deserialize, Serialize};

use crate::{
    dj::{Ask, Desk},
    files::{self, Made}, finder,
    library::{is_playable, Library},
};

pub const PADS: usize = SLOTS - 1;
/// The slot for listening to a sample while it's changed.
const LISTEN: usize = 0;
/// How many columns a pad's picture has.
const PICTURE: usize = 60;

/// What's on a pad.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Pad {
    pub path: PathBuf,
    pub looped: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pads {
    pub pads: [Option<Pad>; PADS],
    pub volume: f32,
    /// Samples wait for the next beat of the music.
    pub on_beat: bool,
}

impl Default for Pads {
    fn default() -> Self {
        Self { pads: Default::default(), volume: 1.0, on_beat: true }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct Samples {
    pub made: Vec<Made>,
    pub pads: Pads,
    /// A picture of the sound on each pad, or nothing if there's none, or its file has gone.
    pub pictures: Vec<Option<Vec<u8>>>,
}

/// A sound that's ready to be changed.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Taken {
    pub id: u32,
    pub seconds: f64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Rhythm {
    pub times: Vec<f64>,
    /// Which of them start a bar.
    pub bars: Vec<bool>,
    pub bpm: f64,
}

#[derive(Clone)]
struct Take {
    id: u32,
    sound: Sample,
    rhythm: Option<Rhythm>,
}

#[derive(Default)]
struct State {
    /// The sound being changed. There's only one, as each can be 20 MB.
    take: Option<Take>,
    pads: Pads,
    loaded: [Option<Sample>; PADS],
    /// The sound thread mustn't be the last to let go of a sample, so they're held here
    /// until it has.
    lent: Vec<Sample>,
}

impl State {
    fn lend(&mut self, sample: &Sample) {
        self.tidy();
        self.lent.push(sample.clone());
    }

    /// Lets go of samples the sound thread has finished with.
    fn tidy(&mut self) {
        self.lent.retain(|s| Arc::strong_count(s) > 1);
    }
}

#[derive(Clone)]
pub struct Sampler {
    folder: PathBuf,
    models: PathBuf,
    library: Arc<Library>,
    desk: Desk,
    send: Sender<Command>,
    state: Arc<Mutex<State>>,
    ids: Arc<AtomicU32>,
    /// Counts what has been asked of the listening slot, so an old answer that took a while
    /// can't replace a newer one.
    asked: Arc<AtomicU32>,
    /// Counts the times everything was stopped, so a pad that was pressed before can't start after.
    stops: Arc<AtomicU32>,
    /// Held while the pads are changed.
    changing: Arc<Mutex<()>>,
}

impl Sampler {
    pub fn start(folder: PathBuf, models: PathBuf, library: Arc<Library>, desk: Desk, send: Sender<Command>) -> Self {
        let pads: Pads = library.setting("pads");
        let state = Arc::new(Mutex::new(State { pads: Pads { pads: Default::default(), ..pads.clone() }, ..State::default() }));
        let sampler = Self { folder, models, library, desk, send, state, ids: Arc::default(), asked: Arc::default(), stops: Arc::default(), changing: Arc::default() };
        let this = sampler.clone();
        // Reading the files can take a moment, and the window shouldn't wait for it. Anything
        // that asks about the pads does, or it would think they were empty.
        let (tell, begun) = channel();
        thread::spawn(move || {
            let _changing = this.changing.lock().unwrap();
            let _ = tell.send(());
            this.put(pads, None);
        });
        let _ = begun.recv();
        sampler
    }

    fn hit(&self, hit: Hit) {
        let _ = self.send.send(Command::Pads(hit));
    }

    // ---- Changing a sample ----

    /// `id` is from when it was asked for: one that was slow to open can't replace a later one.
    fn take_up(&self, id: u32, sound: Vec<[i16; 2]>, rhythm: Option<Rhythm>) -> Taken {
        let seconds = sound.len() as f64 / SAMPLE_RATE as f64;
        let mut state = self.state.lock().unwrap();
        if state.take.as_ref().is_none_or(|t| t.id < id) {
            state.take = Some(Take { id, sound: Arc::new(sound), rhythm });
        }
        Taken { id, seconds }
    }

    fn next_id(&self) -> u32 {
        self.ids.fetch_add(1, Relaxed) + 1
    }

    /// Takes a copy of the last so many seconds that played.
    pub fn grab(&self, seconds: usize) -> Result<Taken> {
        let id = self.next_id();
        let sound = self.desk.controls.grabber.take(seconds);
        ensure!(sound.len() > SAMPLE_RATE as usize / 2, "Nothing has played yet. Play something, then grab it");
        Ok(self.take_up(id, sound, None))
    }

    /// Opens one that was saved.
    pub fn open(&self, path: &Path) -> Result<Taken> {
        let id = self.next_id();
        let (sound, times) = snippet::read(path)?;
        let rhythm = (times.len() > 1).then(|| {
            let bpm = 60.0 * (times.len() - 1) as f64 / (times[times.len() - 1] - times[0]).max(0.01);
            Rhythm { bars: vec![false; times.len()], times, bpm }
        });
        Ok(self.take_up(id, sound, rhythm))
    }

    fn taken(&self, id: u32) -> Result<Take> {
        self.state.lock().unwrap().take.clone().filter(|t| t.id == id).ok_or_else(|| anyhow!("That sound has gone. Grab it again"))
    }

    /// Finds the beats, which takes a few seconds. There are none if it's short or has no steady beat.
    pub fn rhythm(&self, id: u32) -> Result<Option<Rhythm>> {
        let take = self.taken(id)?;
        if take.rhythm.is_some() {
            return Ok(take.rhythm);
        }
        let models = self.models.clone();
        // On a thread of its own, that everything else goes ahead of.
        let work = thread::spawn(move || -> Result<Option<Rhythm>> {
            finder::give_way();
            let frames: Vec<_> = take.sound.iter().copied().map(full).collect();
            let found = Analyser::new(&models)?.beats_of_part(&frames)?;
            let end = frames.len() as f64 / SAMPLE_RATE as f64;
            Ok(found.map(|b| {
                let (times, bars) = b.times.iter().copied().zip(b.is_bar).filter(|(t, _)| (0.0..end).contains(t)).unzip();
                Rhythm { times, bars, bpm: b.bpm }
            }))
        });
        let rhythm = work.join().map_err(|_| anyhow!("The beats couldn't be found"))??;
        if let Some(take) = self.state.lock().unwrap().take.as_mut().filter(|t| t.id == id) {
            take.rhythm.clone_from(&rhythm);
        }
        Ok(rhythm)
    }

    pub fn outline(&self, id: u32, from: f64, to: f64, count: usize) -> Result<Vec<u8>> {
        Ok(snippet::outline(&self.taken(id)?.sound, from, to, count.clamp(1, 8_000)))
    }

    /// Plays it as it would be with these changes, from `at` seconds into the result.
    pub fn listen(&self, id: u32, edit: &Edit, gain: f32, looped: bool, at: f64) -> Result<()> {
        let turn = self.asked.fetch_add(1, Relaxed) + 1;
        let sample = Arc::new(snippet::cut(&self.taken(id)?.sound, edit));
        let mut state = self.state.lock().unwrap();
        if self.asked.load(Relaxed) != turn {
            return Ok(());
        }
        state.lend(&sample);
        self.hit(Hit::Load { slot: LISTEN, sample: Some(sample) });
        self.tune(gain, looped);
        self.hit(Hit::Play { slot: LISTEN, at: (at.max(0.0) * SAMPLE_RATE as f64) as usize, when: None });
        Ok(())
    }

    /// Changes the volume and repeating of the sample that's being listened to.
    pub fn tune(&self, gain: f32, looped: bool) {
        self.hit(Hit::Gain { slot: LISTEN, gain: gain.clamp(0.0, 4.0) });
        self.hit(Hit::Loop { slot: LISTEN, on: looped });
    }

    pub fn stop_listening(&self) {
        self.asked.fetch_add(1, Relaxed);
        self.hit(Hit::Stop { slot: LISTEN });
    }

    /// Plays one that was saved, to hear what it is.
    pub fn hear(&self, path: &Path) -> Result<()> {
        let turn = self.asked.fetch_add(1, Relaxed) + 1;
        let sample = Arc::new(snippet::read(path)?.0);
        let mut state = self.state.lock().unwrap();
        if self.asked.load(Relaxed) == turn {
            state.lend(&sample);
            self.hit(Hit::Load { slot: LISTEN, sample: Some(sample) });
            self.tune(1.0, false);
            self.hit(Hit::Play { slot: LISTEN, at: 0, when: None });
        }
        Ok(())
    }

    /// Saves it with its changes, in place of `old` if there is one. Gives back where it was saved.
    #[allow(clippy::too_many_arguments)]
    pub fn save(&self, id: u32, edit: &Edit, beats: &[f64], gain: f32, looped: bool, category: &str, name: &str, old: Option<&Path>) -> Result<PathBuf> {
        let take = self.taken(id)?;
        let mut sound = snippet::cut(&take.sound, edit);
        ensure!(sound.len() as f64 >= snippet::SHORTEST * SAMPLE_RATE as f64, "There's nothing in the part you marked");
        ensure!(!too_long(&sound), "That would be longer than {} minutes. Mark a shorter part, or speed it up", LONGEST / 60);
        snippet::turn(&mut sound, gain.clamp(0.0, 4.0));
        self.keep(&sound, &snippet::beats_left(beats, edit), looped, category, name, old)
    }

    /// Saves a finished sample. Pads with the old one get the new one, and otherwise it goes on
    /// the first empty pad.
    pub fn keep(&self, sound: &[Small], beats: &[f64], looped: bool, category: &str, name: &str, old: Option<&Path>) -> Result<PathBuf> {
        ensure!(!too_long(sound), "Samples can be up to {} minutes long", LONGEST / 60);
        // What takes its place is always a WAV, so another kind of file is left alone.
        let old = old.filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("wav")));
        let path = files::keep(&self.folder, category, name, "wav", &snippet::to_wav(sound, beats), old)?;
        let _changing = self.changing.lock().unwrap();
        let mut pads = self.state.lock().unwrap().pads.clone();
        let new = Pad { path: path.clone(), looped };
        let had = |pad: &Option<Pad>| pad.as_ref().is_some_and(|p| Some(p.path.as_path()) == old || p.path == path);
        if pads.pads.iter().any(had) {
            pads.pads.iter_mut().filter(|p| had(p)).for_each(|p| *p = Some(new.clone()));
        } else if let Some(empty) = pads.pads.iter_mut().find(|p| p.is_none()) {
            *empty = Some(new);
        }
        self.put(pads, Some(&path));
        Ok(path)
    }

    // ---- The pads ----

    pub fn samples(&self) -> Samples {
        let _changing = self.changing.lock().unwrap();
        let state = self.state.lock().unwrap();
        let picture = |sample: &Sample| snippet::outline(sample, 0.0, sample.len() as f64 / SAMPLE_RATE as f64, PICTURE);
        let (pads, pictures) = (state.pads.clone(), state.loaded.iter().map(|s| s.as_ref().map(picture)).collect());
        drop(state);
        Samples { made: files::made(&self.folder, is_playable), pads, pictures }
    }

    pub fn set_pads(&self, pads: Pads) {
        let _changing = self.changing.lock().unwrap();
        self.put(pads, None);
    }

    /// Loads what's new. `again` is a file that has changed.
    fn put(&self, pads: Pads, again: Option<&Path>) {
        let old = self.state.lock().unwrap().pads.clone();
        for (i, (new, old)) in pads.pads.iter().zip(&old.pads).enumerate() {
            let slot = i + 1;
            let path = |pad: &Option<Pad>| pad.as_ref().map(|p| p.path.clone());
            if path(new) != path(old) || (again.is_some() && path(new).as_deref() == again) {
                // One whose file has gone stays on the pad, but can't be played.
                let sample = path(new).and_then(|p| snippet::read(&p).ok()).map(|(sound, _)| Arc::new(sound));
                let mut state = self.state.lock().unwrap();
                sample.iter().for_each(|s| state.lend(s));
                state.loaded[i].clone_from(&sample);
                self.hit(Hit::Load { slot, sample });
            }
            self.hit(Hit::Loop { slot, on: new.as_ref().is_some_and(|p| p.looped) });
            self.hit(Hit::Gain { slot, gain: pads.volume.clamp(0.0, 2.0) });
        }
        let _ = self.library.save_setting("pads", &pads);
        self.state.lock().unwrap().pads = pads;
    }

    /// A pad was pressed. Pads count from 1. One that repeats stops when it's pressed again.
    pub fn press(&self, slot: usize) {
        let (looped, on_beat) = {
            let state = self.state.lock().unwrap();
            let Some(pad) = slot.checked_sub(1).and_then(|i| state.pads.pads.get(i)?.as_ref()) else { return };
            (pad.looped, state.pads.on_beat)
        };
        if looped && self.desk.controls.pads()[slot] != 0 {
            self.hit(Hit::Stop { slot });
        } else if on_beat {
            self.desk.ask(Ask::OnBeat { slot, stop: self.stops.load(Relaxed), stops: self.stops.clone() });
        } else {
            self.hit(Hit::Play { slot, at: 0, when: None });
        }
    }

    /// Stops one pad, or everything.
    pub fn stop(&self, slot: Option<usize>) {
        match slot {
            Some(slot) if (1..SLOTS).contains(&slot) => self.hit(Hit::Stop { slot }),
            Some(_) => {}
            None => {
                self.asked.fetch_add(1, Relaxed);
                self.stops.fetch_add(1, Relaxed);
                self.hit(Hit::StopAll);
            }
        }
    }

    /// Where each slot has got to in seconds, or -1 if it's quiet and -2 if it's waiting for the beat.
    pub fn places(&self) -> [f64; SLOTS] {
        self.state.lock().unwrap().tidy();
        self.desk.controls.pads().map(|at| match at {
            0 => -1.0,
            WAITING => -2.0,
            at => (at - 1) as f64 / SAMPLE_RATE as f64,
        })
    }

    pub fn delete(&self, path: &Path) -> Result<()> {
        ensure!(is_playable(path), "That isn't a sample");
        files::delete(&self.folder, path)?;
        let _changing = self.changing.lock().unwrap();
        let mut pads = self.state.lock().unwrap().pads.clone();
        pads.pads.iter_mut().filter(|p| p.as_ref().is_some_and(|p| p.path == path)).for_each(|p| *p = None);
        self.put(pads, None);
        Ok(())
    }

    pub fn folder(&self) -> Result<&Path> {
        std::fs::create_dir_all(&self.folder).context("The folder couldn't be made")?;
        Ok(&self.folder)
    }
}

fn too_long(sound: &[Small]) -> bool {
    sound.len() > (LONGEST + 1) * SAMPLE_RATE as usize
}
