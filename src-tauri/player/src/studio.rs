//! The studio: samples laid out on tracks to make something new. The screen works out what goes
//! where, and this loads the samples, fits them to the tempo, and plays or saves the result.
//! What's made is called a groove. They're saved as `My Grooves\Category\Name.groove`, and as
//! songs beside them.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU32, Ordering::Relaxed},
        mpsc::{channel, Sender},
        Arc, Mutex,
    },
    thread,
    time::{Duration, SystemTime},
};

use anyhow::{ensure, Context, Result};
use groovebox_engine::{
    console::{Bus, Effect, Lane, Mix, Sides, Split, Strip, BUSES},
    deck::Command,
    dsp,
    grab::{small, Small},
    pads::Sample,
    score::{self, Clip, Ending, Score, Turn, LONGEST},
    snippet::{self, Edit},
    song,
    wires::{Levels, Room},
    Frame, SAMPLE_RATE,
};
use serde::{Deserialize, Serialize};

use crate::{
    dj::{Ask, Desk},
    files::{self, Made},
    inserts::{self, Inserts, Wanted},
};

const RATE: f64 = SAMPLE_RATE as f64;
/// The most sound that's held at once, in seconds, which is 106 MB.
const MOST: usize = 600;
const PICTURE: usize = 120;
const PAUSE: Duration = Duration::from_millis(200);
const ENDING: &str = "groove";
/// Where copies go that are made by themselves, and the most a loud song is turned up.
const SAFE: &str = "Safe copies";
const MOST_UP: f32 = 8.0;
/// The most that's read of a groove. Plugins can have a lot to remember.
const BIGGEST: u64 = 200_000_000;
/// The loudest a track, a bus or the master can be.
const LOUDEST: f32 = 4.0;

/// What to play. Times are in beats.
#[derive(Clone, Debug, Deserialize)]
pub struct Plan {
    /// How long a beat is, in seconds.
    pub beat: f64,
    pub beats: f64,
    pub mix: Mixing,
    /// Some of the tracks have effects of the user's own.
    #[serde(default)]
    pub wired: bool,
    pub looped: bool,
    /// The only part that goes round, from one beat to another.
    #[serde(default)]
    pub around: Option<[f64; 2]>,
    /// How long to fade where a sample is cut into, in seconds. It's 3 ms if it isn't said.
    #[serde(default)]
    pub ease: Option<f64>,
    #[serde(default)]
    pub clicks: Option<Clicks>,
    pub parts: Vec<Part>,
}

