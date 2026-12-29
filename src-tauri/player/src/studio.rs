//! The studio: samples laid out on tracks to make something new. The screen works out what goes
//! where, and this loads the samples, fits them to the tempo, and plays or saves the result.
//! What's made is called a groove. They're saved as `My Grooves\Category\Name.groove`, and as
//! songs beside them.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU32, Ordering::Relaxed},
        mpsc::Sender,
        Arc, Mutex,
    },
    thread,
    time::{Duration, SystemTime},
};

use anyhow::{ensure, Context, Result};
use groovebox_engine::{
    deck::Command,
    dsp,
    grab::{small, Small},
    pads::Sample,
    score::{Clip, Score, Turn, LONGEST, TRACKS},
    snippet::{self, Edit},
    SAMPLE_RATE,
};
use serde::{Deserialize, Serialize};

use crate::{
    dj::{Ask, Desk},
    files::{self, Made},
};

const RATE: f64 = SAMPLE_RATE as f64;
/// The most sound that's held at once, in seconds, which is 106 MB.
const MOST: usize = 600;
const PICTURE: usize = 120;
const PAUSE: Duration = Duration::from_millis(200);
const ENDING: &str = "groove";

/// What to play. Times are in beats.
#[derive(Clone, Debug, Deserialize)]
pub struct Plan {
    /// How long a beat is, in seconds.
    pub beat: f64,
    pub beats: f64,
    pub levels: [f32; TRACKS],
    pub looped: bool,
    /// The only part that goes round, from one beat to another.
    #[serde(default)]
    pub around: Option<[f64; 2]>,
    pub parts: Vec<Part>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Part {
    pub path: PathBuf,
    pub speed: f64,
    pub track: usize,
    pub at: f64,
    pub long: f64,
    /// It starts again this often.
    pub every: f64,
    /// How far into all of that it starts.
    #[serde(default)]
    pub skip: f64,
    #[serde(default)]
    pub cut: Option<Cut>,
}

/// What's done to a sample as it's loaded, if it isn't all of it just as it is. Its file is left alone.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Cut {
    #[serde(flatten)]
    pub edit: Edit,
    pub gain: f32,
}

impl Cut {
    /// It can be made faster or slower than that as well, to fit the tempo.
    fn make(&self, sound: &[Small], speed: f64) -> Vec<Small> {
        let edit = Edit { speed: self.edit.speed * speed, fade: self.edit.fade / speed, ..self.edit };
        let mut made = snippet::cut(sound, &edit, false);
        snippet::turn(&mut made, self.gain.clamp(0.0, 4.0));
        made
    }

    /// Its numbers, to tell it from others.
    fn key(&self) -> [u64; 6] {
        let Edit { from, to, reverse, speed, fade } = self.edit;
        [from, to, f64::from(u8::from(reverse)), speed, fade, f64::from(self.gain)].map(f64::to_bits)
    }
}

/// What the screen needs to know about a sample.
#[derive(Clone, Debug, Serialize)]
pub struct Sound {
    pub seconds: f64,
    /// Nothing if it was saved without its beats.
    pub bpm: Option<f64>,
    pub picture: Vec<u8>,
}

/// A sample at one speed, in ten-thousandths. The time is when its file was changed.
type Key = (PathBuf, Option<SystemTime>, u32, Option<[u64; 6]>);

/// The file that was read last. Many pieces of one are often wanted together.
#[derive(Default)]
struct Reader(Option<(PathBuf, Option<SystemTime>, Vec<Small>, Vec<f64>)>);

impl Reader {
    fn read(&mut self, path: &Path) -> Result<(&[Small], &[f64])> {
        let changed = changed(path);
        if !self.0.as_ref().is_some_and(|(p, c, ..)| p == path && *c == changed) {
            self.0 = None; // so that two aren't held at once
            let (sound, beats) = snippet::read(path)?;
            self.0 = Some((path.to_path_buf(), changed, sound, beats));
        }
        let (_, _, sound, beats) = self.0.as_ref().unwrap();
        Ok((sound, beats))
    }
}

fn changed(path: &Path) -> Option<SystemTime> {
    std::fs::metadata(path).and_then(|m| m.modified()).ok()
}

