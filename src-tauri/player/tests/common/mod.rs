//! Made-up songs, and a stand-in for the speakers that plays faster than real time.

#![allow(dead_code)] // each test file uses only some of this

use std::{
    f64::consts::TAU,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread::sleep,
    time::{Duration, Instant},
};

use groovebox_engine::{
    deck::{deck, Deck},
    Frame, SAMPLE_RATE,
};
use groovebox_player::{
    dj::{self, Ask, Desk, Now},
    finder::{Finder, BY_ITSELF},
    inserts,
    library::Library,
    sampler::Sampler,
    studio::Studio,
    News, Tell,
};

const RATE: f64 = SAMPLE_RATE as f64;

/// A folder that's deleted afterwards.
pub struct Scratch(pub PathBuf);

impl Scratch {
    pub fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("groovebox-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Writes a song with a steady drum beat and a held chord, so it's never silent.
pub fn write_song(path: &Path, bpm: f64, beats: usize, note: f64) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let gap = 60.0 / bpm;
    let mut noise = 0x1234_5678u32;
    let spec = hound::WavSpec { channels: 1, sample_rate: SAMPLE_RATE, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
    let mut file = hound::WavWriter::create(path, spec).unwrap();
    for i in 0..(beats as f64 * gap * RATE) as usize {
        noise ^= noise << 13;
        noise ^= noise >> 17;
        noise ^= noise << 5;
        let (t, n) = (i as f64 / RATE, noise as f64 / u32::MAX as f64 * 2.0 - 1.0);
        let (beat, x) = ((t / gap) as usize, t % gap);
        let accent = if beat % 4 == 0 { 1.15 } else { 1.0 };
        let kick = accent * (0.6 * (TAU * (50.0 * x - 6.0 * (-x * 30.0).exp())).sin() * (-x * 14.0).exp() + 0.25 * n * (-x * 400.0).exp());
        let snare = if beat % 2 == 1 { 0.25 * n * (-x * 25.0).exp() } else { 0.0 };
        let hat = if x > gap / 2.0 { 0.08 * n * (-(x - gap / 2.0) * 90.0).exp() } else { 0.0 };
        let root = note * [1.0, 0.75, 0.891, 0.667][beat / 4 % 4];
        let chord: f64 = [1.0, 4.0, 5.0, 6.0].iter().map(|h| 0.04 * (TAU * root * h * t).sin()).sum();
        file.write_sample(((kick + snare + hat + chord) * 0.7 * 32767.0) as i16).unwrap();
    }
    file.finalize().unwrap();
}

/// The whole player, apart from the window and the speakers.
pub struct Rig {
    pub library: Arc<Library>,
    pub desk: Desk,
    pub finder: Finder,
    pub sampler: Sampler,
    pub studio: Studio,
    pub notices: Arc<Mutex<Vec<String>>>,
    /// What the studio's plugins said.
    pub said: Arc<Mutex<Vec<inserts::News>>>,
    deck: Deck,
    /// Plays at about real speed, for things that need planning while the music goes on.
    pub slowly: bool,
    pub heard: Vec<Frame>,
}

impl Rig {
    /// With beats found by themselves, unless that's been changed.
    pub fn new(database: &Path) -> Rig {
        let library = Library::open(database).unwrap();
        if library.setting::<Option<bool>>(BY_ITSELF).is_none() {
            library.save_setting(BY_ITSELF, &true).unwrap();
        }
        Rig::as_installed(database)
    }

    /// Just as it is for someone who has never used it.
    pub fn as_installed(database: &Path) -> Rig {
        let library = Arc::new(Library::open(database).unwrap());
        let (deck, controls, commands, returned) = deck();
        controls.set_volume(1.0);
        let notices = Arc::new(Mutex::new(Vec::new()));
        let kept = notices.clone();
        let tell: Tell = Arc::new(move |news| {
            if let News::Notice(text) = news {
                kept.lock().unwrap().push(text);
            }
        });
        let desk = dj::start(library.clone(), controls, commands.clone(), returned, tell.clone());
        let models = Path::new(env!("CARGO_MANIFEST_DIR")).join("../models");
        let samples = database.with_file_name("My Samples");
        let sampler = Sampler::start(samples, models.clone(), library.clone(), desk.clone(), commands.clone());
        let said: Arc<Mutex<Vec<inserts::News>>> = Arc::default();
        let studio = Studio::new(database.with_file_name("My Grooves"), desk.clone(), commands, {
            let said = said.clone();
            move |news| said.lock().unwrap().push(news)
        });
        let finder = Finder::start(library.clone(), desk.clone(), models, tell);
        Rig { library, desk, finder, sampler, studio, notices, said, deck, slowly: false, heard: Vec::new() }
    }

    pub fn now(&self) -> Now {
        self.desk.now.lock().unwrap().clone()
    }

    pub fn find_all_beats(&self) {
        self.finder.wake();
        let clock = Instant::now();
        while self.library.progress().unwrap().done < self.library.progress().unwrap().total {
            assert!(clock.elapsed() < Duration::from_secs(120), "finding beats took too long");
            sleep(Duration::from_millis(20));
        }
        sleep(Duration::from_millis(100));
    }

    /// Plays until `done` says so. Slows to about real time while a mix is being planned.
    pub fn play_until(&mut self, what: &str, mut done: impl FnMut(&Now) -> bool) -> Now {
        let clock = Instant::now();
        loop {
            let now = self.now();
            if done(&now) {
                return now;
            }
            assert!(clock.elapsed() < Duration::from_secs(90), "waited too long for {what}: {:?}", self.notices);
            let ready = !self.slowly && now.playing && !now.busy && (now.next.is_none() || now.mix.is_some()) && now.number == self.desk.position().0;
            let mut sound = vec![[0.0; 2]; if ready { 2048 } else { 256 }];
            self.deck.render(&mut sound);
            if now.playing {
                self.heard.extend(sound);
            }
            sleep(Duration::from_millis(if ready { 1 } else { 5 }));
        }
    }

    /// Plays so many seconds, whether or not there's music, and gives back how it sounded.
    pub fn listen(&mut self, seconds: f64) -> Vec<Frame> {
        let mut all = Vec::new();
        while all.len() < (seconds * RATE) as usize {
            let mut sound = vec![[0.0; 2]; 512];
            self.deck.render(&mut sound);
            all.extend(sound);
            sleep(Duration::from_millis(1));
        }
        all
    }

    /// The same, in as long as it takes to hear, which the user's plugins need.
    pub fn hear(&mut self, seconds: f64) -> Vec<Frame> {
        let (clock, mut all) = (Instant::now(), Vec::new());
        while all.len() < (seconds * RATE) as usize {
            let mut sound = vec![[0.0; 2]; 480];
            self.deck.render(&mut sound);
            all.extend(sound);
            sleep(Duration::from_secs_f64(all.len() as f64 / RATE).saturating_sub(clock.elapsed()));
        }
        all
    }

    pub fn wait_playing(&mut self, id: i64) -> Now {
        self.play_until(&format!("song {id}"), |now| now.playing && !now.busy && now.current.as_ref().is_some_and(|c| c.id == id) && now.number > 0)
    }

    /// The longest near-silence heard between the first sound and the last, in seconds.
    pub fn longest_gap(&self) -> f64 {
        let size = SAMPLE_RATE as usize / 100;
        let loud = |c: &[Frame]| c.iter().any(|f| f[0].abs() > 0.004);
        let first = self.heard.chunks(size).position(loud).unwrap_or(0);
        let mut quiet: Vec<bool> = self.heard.chunks(size).skip(first).map(|c| !loud(c)).collect();
        while quiet.pop_if(|q| *q).is_some() {}
        quiet.split(|q| !q).map(<[bool]>::len).max().unwrap_or(0) as f64 / 100.0
    }

    pub fn order(&self) -> Vec<i64> {
        let ids: Vec<i64> = self.library.songs().unwrap().iter().map(|s| s.id).collect();
        self.desk.ask(Ask::Order(ids.clone()));
        ids
    }
}
