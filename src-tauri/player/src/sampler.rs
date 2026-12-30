//! The sampler: takes hold of what was just playing, changes it, saves it, and plays it on pads.
//! Samples are saved as `My Samples\Category\Name.wav` in the app's own folder.

use std::{
    collections::HashMap,
    f64::consts::{FRAC_1_SQRT_2, SQRT_2},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU32, AtomicU64, Ordering::Relaxed},
        mpsc::{channel, Sender},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};

use anyhow::{anyhow, ensure, Context, Result};
use groovebox_engine::{
    analyse::Analyser,
    chop,
    deck::Command,
    grab::{full, Small, LONGEST},
    pads::{Hit, Press, Repeat, Sample, Shape, SLOTS, WAITING},
    snippet::{self, Edit},
    SAMPLE_RATE,
};
use serde::{Deserialize, Deserializer, Serialize};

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
/// How far a pad's note can go up or down, in semitones.
const PITCH: f64 = 24.0;
/// The longest that a pad can fade or blend for, in seconds.
const FADE: f64 = 10.0;
const RATE: f64 = SAMPLE_RATE as f64;

/// What's on a pad, and how it plays.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Pad {
    pub path: PathBuf,
    /// The part of the file that it plays, in seconds, or all of it.
    pub part: Option<(f64, f64)>,
    /// Which piece that is, counting from 1.
    pub piece: Option<u32>,
    /// In semitones. Higher is faster too.
    pub pitch: f64,
    pub volume: f32,
    pub reverse: bool,
    /// Fades and the blend are in seconds.
    pub fade_in: f64,
    pub fade_out: f64,
    #[serde(alias = "looped", deserialize_with = "repeat")]
    pub repeat: Repeat,
    pub blend: f64,
    /// It stops when it's let go.
    pub hold: bool,
    /// Filling the pads leaves this one alone.
    pub keep: bool,
}

impl Default for Pad {
    fn default() -> Self {
        Self { path: PathBuf::new(), part: None, piece: None, pitch: 0.0, volume: 1.0, reverse: false, fade_in: 0.0, fade_out: 0.0, repeat: Repeat::Off, blend: 0.005, hold: false, keep: false }
    }
}

/// Pads used to be saved with only a yes or no.
fn repeat<'de, D: Deserializer<'de>>(from: D) -> Result<Repeat, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Saved {
        Old(bool),
        New(Repeat),
    }
    Ok(match Saved::deserialize(from)? {
        Saved::Old(on) => round(on),
        Saved::New(repeat) => repeat,
    })
}

fn round(on: bool) -> Repeat {
    if on { Repeat::Round } else { Repeat::Off }
}

impl Pad {
    fn step(&self) -> f64 {
        2f64.powf(self.pitch.clamp(-PITCH, PITCH) / 12.0)
    }