#[derive(Default)]
struct State {
    /// Each is only here once, however often it's used.
    sounds: HashMap<Key, Sample>,
    /// The sound thread mustn't be the last to let go of a score, so they're held here until it has.
    lent: Vec<Arc<Score>>,
}

#[derive(Clone)]
pub struct Studio {
    folder: PathBuf,
    desk: Desk,
    send: Sender<Command>,
    state: Arc<Mutex<State>>,
    asked: Arc<AtomicU32>,
    /// Held while a sample is looked at, as many at once would take a lot of memory.
    looking: Arc<Mutex<Reader>>,
}

impl Studio {
    pub fn new(folder: PathBuf, desk: Desk, send: Sender<Command>) -> Self {
        Self { folder, desk, send, state: Arc::default(), asked: Arc::default(), looking: Arc::default() }
    }

    pub fn sound(&self, path: &Path, cut: Option<&Cut>) -> Result<Sound> {
        let mut looking = self.looking.lock().unwrap();
        let (sound, beats) = looking.read(path)?;
        let bpm = (beats.len() > 1).then(|| 60.0 * (beats.len() - 1) as f64 / (beats[beats.len() - 1] - beats[0]).max(0.01));
        let about = |sound: &[Small], bpm| {
            let seconds = sound.len() as f64 / RATE;
            Sound { seconds, bpm, picture: snippet::outline(sound, 0.0, seconds, PICTURE) }
        };
        let Some(cut) = cut else { return Ok(about(sound, bpm)) };
        let made = cut.make(sound, 1.0);
        ensure!(!made.is_empty(), "That part isn’t in the file any more");
        Ok(about(&made, bpm.map(|bpm| bpm * cut.edit.speed)))
    }

    /// Loads what's new, and lets go of what isn't used. Samples whose files have gone are left out.
    fn score(state: &mut State, plan: &Plan) -> Result<Score> {
        let beat = plan.beat.clamp(0.1, 3.0) * RATE;
        let frames = |beats: f64| (beats.max(0.0) * beat).round() as usize;
        ensure!(frames(plan.beats) <= LONGEST * SAMPLE_RATE as usize, "A groove can be up to {} minutes long", LONGEST / 60);
        let mut sounds = HashMap::new();
        let mut held = 0;
        let mut clips = Vec::new();
        let mut reader = Reader::default();
        for part in &plan.parts {
            let speed = part.speed.clamp(0.25, 4.0);
            let key = (part.path.clone(), changed(&part.path), (speed * 10_000.0).round() as u32, part.cut.map(|c| c.key()));
            if !sounds.contains_key(&key) {
                let sound = match state.sounds.get(&key) {
                    Some(sound) => sound.clone(),
                    None => match reader.read(&part.path) {
                        Ok((sound, _)) => {
                            let all = Cut { edit: Edit::whole(sound.len() as f64 / RATE), gain: 1.0 };
                            Arc::new(part.cut.unwrap_or(all).make(sound, speed))
                        }
                        Err(_) => continue,
                    },
                };
                if sound.is_empty() {
                    continue; // the file has been made shorter since
                }
                held += sound.len();
                ensure!(held <= MOST * SAMPLE_RATE as usize, "That’s more than {} minutes of samples, which is too much to hold at once", MOST / 60);
                sounds.insert(key.clone(), sound);
            }
            // Measured from the start, so that one ends on the very frame that the next one begins.
            let at = frames(part.at);
            let len = frames(part.at.max(0.0) + part.long.max(0.0)) - at;
            clips.push(Clip { sound: sounds[&key].clone(), track: part.track, at, len, every: frames(part.every), skip: frames(part.skip) });
        }
        state.sounds = sounds;
        let score = Score::new(clips, frames(plan.beats), beat, plan.levels.map(|l| l.clamp(0.0, 2.0)), plan.looped);
        Ok(match plan.around {
            Some([from, to]) => score.around(frames(from), frames(to)),
            None => score,
        })
    }