/// The mixer, as `console::Mix` has it. There can be any number of strips, and any that aren't said are as they'd be
/// if they'd never been touched.
#[derive(Clone, Debug, Deserialize)]
pub struct Mixing {
    pub strips: Vec<Channel>,
    pub buses: [Return; BUSES],
    pub direct: f32,
    pub master: f32,
    #[serde(default)]
    pub mono: bool,
    pub dim: f32,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Channel {
    /// The track's number, which it keeps when it's moved.
    #[serde(default)]
    pub id: u32,
    pub gains: Sides,
    #[serde(default)]
    pub sends: [Sides; BUSES],
    #[serde(default)]
    pub into: Option<usize>,
    #[serde(default)]
    pub splits: Vec<Beside>,
}

/// Chains that are side by side in a track's rack, as `console::Split` has them.
#[derive(Clone, Debug, Deserialize)]
pub struct Beside {
    /// What the effects after it are known by.
    pub id: u32,
    pub lanes: Vec<Chain>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Chain {
    pub id: u32,
    pub gains: Sides,
    /// The racks inside it.
    #[serde(default)]
    pub splits: Vec<Beside>,
}

fn splits(all: &[Beside], one: impl Fn(f32) -> f32 + Copy) -> Vec<Split> {
    all.iter().map(|b| Split { id: b.id, lanes: b.lanes.iter().map(|l| Lane { id: l.id, gains: l.gains.map(one), splits: splits(&l.splits, one) }).collect() }).collect()
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Return {
    pub gains: Sides,
    pub effect: Sent,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Sent {
    None,
    Reverb { seconds: f32, before: f32, tone: f32 },
    Delay { seconds: f32, again: f32, tone: f32, cross: bool },
}

impl Default for Mixing {
    fn default() -> Self {
        Self { strips: Vec::new(), buses: [Return { gains: [0.0; 2], effect: Sent::None }; BUSES], direct: 1.0, master: 1.0, mono: false, dim: 1.0 }
    }
}

impl Mixing {
    fn mix(&self) -> Mix {
        let one = |level: f32| if level.is_finite() { level.clamp(0.0, LOUDEST) } else { 0.0 };
        let mut mix = Mix { direct: one(self.direct), master: one(self.master), mono: self.mono, dim: one(self.dim), ..Mix::default() };
        mix.strips = self.strips.iter().map(|c| Strip { id: c.id, gains: c.gains.map(one), sends: c.sends.map(|s| s.map(one)), into: c.into, splits: splits(&c.splits, one) }).collect();
        mix.buses = self.buses.map(|b| Bus {
            gains: b.gains.map(one),
            effect: match b.effect {
                Sent::None => Effect::None,
                Sent::Reverb { seconds, before, tone } => Effect::Reverb { seconds: one(seconds / 5.0) * 5.0, before: one(before).min(0.25), tone: one(tone) },
                Sent::Delay { seconds, again, tone, cross } => Effect::Delay { seconds: one(seconds), again: one(again), tone: one(tone), cross },
            },
        });
        mix
    }
}

/// How loud everything is, for the meters.
#[derive(Clone, Debug, Serialize)]
pub struct Meters {
    pub tracks: Vec<Sides>,
    /// The two buses and the master.
    pub ends: Vec<Sides>,
    pub clipped: bool,
    /// The beat it has got to, and the seconds, which is what a wave that moves knobs goes by. See `Controls::runs`.
    pub runs: [f64; 2],
}

/// The metronome, as `score::Clicks` has it.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Clicks {
    pub level: f32,
    pub always: bool,
    pub bar: usize,
    pub count: usize,
}

/// How a finished song is saved.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
pub struct Finish {
    /// In 24 bits, and not 16.
    pub deep: bool,
    /// As loud as the songs in the library are played.
    pub level: bool,
    /// The reverb and the delay may ring on past the end.
    pub ring: bool,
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
    /// How loud the tracks that were sent last are.
    levels: Arc<Mutex<Option<Arc<Levels>>>>,
    /// Where the sound thread sends what it has finished with.
    done: Sender<Box<Room>>,
    /// The user's own plugins on the tracks.
    pub inserts: Arc<Inserts>,
}

impl Studio {
    /// Where the user's grooves are saved.
    pub fn folder(&self) -> Result<&Path> {
        std::fs::create_dir_all(&self.folder).context("The folder couldn't be made")?;
        Ok(&self.folder)
    }

    pub fn new(folder: PathBuf, desk: Desk, send: Sender<Command>, tell: impl Fn(inserts::News) + Send + Sync + 'static) -> Self {
        let (done, finished) = channel();
        // Letting go of them takes time, which nothing else should have to wait for.
        thread::spawn(move || finished.into_iter().for_each(drop::<Box<Room>>));
        let inserts = Arc::new(Inserts::new(desk.controls.clone(), send.clone(), tell));
        Self { folder, desk, send, state: Arc::default(), asked: Arc::default(), looking: Arc::default(), levels: Arc::default(), done, inserts }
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
        let score = Score::new(clips, frames(plan.beats), beat, plan.mix.mix(), plan.looped);
        let score = match plan.ease {
            Some(seconds) => score.eased(seconds),
            None => score,
        };
        let score = match plan.clicks {
            Some(Clicks { level, always, bar, count }) => score.clicks(score::Clicks { level: level.clamp(0.0, 1.5), always, bar, count }),
            None => score,
        };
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
        self.lend(&mut state, score, plan.wired || plan.mix.strips.iter().any(|s| !s.splits.is_empty()));
        if plan.wired {
            self.inserts.again();
        }
        Ok(())
    }

    fn lend(&self, state: &mut State, score: Arc<Score>, wired: bool) {
        // Scores the sound thread has finished with can go now.
        state.lent.retain(|s| Arc::strong_count(s) > 1);
        state.lent.push(score.clone());
        let room = Box::new(score.room(wired).back_to(self.done.clone()));
        let shown = room.shown();
        if let Some(last) = self.levels.lock().unwrap().replace(shown.clone()) {
            shown.begin_as(&last);
        }
        let _ = self.send.send(Command::Studio(Turn::Load(score, room)));
    }

    /// Stops, and lets go of all the samples, unless it's wanted again meanwhile.
    pub fn rest(&self) {
        self.stop();
        let turn = self.asked.fetch_add(1, Relaxed) + 1;
        let studio = self.clone();
        thread::spawn(move || {
            studio.inserts.close();
            thread::sleep(PAUSE); // for it to go quiet
            for _ in 0..2 {
                let mut state = studio.state.lock().unwrap();
                if studio.asked.load(Relaxed) != turn {
                    return;
                }
                state.sounds.clear();
                *studio.looking.lock().unwrap() = Reader::default();
                // The second time, the sound thread has let go of what it had the first time.
                studio.lend(&mut state, Arc::new(Score::new(Vec::new(), 1, 1.0, Mix::default(), false)), false);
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

    pub fn meters(&self) -> Meters {
        Meters { tracks: self.levels.lock().unwrap().as_ref().map_or_else(Vec::new, |l| l.all()), ends: self.desk.controls.meters().to_vec(), clipped: self.desk.controls.clipped.load(Relaxed), runs: self.desk.controls.runs() }
    }

    /// Puts out the light that says the master was too loud.
    pub fn unclip(&self) {
        self.desk.controls.clipped.store(false, Relaxed);
    }

    /// The finished sound, and when its beats are. One that goes round still does so without a gap.
    pub fn finish(&self, plan: &Plan, effects: &[Wanted], ring: bool) -> Result<(Vec<Small>, Vec<f64>)> {
        let (sound, beats) = self.mixed(plan, effects, false, if plan.looped { Ending::Round } else { past(ring) })?;
        Ok((sound.into_iter().map(small).collect(), beats))
    }

    fn mixed(&self, plan: &Plan, effects: &[Wanted], level: bool, ending: Ending) -> Result<(Vec<Frame>, Vec<f64>)> {
        let score = Self::score(&mut self.state.lock().unwrap(), plan)?;
        let mut sound = self.inserts.finish(effects, |effects| score.render_with(ending, effects))?;
        ensure!(sound.iter().any(|f| *f != [0.0; 2]), "There’s nothing to hear in it yet");
        if let Some(gain) = level.then(|| song::to_usual(&sound)).transpose()?.flatten() {
            sound.iter_mut().flatten().for_each(|s| *s *= gain.min(MOST_UP));
        }
        dsp::limit(&mut sound, 0.98);
        let beats = (0..plan.beats.round() as usize).map(|i| i as f64 * plan.beat).collect();
        Ok((sound, beats))
    }

    /// Saves the finished sound as a song, and gives back where it went.
    pub fn save_song(&self, plan: &Plan, effects: &[Wanted], how: Finish, category: &str, name: &str, old: Option<&Path>) -> Result<PathBuf> {
        let (sound, beats) = self.mixed(plan, effects, how.level, past(how.ring))?;
        let file = if how.deep { snippet::to_deep_wav(&sound, &beats) } else { snippet::to_wav(&sound.into_iter().map(small).collect::<Vec<_>>(), &beats) };
        files::keep(&self.folder, category, name, "wav", &file, old)
    }

    // ---- The ones that are saved ----

    pub fn made(&self) -> Vec<Made> {
        files::made(&self.folder, is_groove)
    }

    pub fn save(&self, category: &str, name: &str, text: &str, old: Option<&Path>) -> Result<PathBuf> {
        ensure!(old.is_none_or(is_groove), "That isn’t a groove");
        files::keep(&self.folder, category, name, ENDING, text.as_bytes(), old)
    }

    /// Keeps a copy beside the others, named for when it was made, as `2026-12-30 14-58-00`. Only so many are
    /// kept of each groove, and the oldest go first. Nothing that was saved by hand is ever taken away.
    pub fn keep_safe(&self, name: &str, when: &str, text: &str, most: usize) -> Result<PathBuf> {
        ensure!(is_time(when), "That isn’t a time");
        let short: String = name.chars().take(38).collect(); // so there's room for the time
        let path = files::keep(&self.folder, SAFE, &format!("{short} {when}"), ENDING, text.as_bytes(), None)?;
        let stem = |path: &Path| path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        let start = stem(&path).strip_suffix(when).unwrap_or_default().to_owned();
        let place = path.parent().context("It has no folder")?;
        let mut copies: Vec<(String, PathBuf)> = std::fs::read_dir(place)?
            .flatten()
            .map(|e| e.path())
            .filter(|p| is_groove(p))
            .filter_map(|p| Some((stem(&p).strip_prefix(&start).filter(|t| is_time(t))?.to_owned(), p)))
            .collect();
        copies.sort();
        for (_, old) in copies.iter().take(copies.len().saturating_sub(most.max(1))) {
            std::fs::remove_file(old).context("An old copy couldn’t be taken away")?;
        }
        Ok(path)
    }

    pub fn open(&self, path: &Path) -> Result<String> {
        ensure!(is_groove(path), "That isn’t a groove");
        ensure!(std::fs::metadata(path).context("It couldn’t be opened")?.len() < BIGGEST, "It’s too big to be a groove");
        std::fs::read_to_string(path).context("It couldn’t be opened")
    }

    pub fn delete(&self, path: &Path) -> Result<()> {
        ensure!(is_groove(path), "That isn’t a groove");
        files::delete(&self.folder, path)
    }
}

fn past(ring: bool) -> Ending {
    if ring { Ending::Ring } else { Ending::Cut }
}

/// Whether it's written as `2026-12-30 14-58-00`.
fn is_time(text: &str) -> bool {
    text.len() == 19 && text.bytes().zip(b"0000-00-00 00-00-00").all(|(t, like)| if *like == b'0' { t.is_ascii_digit() } else { t == *like })
}

fn is_groove(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case(ENDING))
}