    /// The part it plays of a file with so many frames.
    fn frames(&self, len: usize) -> (usize, usize) {
        let Some((from, to)) = self.part else { return (0, len) };
        let at = |seconds: f64| ((seconds.max(0.0) * RATE).round() as usize).min(len);
        (at(from).min(at(to)), at(to))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Pads {
    #[serde(deserialize_with = "sixteen")]
    pub pads: [Option<Pad>; PADS],
    pub volume: f32,
    /// Samples wait for the next beat of the music.
    pub on_beat: bool,
    /// Each pad cuts off the one before.
    pub alone: bool,
    /// Samples go at the speed of the song that's playing.
    pub match_tempo: bool,
}

/// What the user has chosen in Options for cutting, saving and new pads. Times are in seconds.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Rules {
    /// How far a drum hit has to stand out to be cut at, where 1 is usual.
    pub least: f32,
    pub apart: f64,
    pub lead: f64,
    /// The least that a saved sample fades at its ends.
    pub ease: f64,
    /// What a sample's pad is like when it's first put there.
    pub hold: bool,
    pub repeat: Repeat,
    pub fade_in: f64,
    pub fade_out: f64,
    pub volume: f32,
}

impl Default for Rules {
    fn default() -> Self {
        let chop::How { least, apart, lead } = chop::How::default();
        Self { least, apart, lead, ease: snippet::EASE, hold: false, repeat: Repeat::Off, fade_in: 0.0, fade_out: 0.0, volume: 1.0 }
    }
}

impl Rules {
    fn pad(&self, path: PathBuf, looped: bool) -> Pad {
        let repeat = if looped { Repeat::Round } else { self.repeat };
        Pad { path, repeat, hold: self.hold, fade_in: self.fade_in, fade_out: self.fade_out, volume: self.volume, ..Pad::default() }
    }
}

/// There used to be only eight.
fn sixteen<'de, D: Deserializer<'de>>(from: D) -> Result<[Option<Pad>; PADS], D::Error> {
    let mut saved = Vec::<Option<Pad>>::deserialize(from)?.into_iter();
    Ok(std::array::from_fn(|_| saved.next().flatten()))
}

impl Default for Pads {
    fn default() -> Self {
        Self { pads: Default::default(), volume: 1.0, on_beat: true, alone: false, match_tempo: false }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct Samples {
    pub made: Vec<Made>,
    pub pads: Pads,
    /// A picture of the sound on each pad, or nothing if there's none, or its file has gone.
    pub pictures: Vec<Option<Vec<u8>>>,
    /// The tempo of each one's file, if its beats were saved in it.
    pub tempos: Vec<Option<f64>>,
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
    /// The file that it was opened from or saved as, and the changes that made that from this.
    saved: Option<(PathBuf, Edit)>,
}

/// A file that's on a pad, or on several.
struct File {
    sound: Sample,
    tempo: Option<f64>,
}

/// A pad's sound, ready to play.
#[derive(Clone)]
struct Fitted {
    file: Arc<File>,
    /// The part of the file, in frames, and how much faster it was made.
    part: (usize, usize),
    speed: f64,
    sound: Sample,
    shape: Shape,
    picture: Vec<u8>,
}

#[derive(Default)]
struct State {
    /// The sound being changed. There's only one, as each can be 20 MB.
    take: Option<Take>,
    pads: Pads,
    rules: Rules,
    /// The files on the pads, or nothing for one that can't be played.
    files: HashMap<PathBuf, Option<Arc<File>>>,
    fitted: [Option<Fitted>; PADS],
    /// The sound thread mustn't be the last to let go of a sample, so they're held here
    /// until it has.
    lent: Vec<Sample>,
}

impl State {
    fn lend(&mut self, sample: &Sample) {
        self.tidy();
        // Held twice, it would look as if something else still had it.
        if !self.lent.iter().any(|s| Arc::ptr_eq(s, sample)) {
            self.lent.push(sample.clone());
        }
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
    /// Counts the times that anything was played.
    presses: Arc<AtomicU64>,
    /// Held while the pads are changed.
    changing: Arc<Mutex<()>>,
}

impl Sampler {
    pub fn start(folder: PathBuf, models: PathBuf, library: Arc<Library>, desk: Desk, send: Sender<Command>) -> Self {
        let pads: Pads = library.setting("pads");
        let state = Arc::new(Mutex::new(State { pads: Pads { pads: Default::default(), ..pads.clone() }, ..State::default() }));
        let sampler = Self { folder, models, library, desk, send, state, ids: Arc::default(), asked: Arc::default(), presses: Arc::default(), changing: Arc::default() };
        let this = sampler.clone();
        // Reading the files can take a moment, and the window shouldn't wait for it. Anything
        // that asks about the pads does, or it would think they were empty.
        let (tell, begun) = channel();
        thread::spawn(move || {
            let _changing = this.changing.lock().unwrap();
            let _ = tell.send(());
            this.put(pads);
        });
        let _ = begun.recv();
        sampler.follow_tempo();
        sampler
    }

    /// Makes the pads fit again when the song's tempo changes, until the sampler has gone.
    fn follow_tempo(&self) {
        let (state, send, tempo, changing) = (Arc::downgrade(&self.state), self.send.clone(), self.desk.tempo.clone(), self.changing.clone());
        thread::spawn(move || {
            let (mut last, mut done) = (None, None);
            loop {
                thread::sleep(Duration::from_millis(100));
                let Some(state) = state.upgrade() else { return };
                let now = tempo.get();
                // While a fader's being moved, it waits for that to stop.
                if now == last && now != done {
                    let _changing = changing.lock().unwrap();
                    let pads = state.lock().unwrap().pads.clone();
                    if pads.match_tempo {
                        load(&state, &send, &pads, now);
                    }
                    done = now;
                }
                last = now;
            }
        });
    }

    fn next_press(&self) -> Press {
        self.presses.fetch_add(1, Relaxed) + 1
    }

    fn hit(&self, hit: Hit) {
        let _ = self.send.send(Command::Pads(hit));
    }

    // ---- Changing a sample ----

    /// `id` is from when it was asked for: one that was slow to open can't replace a later one.
    fn take_up(&self, id: u32, sound: Vec<[i16; 2]>, rhythm: Option<Rhythm>, file: Option<&Path>) -> Taken {
        let seconds = sound.len() as f64 / RATE;
        let mut state = self.state.lock().unwrap();
        if state.take.as_ref().is_none_or(|t| t.id < id) {
            let saved = file.map(|f| (f.to_path_buf(), Edit::whole(seconds)));
            state.take = Some(Take { id, sound: Arc::new(sound), rhythm, saved });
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
        ensure!(sound.len() > SAMPLE_RATE as usize / 2, "Nothing has played yet. Play something, then grab it. For your browser or another app, switch on “Other apps” at the top first");
        Ok(self.take_up(id, sound, None, None))
    }

    /// Opens a copy of a song. What's saved from it is always a new sample, and the song is left alone.
    pub fn open_song(&self, path: &Path) -> Result<Taken> {
        let id = self.next_id();
        let (sound, _) = snippet::read(path)?;
        Ok(self.take_up(id, sound, None, None))
    }

    /// Opens one that was saved.
    pub fn open(&self, path: &Path) -> Result<Taken> {
        let id = self.next_id();
        let (sound, times) = snippet::read(path)?;
        let rhythm = tempo_of(&times).map(|bpm| Rhythm { bars: vec![false; times.len()], times, bpm });
        Ok(self.take_up(id, sound, rhythm, Some(path)))
    }

    pub fn set_rules(&self, rules: Rules) {
        self.state.lock().unwrap().rules = rules;
    }

    fn rules(&self) -> Rules {
        self.state.lock().unwrap().rules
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

    /// When to cut the part from one time to another: just before the clearest drum hits in it, up to
    /// `most` of them.
    pub fn hits(&self, id: u32, from: f64, to: f64, most: usize) -> Result<Vec<f64>> {
        let sound = self.taken(id)?.sound;
        let Rules { least, apart, lead, .. } = self.rules();
        let at = |seconds: f64| ((seconds.max(0.0) * RATE).round() as usize).min(sound.len());
        let (from, to) = (at(from).min(at(to)), at(to));
        Ok(chop::hits(&sound[from..to], most, &chop::How { least, apart, lead }).into_iter().map(|cut| (from + cut) as f64 / RATE).collect())
    }

    /// Plays it as it would be with these changes, from `at` seconds into the result.
    pub fn listen(&self, id: u32, edit: &Edit, gain: f32, looped: bool, at: f64) -> Result<()> {
        let turn = self.asked.fetch_add(1, Relaxed) + 1;
        // Made to go round, as that can be switched on while it plays.
        let sample = Arc::new(snippet::cut(&self.taken(id)?.sound, edit, true));
        let mut state = self.state.lock().unwrap();
        if self.asked.load(Relaxed) != turn {
            return Ok(());
        }
        state.lend(&sample);
        self.play_alone(sample, gain, looped, at);
        Ok(())
    }

    fn play_alone(&self, sample: Sample, gain: f32, looped: bool, at: f64) {
        self.hit(Hit::Load { slot: LISTEN, sample: Some(sample), shape: Shape::default(), carry: false });
        self.tune(gain, looped);
        self.hit(Hit::Play { slot: LISTEN, at: (at.max(0.0) * RATE) as usize, when: None, press: self.next_press() });
    }

    /// Changes the volume and repeating of the sample that's being listened to.
    pub fn tune(&self, gain: f32, looped: bool) {
        self.hit(Hit::Gain { slot: LISTEN, gain: gain.clamp(0.0, 4.0) });
        self.hit(Hit::Loop { slot: LISTEN, on: looped });
    }

    pub fn stop_listening(&self) {
        // Held so that one that's about to play can't get in after this.
        let _state = self.state.lock().unwrap();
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
            self.play_alone(sample, 1.0, false, 0.0);
        }
        Ok(())
    }

    /// Saves it with its changes, in place of `old` if there is one. Gives back where it was saved.
    #[allow(clippy::too_many_arguments)]
    pub fn save(&self, id: u32, edit: &Edit, beats: &[f64], gain: f32, looped: bool, category: &str, name: &str, old: Option<&Path>) -> Result<PathBuf> {
        let take = self.taken(id)?;
        let mut sound = snippet::eased(&take.sound, edit, looped, self.rules().ease.clamp(0.0, 1.0));
        ensure!(sound.len() as f64 >= snippet::SHORTEST * SAMPLE_RATE as f64, "There's nothing in the part you marked");
        ensure!(!too_long(&sound), "That would be longer than {} minutes. Mark a shorter part, or speed it up", LONGEST / 60);
        snippet::turn(&mut sound, gain.clamp(0.0, 4.0));
        // Pads may be playing pieces of the file that this takes the place of.
        let before = take.saved.filter(|(path, _)| Some(path.as_path()) == old).map(|(_, before)| before);
        let moved = |time: f64| before.map_or(time, |before| edit.place(before.back(time)));
        let path = self.store(&sound, &snippet::beats_left(beats, edit), looped, category, name, old, moved)?;
        if let Some(take) = self.state.lock().unwrap().take.as_mut().filter(|t| t.id == id) {
            take.saved = Some((path.clone(), *edit));
        }
        Ok(path)
    }

    /// Saves a finished sample.
    pub fn keep(&self, sound: &[Small], beats: &[f64], looped: bool, category: &str, name: &str, old: Option<&Path>) -> Result<PathBuf> {
        self.store(sound, beats, looped, category, name, old, |time| time)
    }

    /// Pads with the old one get the new one, and otherwise it goes on the first empty pad. `moved`
    /// says where a time in the old one is now.
    #[allow(clippy::too_many_arguments)]
    fn store(&self, sound: &[Small], beats: &[f64], looped: bool, category: &str, name: &str, old: Option<&Path>, moved: impl Fn(f64) -> f64) -> Result<PathBuf> {
        ensure!(!too_long(sound), "Samples can be up to {} minutes long", LONGEST / 60);
        // What takes its place is always a WAV, so another kind of file is left alone.
        let old = old.filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("wav")));
        let path = files::keep(&self.folder, category, name, "wav", &snippet::to_wav(sound, beats), old)?;
        let _changing = self.changing.lock().unwrap();
        let (mut pads, rules) = {
            let mut state = self.state.lock().unwrap();
            state.files.remove(&path); // so it's read again
            (state.pads.clone(), state.rules)
        };
        let seconds = sound.len() as f64 / RATE;
        let mut found = false;
        for place in &mut pads.pads {
            let Some(pad) = place.as_mut().filter(|p| Some(p.path.as_path()) == old || p.path == path) else { continue };
            found = true;
            pad.path.clone_from(&path);
            match pad.part {
                // Pads that start out repeating go on doing it, though the sample itself doesn't.
                None if looped != (pad.repeat != Repeat::Off) => pad.repeat = if looped { Repeat::Round } else { rules.repeat },
                None => {}
                Some((from, to)) => {
                    let (from, to) = (moved(from), moved(to));
                    let (from, to) = (from.min(to).max(0.0), from.max(to).min(seconds));
                    if to - from < snippet::SHORTEST {
                        *place = None; // that piece was cut off
                    } else {
                        pad.part = Some((from, to));
                    }
                }
            }
        }
        if !found {
            if let Some(empty) = pads.pads.iter_mut().find(|p| p.is_none()) {
                *empty = Some(rules.pad(path.clone(), looped));
            }
        }
        self.put(pads);
        Ok(path)
    }

    // ---- The pads ----

    pub fn samples(&self) -> Samples {
        let _changing = self.changing.lock().unwrap();
        let state = self.state.lock().unwrap();
        let picture = |fitted: &Fitted| {
            let columns = fitted.picture.chunks(2);
            if fitted.shape.reverse { columns.rev().flatten().copied().collect() } else { fitted.picture.clone() }
        };
        let pads = state.pads.clone();
        let pictures = state.fitted.iter().map(|f| f.as_ref().map(picture)).collect();
        let tempos = state.fitted.iter().map(|f| f.as_ref()?.file.tempo).collect();
        drop(state);
        Samples { made: files::made(&self.folder, is_playable), pads, pictures, tempos }
    }

    pub fn set_pads(&self, pads: Pads) {
        let _changing = self.changing.lock().unwrap();
        self.put(pads);
    }

    /// Loads what's new, and saves what's on the pads.
    fn put(&self, pads: Pads) {
        load(&self.state, &self.send, &pads, self.desk.tempo.get());
        let _ = self.library.save_setting("pads", &pads);
        self.state.lock().unwrap().pads = pads;
    }

    /// A pad was pressed. Pads count from 1. One that repeats stops when it's pressed again, unless
    /// that's for letting go. Gives back the press if it stops when it's let go.
    pub fn press(&self, slot: usize) -> Option<Press> {
        let (stops, hold, on_beat) = {
            let state = self.state.lock().unwrap();
            let Some(pad) = slot.checked_sub(1).and_then(|i| state.pads.pads.get(i)?.as_ref()) else { return None };
            (pad.repeat != Repeat::Off && !pad.hold, pad.hold, state.pads.on_beat)
        };
        let press = self.next_press();
        if stops && self.desk.controls.pads()[slot] != 0 {
            self.hit(Hit::LetGo { slot, press });
        } else if on_beat {
            self.desk.ask(Ask::OnBeat { slot, press });
        } else {
            self.hit(Hit::Play { slot, at: 0, when: None, press });
        }
        hold.then_some(press)
    }

    /// Lets go of a press. If the pad has been pressed again since, that goes on.
    pub fn release(&self, slot: usize, press: Press) {
        if (1..SLOTS).contains(&slot) {
            self.hit(Hit::LetGo { slot, press });
        }
    }

    /// Stops one pad, or everything.
    pub fn stop(&self, slot: Option<usize>) {
        let _state = self.state.lock().unwrap();
        let press = self.presses.load(Relaxed);
        match slot {
            Some(slot) if (1..SLOTS).contains(&slot) => self.hit(Hit::LetGo { slot, press }),
            Some(_) => {}
            None => {
                self.asked.fetch_add(1, Relaxed);
                self.hit(Hit::StopAll { press });
            }
        }
    }

    /// Where each slot has got to in seconds, or -1 if it's quiet and -2 if it's waiting for the beat.
    pub fn places(&self) -> [f64; SLOTS] {
        self.state.lock().unwrap().tidy();
        self.desk.controls.pads().map(|at| match at {
            0 => -1.0,
            WAITING => -2.0,
            at => (at - 1) as f64 / RATE,
        })
    }

    pub fn delete(&self, path: &Path) -> Result<()> {
        ensure!(is_playable(path), "That isn't a sample");
        files::delete(&self.folder, path)?;
        let _changing = self.changing.lock().unwrap();
        let mut pads = self.state.lock().unwrap().pads.clone();
        pads.pads.iter_mut().filter(|p| p.as_ref().is_some_and(|p| p.path == path)).for_each(|p| *p = None);
        self.put(pads);
        Ok(())
    }

    pub fn folder(&self) -> Result<&Path> {
        std::fs::create_dir_all(&self.folder).context("The folder couldn't be made")?;
        Ok(&self.folder)
    }
}

/// The tempo of evenly spaced beats, in beats a minute.
fn tempo_of(beats: &[f64]) -> Option<f64> {
    let (first, last) = (beats.first()?, beats.last()?);
    (beats.len() > 1).then(|| 60.0 * (beats.len() - 1) as f64 / (last - first).max(0.01))
}

/// How much faster to make a sample, keeping its notes, so that it goes with a song once it's played
/// at `step`. One that's nearer to half or twice the song's tempo goes at that.
fn speed_for(sample: Option<f64>, song: Option<f64>, step: f64) -> f64 {
    let (Some(sample), Some(song)) = (sample.filter(|t| *t > 1.0), song.filter(|t| *t > 1.0)) else { return 1.0 };
    let mut speed = song / sample;
    while speed > SQRT_2 {
        speed /= 2.0;
    }
    while speed < FRAC_1_SQRT_2 {
        speed *= 2.0;
    }
    speed / step
}

/// Gets the pads' sounds ready, and gives the sound thread what's different. Only one at a time.
fn load(state: &Mutex<State>, send: &Sender<Command>, pads: &Pads, tempo: Option<f64>) {
    let (mut files, old) = {
        let state = state.lock().unwrap();
        (state.files.clone(), state.fitted.clone())
    };
    files.retain(|path, _| pads.pads.iter().flatten().any(|p| p.path == *path));
    for pad in pads.pads.iter().flatten() {
        // One whose file has gone stays on the pad, but can't be played.
        files.entry(pad.path.clone()).or_insert_with(|| snippet::read(&pad.path).ok().map(|(sound, beats)| Arc::new(File { sound: Arc::new(sound), tempo: tempo_of(&beats) })));
    }
    let mut fitted: [Option<Fitted>; PADS] = Default::default();
    for (i, pad) in pads.pads.iter().enumerate() {
        let Some(pad) = pad else { continue };
        let Some(file) = files.get(&pad.path).cloned().flatten() else { continue };
        let part = pad.frames(file.sound.len());
        let step = pad.step();
        let speed = if pads.match_tempo { speed_for(file.tempo, tempo, step) } else { 1.0 };
        let speed = if (speed - 1.0).abs() < 0.001 { 1.0 } else { speed };
        let same = |f: &&Fitted| Arc::ptr_eq(&f.file, &file) && f.part == part;
        let known = || fitted.iter().chain(&old).flatten().filter(same);
        let sound = if speed == 1.0 {
            file.sound.clone()
        } else {
            known().find(|f| f.speed == speed).map_or_else(
                || {
                    Arc::new(snippet::paced(&file.sound, part, speed))
                },
                |f| f.sound.clone(),
            )
        };
        let picture = known().next().map_or_else(|| snippet::outline(&file.sound, part.0 as f64 / RATE, part.1 as f64 / RATE, PICTURE), |f| f.picture.clone());
        let (from, to) = if speed == 1.0 { part } else { (0, sound.len()) };
        let time = |seconds: f64| seconds.clamp(0.0, FADE);
        let shape = Shape {
            from,
            to,
            step,
            gain: (pad.volume * pads.volume).clamp(0.0, 4.0),
            reverse: pad.reverse,
            fade_in: time(pad.fade_in),
            fade_out: time(pad.fade_out),
            repeat: pad.repeat,
            blend: time(pad.blend),
        };
        fitted[i] = Some(Fitted { file, part, speed, sound, shape, picture });
    }
    let mut state = state.lock().unwrap();
    let hit = |hit: Hit| drop(send.send(Command::Pads(hit)));
    for (i, (new, old)) in fitted.iter().zip(&old).enumerate() {
        let slot = i + 1;
        match (new, old) {
            (Some(new), Some(old)) if Arc::ptr_eq(&new.sound, &old.sound) && new.shape == old.shape => {}
            (Some(new), old) => {
                state.lend(&new.sound);
                // The same piece carries on if it's playing, and any other has to be pressed.
                let carry = old.as_ref().is_some_and(|old| Arc::ptr_eq(&old.file, &new.file) && old.part == new.part);
                hit(Hit::Load { slot, sample: Some(new.sound.clone()), shape: new.shape, carry });
            }
            (None, Some(_)) => hit(Hit::Load { slot, sample: None, shape: Shape::default(), carry: false }),
            (None, None) => {}
        }
    }
    hit(Hit::Alone(pads.alone));
    (state.files, state.fitted) = (files, fitted);
}

fn too_long(sound: &[Small]) -> bool {
    sound.len() > (LONGEST + 1) * SAMPLE_RATE as usize
}