    /// Changes what plays. If it's playing already, it carries on from the same beat.
    pub fn set(&self, plan: &Plan) -> Result<()> {
        let turn = self.asked.fetch_add(1, Relaxed) + 1;
        let mut state = self.state.lock().unwrap();
        if self.asked.load(Relaxed) != turn {
            return Ok(()); // there's a newer one waiting
        }
        let score = Arc::new(Self::score(&mut state, plan)?);
        self.lend(&mut state, score);
        Ok(())
    }

    fn lend(&self, state: &mut State, score: Arc<Score>) {
        // Scores the sound thread has finished with can go now.
        state.lent.retain(|s| Arc::strong_count(s) > 1);
        state.lent.push(score.clone());
        let _ = self.send.send(Command::Studio(Turn::Load(score)));
    }

    /// Stops, and lets go of all the samples, unless it's wanted again meanwhile.
    pub fn rest(&self) {
        self.stop();
        let turn = self.asked.fetch_add(1, Relaxed) + 1;
        let studio = self.clone();
        thread::spawn(move || {
            thread::sleep(PAUSE); // for it to go quiet
            for _ in 0..2 {
                let mut state = studio.state.lock().unwrap();
                if studio.asked.load(Relaxed) != turn {
                    return;
                }
                state.sounds.clear();
                *studio.looking.lock().unwrap() = Reader::default();
                // The second time, the sound thread has let go of what it had the first time.
                studio.lend(&mut state, Arc::new(Score::new(Vec::new(), 1, 1.0, [0.0; TRACKS], false)));
                drop(state);
                thread::sleep(PAUSE);
            }
        });
    }

    /// How many samples it's holding on to.
    pub fn held(&self) -> usize {
        let state = self.state.lock().unwrap();
        state.sounds.len() + state.lent.iter().filter(|s| !s.is_empty()).count()
    }

    /// Plays from a time in seconds. The music stops, as they'd only get in each other's way.
    pub fn play(&self, at: f64) {
        self.desk.ask(Ask::Pause);
        let _ = self.send.send(Command::Studio(Turn::Play { at: (at.max(0.0) * RATE).round() as usize }));
    }

    pub fn stop(&self) {
        let _ = self.send.send(Command::Studio(Turn::Stop));
    }

    /// Where it has got to in seconds, or -1 if it isn't playing.
    pub fn place(&self) -> f64 {
        match self.desk.controls.studio() {
            0 => -1.0,
            at => (at - 1) as f64 / RATE,
        }
    }

    /// The finished sound, and when its beats are.
    pub fn finish(&self, plan: &Plan) -> Result<(Vec<Small>, Vec<f64>)> {
        let score = Self::score(&mut self.state.lock().unwrap(), plan)?;
        let mut sound = score.render();
        ensure!(sound.iter().any(|f| *f != [0.0; 2]), "There’s nothing to hear in it yet");
        dsp::limit(&mut sound, 0.98);
        let beats = (0..plan.beats.round() as usize).map(|i| i as f64 * plan.beat).collect();
        Ok((sound.into_iter().map(small).collect(), beats))
    }

    /// Saves the finished sound as a song, and gives back where it went.
    pub fn save_song(&self, plan: &Plan, category: &str, name: &str, old: Option<&Path>) -> Result<PathBuf> {
        let (sound, beats) = self.finish(plan)?;
        files::keep(&self.folder, category, name, "wav", &snippet::to_wav(&sound, &beats), old)
    }

    // ---- The ones that are saved ----

    pub fn made(&self) -> Vec<Made> {
        files::made(&self.folder, is_groove)
    }

    pub fn save(&self, category: &str, name: &str, text: &str, old: Option<&Path>) -> Result<PathBuf> {
        ensure!(old.is_none_or(is_groove), "That isn’t a groove");
        files::keep(&self.folder, category, name, ENDING, text.as_bytes(), old)
    }

    pub fn open(&self, path: &Path) -> Result<String> {
        ensure!(is_groove(path), "That isn’t a groove");
        ensure!(std::fs::metadata(path).context("It couldn’t be opened")?.len() < 5_000_000, "It’s too big to be a groove");
        std::fs::read_to_string(path).context("It couldn’t be opened")
    }

    pub fn delete(&self, path: &Path) -> Result<()> {
        ensure!(is_groove(path), "That isn’t a groove");
        files::delete(&self.folder, path)
    }
}

fn is_groove(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case(ENDING))
}
