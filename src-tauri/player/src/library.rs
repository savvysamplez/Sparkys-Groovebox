//! Remembers every song, its beats, the user's lists and the settings, in one small
//! database file. The songs themselves are never changed.

use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
    time::UNIX_EPOCH,
};

use anyhow::{Context, Result};
use groovebox_engine::{analyse::Beats, decode, song::Findings};
use rusqlite::{params, types::Value, Connection, OptionalExtension, Row};
use serde::{de::DeserializeOwned, Deserialize, Serialize};

use crate::copies::{self, Copy, Entry};

const PLAYABLE: [&str; 21] = [
    "mp3", "mp2", "m4a", "m4r", "aac", "flac", "wav", "wave", "aif", "aiff", "aifc", "caf", "ogg", "oga", "opus", "weba", "mka", "wma", "wv", "ape", "alac",
];
/// Music this player can't read. It's counted so the user is told, not left wondering.
const NOT_PLAYABLE: [&str; 4] = ["m4p", "mpc", "dsf", "dff"];

pub fn is_playable(path: &Path) -> bool {
    path.extension().is_some_and(|e| PLAYABLE.iter().any(|p| e.eq_ignore_ascii_case(p)))
}

/// How many hot cues each song has.
pub const CUES: usize = 8;

/// Files shorter than this many seconds are left out when a folder is added, unless the user
/// chooses another length. Nothing shorter than this can be mixed.
const SHORT: f64 = 10.0;

/// Give up on a song that has crashed the beat finder this many times.
const TRIES: i64 = 4;

pub struct Library(Mutex<Connection>);

/// One row of the song table.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SongRow {
    pub id: i64,
    pub title: String,
    pub artist: String,
    pub seconds: Option<f64>,
    pub bpm: Option<f64>,
    /// The beat finder has finished with it.
    pub checked: bool,
    pub missing: bool,
    /// Why it can't play.
    pub problem: Option<String>,
    /// The user's corrections to the beat.
    pub nudge: f64,
    pub bar_shift: usize,
    /// Where the user has marked it to come in and go out when it's mixed.
    pub mix_in: Option<f64>,
    pub mix_out: Option<f64>,
    /// Its key, as `ears` counts them, once that has been looked for and found.
    pub key: Option<u8>,
    /// Where its file is.
    pub path: String,
    /// When it was added, in milliseconds since 1970. Songs from before that was kept have none.
    pub added: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct List {
    pub id: i64,
    pub name: String,
    pub songs: Vec<i64>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Added {
    pub new: usize,
    pub already: usize,
    pub unsupported: usize,
    /// Known to be too short, so they stayed out.
    pub short: usize,
    /// Every song that was found there, new or not.
    pub songs: Vec<i64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Progress {
    pub done: i64,
    pub total: i64,
}

/// What can be listened for in a song besides its beats, when it's wanted.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Wanted {
    pub key: bool,
    pub voices: bool,
}

/// A song to keep, and copies of it to take out.
#[derive(Clone, Debug, Deserialize)]
pub struct Swap {
    pub keep: i64,
    pub remove: Vec<i64>,
}

/// What it takes to load a song.
#[derive(Clone, Debug)]
pub struct Known {
    pub path: PathBuf,
    /// `None` until the beat finder has been over the song.
    pub findings: Option<Findings>,
    pub nudge: f64,
    pub bar_shift: usize,
}

impl Known {
    /// The beats with the user's corrections.
    pub fn beats(&self) -> Option<Beats> {
        let beats = self.findings.as_ref()?.beats.as_ref()?;
        Some(beats.adjusted(self.nudge, self.bar_shift))
    }
}

const TABLES: &str = "
    CREATE TABLE IF NOT EXISTS songs (
        id INTEGER PRIMARY KEY,
        path TEXT NOT NULL UNIQUE COLLATE NOCASE,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        seconds REAL,
        size INTEGER NOT NULL,
        modified INTEGER NOT NULL,
        tagged INTEGER NOT NULL DEFAULT 0,
        checked INTEGER NOT NULL DEFAULT 0,
        tries INTEGER NOT NULL DEFAULT 0,
        problem TEXT,
        missing INTEGER NOT NULL DEFAULT 0,
        removed INTEGER NOT NULL DEFAULT 0,
        gain REAL, starts REAL, ends REAL, bpm REAL, beats BLOB, outline BLOB,
        nudge REAL NOT NULL DEFAULT 0,
        bar_shift INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS unchecked ON songs (tries, id) WHERE checked = 0;
    CREATE TABLE IF NOT EXISTS folders (path TEXT PRIMARY KEY COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS lists (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS list_songs (
        id INTEGER PRIMARY KEY,
        list INTEGER NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
        song INTEGER NOT NULL REFERENCES songs (id) ON DELETE CASCADE,
        UNIQUE (list, song)
    );
    CREATE TABLE IF NOT EXISTS cues (
        song INTEGER NOT NULL REFERENCES songs (id) ON DELETE CASCADE,
        slot INTEGER NOT NULL,
        at REAL NOT NULL,
        PRIMARY KEY (song, slot)
    );
    CREATE TABLE IF NOT EXISTS mix_points (
        song INTEGER PRIMARY KEY REFERENCES songs (id) ON DELETE CASCADE,
        comes_in REAL,
        goes_out REAL
    );
    CREATE TABLE IF NOT EXISTS heard (
        song INTEGER PRIMARY KEY REFERENCES songs (id) ON DELETE CASCADE,
        music_key INTEGER,
        voices BLOB
    );
    CREATE TABLE IF NOT EXISTS newcomers (song INTEGER PRIMARY KEY REFERENCES songs (id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS arrived (song INTEGER PRIMARY KEY REFERENCES songs (id) ON DELETE CASCADE, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
";

/// In `heard`, a song whose key has been looked for, but it doesn't have one.
const NO_KEY: i64 = -1;

const ROW: &str = "SELECT id, title, artist, seconds, bpm, checked, missing, problem, nudge, bar_shift, comes_in, goes_out, music_key, path, arrived.at
    FROM songs LEFT JOIN mix_points ON mix_points.song = songs.id LEFT JOIN heard ON heard.song = songs.id
    LEFT JOIN arrived ON arrived.song = songs.id WHERE removed = 0";

fn row(r: &Row) -> rusqlite::Result<SongRow> {
    Ok(SongRow {
        id: r.get(0)?,
        title: r.get(1)?,
        artist: r.get(2)?,
        seconds: r.get(3)?,
        bpm: r.get(4)?,
        checked: r.get(5)?,
        missing: r.get(6)?,
        problem: r.get(7)?,
        nudge: r.get(8)?,
        bar_shift: r.get::<_, i64>(9)? as usize,
        mix_in: r.get(10)?,
        mix_out: r.get(11)?,
        key: r.get::<_, Option<i64>>(12)?.and_then(|key| u8::try_from(key).ok()),
        path: r.get(13)?,
        added: r.get(14)?,
    })
}

struct Found {
    path: String,
    size: i64,
    modified: i64,
    /// It came with a folder, and wasn't picked out by itself.
    in_folder: bool,
}

impl Library {
    pub fn open(file: &Path) -> Result<Library> {
        let db = Connection::open(file).context("The song library couldn't be opened")?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "synchronous", "NORMAL")?;
        db.pragma_update(None, "foreign_keys", true)?;
        db.execute_batch(TABLES)?;
        Ok(Library(Mutex::new(db)))
    }

    fn db(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    // ---- Songs ----

    pub fn songs(&self) -> Result<Vec<SongRow>> {
        let db = self.db();
        let mut query = db.prepare_cached(&format!("{ROW} ORDER BY id"))?;
        let rows = query.query_map([], row)?.collect::<rusqlite::Result<_>>()?;
        Ok(rows)
    }

    pub fn some_songs(&self, ids: &[i64]) -> Result<Vec<SongRow>> {
        let db = self.db();
        let mut query = db.prepare_cached(&format!("{ROW} AND id = ?1"))?;
        let mut rows = Vec::new();
        for id in ids {
            rows.extend(query.query_row([id], row).optional()?);
        }
        Ok(rows)
    }

    pub fn song(&self, id: i64) -> Result<Option<SongRow>> {
        Ok(self.some_songs(&[id])?.pop())
    }

    /// Adds files and folders, including the folders inside them. Nothing is read from
    /// the files yet, so the songs can show straight away.
    pub fn add(&self, paths: &[PathBuf]) -> Result<Added> {
        let mut added = Added::default();
        let mut found = Vec::new();
        let deep = self.choice("deep", true);
        for path in paths {
            let before = found.len();
            look_in(path, deep, &mut found, &mut added.unsupported);
            let folder = path.is_dir();
            found[before..].iter_mut().for_each(|file| file.in_folder = folder);
        }
        let shortest = self.shortest();
        let mut db = self.db();
        let work = db.transaction()?;
        for folder in paths.iter().filter(|p| p.is_dir()) {
            work.execute("INSERT OR IGNORE INTO folders VALUES (?1)", [folder.to_string_lossy()])?;
        }
        for file in &found {
            if store(&work, file)? {
                added.new += 1;
            } else if file.in_folder && is_out_and_short(&work, &file.path, shortest)? {
                added.short += 1;
                continue;
            } else {
                // Adding a song again brings it back if it was taken out before.
                let back = work.execute("UPDATE songs SET removed = 0 WHERE path = ?1 AND removed = 1", [&file.path])?;
                added.new += back;
                added.already += 1 - back;
                if back > 0 {
                    arrives(&work, &file.path)?;
                }
                if back > 0 && file.in_folder {
                    newcomer(&work, &file.path)?;
                }
            }
            if !file.in_folder {
                // It was picked out by itself, so it's wanted however short it is.
                work.prepare_cached("DELETE FROM newcomers WHERE song = (SELECT id FROM songs WHERE path = ?1)")?.execute([&file.path])?;
            }
            added.songs.push(work.prepare_cached("SELECT id FROM songs WHERE path = ?1")?.query_row([&file.path], |r| r.get(0))?);
        }
        work.commit()?;
        Ok(added)
    }

    /// How many seconds long a file in a folder has to be, or 0 to keep them all.
    pub fn shortest(&self) -> f64 {
        self.setting::<serde_json::Value>("view").get("shortest").and_then(|s| s.as_f64()).unwrap_or(SHORT)
    }

    /// What the user has chosen for one of the settings in settings.ts, or what it is until then.
    pub fn choice<T: DeserializeOwned>(&self, name: &str, plain: T) -> T {
        let mut view: serde_json::Value = self.setting("view");
        let chosen = view.get_mut("set").and_then(|set| set.get_mut(name)).map(serde_json::Value::take);
        chosen.and_then(|value| serde_json::from_value(value).ok()).unwrap_or(plain)
    }

    /// Whether songs are called what their files are, and not what's written in them.
    fn named_by_file(&self) -> bool {
        self.choice("namesFrom", String::new()) == "file"
    }

    /// Names every song again, after the user has changed where names come from. Those that are written
    /// in the files are read again in the background, a few at a time.
    pub fn name_again(&self) -> Result<()> {
        let by_file = self.named_by_file();
        let mut db = self.db();
        let work = db.transaction()?;
        if by_file {
            let all: Vec<(i64, String)> = {
                let mut query = work.prepare("SELECT id, path FROM songs")?;
                let rows = query.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
                rows
            };
            let mut name = work.prepare("UPDATE songs SET title = ?2, artist = ?3 WHERE id = ?1")?;
            for (id, path) in all {
                let (title, artist) = names_from(Path::new(&path));
                name.execute(params![id, title, artist])?;
            }
        } else {
            work.execute("UPDATE songs SET tagged = 0 WHERE missing = 0", [])?;
        }
        Ok(work.commit()?)
    }

    /// Looks for songs that were added, changed or deleted while the app was closed.
    /// Returns whether anything is different.
    pub fn rescan(&self) -> Result<bool> {
        let folders: Vec<String> = {
            let db = self.db();
            let mut query = db.prepare("SELECT path FROM folders")?;
            let rows = query.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
            rows
        };
        let mut found = Vec::new();
        let deep = self.choice("deep", true);
        for folder in &folders {
            look_in(Path::new(folder), deep, &mut found, &mut 0);
        }
        let here: HashSet<String> = found.iter().map(|f| f.path.to_lowercase()).collect();
        let known: Vec<(i64, String, bool)> = {
            let db = self.db();
            let mut query = db.prepare("SELECT id, path, missing FROM songs WHERE removed = 0")?;
            let rows = query
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
                .collect::<rusqlite::Result<_>>()?;
            rows
        };
        let mut moved = Vec::new();
        for (id, path, missing) in known {
            let there = here.contains(&path.to_lowercase()) || {
                let file = at(Path::new(&path));
                let there = file.is_some();
                found.extend(file);
                there
            };
            if there == missing {
                moved.push((id, !there));
            }
        }
        let mut db = self.db();
        let before = db.total_changes();
        let work = db.transaction()?;
        for file in &found {
            store(&work, file)?;
        }
        for (id, missing) in moved {
            work.execute("UPDATE songs SET missing = ?2 WHERE id = ?1", params![id, missing])?;
        }
        work.commit()?;
        Ok(db.total_changes() != before)
    }

    /// Takes songs out of the library. The files stay where they are.
    pub fn remove(&self, ids: &[i64]) -> Result<()> {
        let mut db = self.db();
        let work = db.transaction()?;
        for id in ids {
            work.execute("UPDATE songs SET removed = 1 WHERE id = ?1", [id])?;
            work.execute("DELETE FROM list_songs WHERE song = ?1", [id])?;
        }
        Ok(work.commit()?)
    }

    // ---- Copies ----

    /// Groups of songs that are here more than once, with the best one at the front of each.
    /// With some songs in `of`, only the groups that have one of those.
    pub fn copies(&self, of: &[i64]) -> Result<Vec<Vec<Copy>>> {
        let songs: Vec<Entry> = {
            let db = self.db();
            let mut query = db.prepare_cached(
                "SELECT id, path, title, artist, seconds, size, missing OR problem IS NOT NULL, nudge != 0 OR bar_shift != 0, checked
                 FROM songs WHERE removed = 0",
            )?;
            let rows = query
                .query_map([], |r| {
                    Ok(Entry {
                        id: r.get(0)?,
                        path: r.get(1)?,
                        title: r.get(2)?,
                        artist: r.get(3)?,
                        seconds: r.get(4)?,
                        size: r.get(5)?,
                        broken: r.get(6)?,
                        fixed: r.get(7)?,
                        checked: r.get(8)?,
                    })
                })?
                .collect::<rusqlite::Result<_>>()?;
            rows
        };
        let mut found = copies::find(&songs); // which reads files, so the library isn't held up
        if !of.is_empty() {
            let of: HashSet<i64> = of.iter().copied().collect();
            found.retain(|group| group.iter().any(|c| of.contains(&c.id)));
        }
        Ok(found)
    }

    /// Takes out copies of songs, and gives the one that's kept their places in the user's lists.
    /// The files stay where they are. Returns the ones that went.
    pub fn remove_copies(&self, swaps: &[Swap]) -> Result<Vec<i64>> {
        let mut db = self.db();
        let work = db.transaction()?;
        let mut gone = Vec::new();
        for Swap { keep, remove } in swaps {
            let kept: Option<i64> = work.query_row("SELECT id FROM songs WHERE id = ?1 AND removed = 0", [keep], |r| r.get(0)).optional()?;
            if kept.is_none() || gone.contains(keep) {
                continue; // one always has to stay
            }
            for id in remove.iter().filter(|id| *id != keep) {
                // It's ignored where the kept one is already in the list.
                work.execute("UPDATE OR IGNORE list_songs SET song = ?1 WHERE song = ?2", [keep, id])?;
                work.execute("DELETE FROM list_songs WHERE song = ?1", [id])?;
                // Its hot cues too, unless the kept one has its own.
                work.execute("UPDATE cues SET song = ?1 WHERE song = ?2 AND NOT EXISTS (SELECT 1 FROM cues WHERE song = ?1)", [keep, id])?;
                work.execute("UPDATE OR IGNORE mix_points SET song = ?1 WHERE song = ?2", [keep, id])?;
                work.execute("UPDATE songs SET removed = 1 WHERE id = ?1", [id])?;
                gone.push(*id);
            }
        }
        work.commit()?;
        Ok(gone)
    }

    // ---- Titles, artists and lengths ----

    pub fn untagged(&self, most: usize) -> Result<Vec<(i64, PathBuf)>> {
        let db = self.db();
        let mut query = db.prepare_cached(
            "SELECT id, path FROM songs WHERE tagged = 0 AND removed = 0 AND missing = 0 ORDER BY id LIMIT ?1",
        )?;
        let rows = query
            .query_map([most as i64], |r| Ok((r.get(0)?, PathBuf::from(r.get::<_, String>(1)?))))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(rows)
    }

    /// Files that came with a folder and turn out to be too short are left out, and given back.
    pub fn save_tags(&self, read: &[(i64, decode::About)]) -> Result<Vec<i64>> {
        let (shortest, by_file) = (self.shortest(), self.named_by_file());
        let mut short = Vec::new();
        let mut db = self.db();
        let work = db.transaction()?;
        for (id, about) in read {
            let (title, artist) = if by_file { (None, None) } else { (about.title.as_ref(), about.artist.as_ref()) };
            work.execute(
                "UPDATE songs SET tagged = 1, title = COALESCE(?2, title), artist = COALESCE(?3, artist),
                 seconds = CASE WHEN checked THEN seconds ELSE COALESCE(?4, seconds) END WHERE id = ?1",
                params![id, title, artist, about.seconds],
            )?;
            let new = work.execute("DELETE FROM newcomers WHERE song = ?1", [id])? > 0;
            if new && about.seconds.is_some_and(|s| s < shortest) {
                work.execute("UPDATE songs SET removed = 1 WHERE id = ?1", [id])?;
                work.execute("DELETE FROM list_songs WHERE song = ?1", [id])?;
                short.push(*id);
            }
        }
        work.commit()?;
        Ok(short)
    }

    // ---- Beats ----

    /// The next song to find beats in. Songs in `first` go before the rest, if the rest are wanted at all.
    pub fn next_unchecked(&self, first: &[i64], rest: bool) -> Result<Option<(i64, PathBuf)>> {
        let db = self.db();
        let get = |r: &Row| Ok((r.get(0)?, PathBuf::from(r.get::<_, String>(1)?)));
        const TODO: &str = "SELECT id, path FROM songs WHERE checked = 0 AND removed = 0 AND missing = 0";
        let mut query = db.prepare_cached(&format!("{TODO} AND id = ?1"))?;
        for id in first {
            if let Some(song) = query.query_row([id], get).optional()? {
                return Ok(Some(song));
            }
        }
        if !rest {
            return Ok(None);
        }
        let mut query = db.prepare_cached(&format!("{TODO} ORDER BY tries, id LIMIT 1"))?;
        Ok(query.query_row([], get).optional()?)
    }

    /// Notes that the beat finder is starting on a song, in case the song crashes it.
    /// False means it has done so too often, and the song has been given up on.
    pub fn starting(&self, id: i64) -> Result<bool> {
        let db = self.db();
        db.execute("UPDATE songs SET tries = tries + 1 WHERE id = ?1", [id])?;
        let tries: i64 = db.query_row("SELECT tries FROM songs WHERE id = ?1", [id], |r| r.get(0))?;
        if tries > TRIES {
            db.execute(
                "UPDATE songs SET checked = 1, problem = 'This file seems to be damaged' WHERE id = ?1",
                [id],
            )?;
        }
        Ok(tries <= TRIES)
    }

    /// The app closed part way through, which isn't the song's fault.
    pub fn interrupted(&self, id: i64) -> Result<()> {
        self.db().execute("UPDATE songs SET tries = MAX(tries - 1, 0) WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn save_findings(&self, id: i64, found: &Findings) -> Result<()> {
        self.db().execute(
            "UPDATE songs SET checked = 1, tries = 0, problem = NULL, gain = ?2, starts = ?3, ends = ?4,
             seconds = ?5, bpm = ?6, beats = ?7, outline = ?8 WHERE id = ?1",
            params![
                id,
                found.gain,
                found.starts,
                found.ends,
                found.seconds,
                found.beats.as_ref().map(|b| b.bpm),
                found.beats.as_ref().map(Beats::to_bytes),
                found.outline,
            ],
        )?;
        Ok(())
    }

    /// The song can't be played. It's tried again if the file changes.
    pub fn save_problem(&self, id: i64, problem: &str) -> Result<()> {
        self.db().execute("UPDATE songs SET checked = 1, tries = 0, problem = ?2 WHERE id = ?1", params![id, problem])?;
        Ok(())
    }

    pub fn save_missing(&self, id: i64) -> Result<()> {
        self.db().execute("UPDATE songs SET missing = 1 WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn progress(&self) -> Result<Progress> {
        Ok(self.db().query_row(
            "SELECT COALESCE(SUM(checked), 0), COUNT(*) FROM songs WHERE removed = 0 AND missing = 0",
            [],
            |r| Ok(Progress { done: r.get(0)?, total: r.get(1)? }),
        )?)
    }

    pub fn known(&self, id: i64) -> Result<Known> {
        let db = self.db();
        let mut query = db.prepare_cached(
            "SELECT path, checked, gain, starts, ends, seconds, beats, outline, nudge, bar_shift, bpm, size, modified
             FROM songs WHERE id = ?1",
        )?;
        let (known, size, modified) = query.query_row([id], |r| {
            let gain: Option<f32> = r.get(2)?;
            let beats: Option<Vec<u8>> = r.get(6)?;
            let has_beats = beats.is_some();
            let beats = beats.and_then(|b| Beats::from_bytes(&b));
            let findings = match gain {
                Some(gain) if r.get(1)? && beats.is_some() == has_beats => Some(Findings {
                    gain,
                    starts: r.get(3)?,
                    ends: r.get(4)?,
                    seconds: r.get(5)?,
                    beats,
                    outline: r.get(7)?,
                }),
                _ => None,
            };
            let known = Known {
                path: PathBuf::from(r.get::<_, String>(0)?),
                findings,
                nudge: r.get(8)?,
                bar_shift: r.get::<_, i64>(9)? as usize,
            };
            Ok((known, r.get::<_, i64>(11)?, r.get::<_, i64>(12)?))
        })?;
        // Someone may have replaced the file since its beats were found.
        let same = at(&known.path).is_none_or(|f| (f.size, f.modified) == (size, modified));
        Ok(if same { known } else { Known { findings: None, ..known } })
    }

    pub fn fix_beat(&self, id: i64, nudge: f64, bar_shift: usize) -> Result<()> {
        self.db().execute(
            "UPDATE songs SET nudge = ?2, bar_shift = ?3 WHERE id = ?1",
            params![id, nudge.clamp(-200.0, 200.0), (bar_shift % 4) as i64],
        )?;
        Ok(())
    }

    /// Marks where the song comes in and goes out when it's mixed, in seconds.
    pub fn set_mix_points(&self, id: i64, comes_in: Option<f64>, goes_out: Option<f64>) -> Result<()> {
        if comes_in.is_none() && goes_out.is_none() {
            self.db().execute("DELETE FROM mix_points WHERE song = ?1", [id])?;
        } else {
            self.db().execute("INSERT OR REPLACE INTO mix_points (song, comes_in, goes_out) VALUES (?1, ?2, ?3)", params![id, comes_in, goes_out])?;
        }
        Ok(())
    }

    // ---- Keys and singing ----

    /// Where someone is singing in the song, if that has been looked for.
    pub fn voices(&self, id: i64) -> Result<Option<Vec<u8>>> {
        let db = self.db();
        let mut query = db.prepare_cached("SELECT voices FROM heard WHERE song = ?1")?;
        Ok(query.query_row([id], |r| r.get(0)).optional()?.flatten())
    }

    /// The first of these songs that hasn't been listened to for what's wanted, and what's missing. Only
    /// songs that can play are.
    pub fn next_unheard(&self, songs: &[i64], wanted: Wanted) -> Result<Option<(i64, PathBuf, Wanted)>> {
        let db = self.db();
        let mut query = db.prepare_cached(
            "SELECT path, music_key IS NULL, voices IS NULL FROM songs LEFT JOIN heard ON heard.song = songs.id
             WHERE id = ?1 AND problem IS NULL AND removed = 0 AND missing = 0",
        )?;
        for id in songs {
            let found = query.query_row([id], |r| Ok((r.get::<_, String>(0)?, Wanted { key: wanted.key && r.get(1)?, voices: wanted.voices && r.get(2)? }))).optional()?;
            if let Some((path, missing)) = found.filter(|(_, missing)| *missing != Wanted::default()) {
                return Ok(Some((*id, PathBuf::from(path), missing)));
            }
        }
        Ok(None)
    }

    /// Keeps what was heard in a song. `Some(None)` is a song that has no clear key.
    pub fn save_heard(&self, id: i64, key: Option<Option<u8>>, voices: Option<&[u8]>) -> Result<()> {
        self.db().execute(
            "INSERT INTO heard (song, music_key, voices) VALUES (?1, ?2, ?3) ON CONFLICT (song)
             DO UPDATE SET music_key = COALESCE(?2, music_key), voices = COALESCE(?3, voices)",
            params![id, key.map(|key| key.map_or(NO_KEY, i64::from)), voices],
        )?;
        Ok(())
    }

    /// How many songs' keys have been looked for. One that can't play doesn't need to be.
    pub fn keys_done(&self) -> Result<i64> {
        Ok(self.db().query_row(
            "SELECT COUNT(*) FROM songs LEFT JOIN heard ON heard.song = songs.id WHERE (music_key IS NOT NULL OR problem IS NOT NULL) AND removed = 0 AND missing = 0",
            [],
            |r| r.get(0),
        )?)
    }

    /// The song's hot cues, in seconds.
    pub fn cues(&self, id: i64) -> Result<[Option<f64>; CUES]> {
        let db = self.db();
        let mut query = db.prepare_cached("SELECT slot, at FROM cues WHERE song = ?1")?;
        let mut cues = [None; CUES];
        for cue in query.query_map([id], |r| Ok((r.get::<_, usize>(0)?, r.get(1)?)))? {
            let (slot, at) = cue?;
            if let Some(cue) = cues.get_mut(slot) {
                *cue = Some(at);
            }
        }
        Ok(cues)
    }

    /// Sets one of them, or clears it.
    pub fn set_cue(&self, id: i64, slot: usize, at: Option<f64>) -> Result<()> {
        match at {
            Some(at) => self.db().execute("INSERT OR REPLACE INTO cues (song, slot, at) VALUES (?1, ?2, ?3)", params![id, slot, at])?,
            None => self.db().execute("DELETE FROM cues WHERE song = ?1 AND slot = ?2", params![id, slot])?,
        };
        Ok(())
    }

    // ---- Lists ----

    pub fn lists(&self) -> Result<Vec<List>> {
        let db = self.db();
        let mut query = db.prepare_cached("SELECT id, name FROM lists ORDER BY id")?;
        let mut lists = query
            .query_map([], |r| Ok(List { id: r.get(0)?, name: r.get(1)?, songs: Vec::new() }))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut query = db.prepare_cached("SELECT song FROM list_songs WHERE list = ?1 ORDER BY id")?;
        for list in &mut lists {
            list.songs = query.query_map([list.id], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
        }
        Ok(lists)
    }

    pub fn new_list(&self, name: &str) -> Result<i64> {
        let db = self.db();
        db.execute("INSERT INTO lists (name) VALUES (?1)", [name.trim()])?;
        Ok(db.last_insert_rowid())
    }

    pub fn rename_list(&self, id: i64, name: &str) -> Result<()> {
        self.db().execute("UPDATE lists SET name = ?2 WHERE id = ?1", params![id, name.trim()])?;
        Ok(())
    }

    pub fn delete_list(&self, id: i64) -> Result<()> {
        self.db().execute("DELETE FROM lists WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn add_to_list(&self, list: i64, songs: &[i64]) -> Result<()> {
        self.each(songs, list, "INSERT OR IGNORE INTO list_songs (song, list) VALUES (?1, ?2)")
    }

    pub fn remove_from_list(&self, list: i64, songs: &[i64]) -> Result<()> {
        self.each(songs, list, "DELETE FROM list_songs WHERE song = ?1 AND list = ?2")
    }

    fn each(&self, songs: &[i64], list: i64, change: &str) -> Result<()> {
        let mut db = self.db();
        let work = db.transaction()?;
        for song in songs {
            work.execute(change, [song, &list])?;
        }
        Ok(work.commit()?)
    }

    // ---- Settings ----

    /// A saved setting, or the usual one if it's missing or can't be read.
    pub fn setting<T: DeserializeOwned + Default>(&self, name: &str) -> T {
        let saved: Option<String> = self
            .db()
            .query_row("SELECT value FROM settings WHERE name = ?1", [name], |r| r.get(0))
            .optional()
            .unwrap_or(None);
        saved.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
    }

    pub fn save_setting(&self, name: &str, value: &impl Serialize) -> Result<()> {
        let text = Value::Text(serde_json::to_string(value)?);
        self.db().execute("INSERT OR REPLACE INTO settings VALUES (?1, ?2)", params![name, text])?;
        Ok(())
    }
}

/// Saves one file, and returns whether it's new. A changed file is worked out again.
fn store(db: &Connection, file: &Found) -> Result<bool> {
    let known: Option<(i64, i64, i64)> = db
        .prepare_cached("SELECT id, size, modified FROM songs WHERE path = ?1")?
        .query_row([&file.path], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .optional()?;
    match known {
        Some((_, size, modified)) if (size, modified) == (file.size, file.modified) => {}
        Some((id, ..)) => {
            db.execute(
                "UPDATE songs SET size = ?2, modified = ?3, tagged = 0, checked = 0, tries = 0, problem = NULL,
                 bpm = NULL, beats = NULL WHERE id = ?1",
                params![id, file.size, file.modified],
            )?;
            db.execute("DELETE FROM heard WHERE song = ?1", [id])?;
        }
        None => {
            let (title, artist) = names_from(Path::new(&file.path));
            db.prepare_cached("INSERT INTO songs (path, title, artist, size, modified) VALUES (?1, ?2, ?3, ?4, ?5)")?
                .execute(params![file.path, title, artist, file.size, file.modified])?;
            arrives(db, &file.path)?;
            newcomer(db, &file.path)?;
            return Ok(true);
        }
    }
    Ok(false)
}

/// Remembers when a song was added.
fn arrives(db: &Connection, path: &str) -> Result<()> {
    let now = std::time::SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |t| t.as_millis() as i64);
    db.prepare_cached("INSERT OR REPLACE INTO arrived SELECT id, ?2 FROM songs WHERE path = ?1")?.execute(params![path, now])?;
    Ok(())
}

/// It came with a folder, so it only stays if it's long enough, once its length has been read.
fn newcomer(db: &Connection, path: &str) -> Result<()> {
    db.prepare_cached("INSERT OR IGNORE INTO newcomers SELECT id FROM songs WHERE path = ?1 AND tagged = 0")?.execute([path])?;
    Ok(())
}

/// Whether a song was taken out before, and is known to be shorter than this.
fn is_out_and_short(db: &Connection, path: &str, shortest: f64) -> Result<bool> {
    let mut query = db.prepare_cached("SELECT removed = 1 AND tagged = 1 AND seconds < ?2 FROM songs WHERE path = ?1")?;
    Ok(query.query_row(params![path, shortest], |r| r.get::<_, Option<bool>>(0))?.unwrap_or(false))
}

fn at(path: &Path) -> Option<Found> {
    let data = fs::metadata(path).ok().filter(|d| d.is_file())?;
    let modified = data.modified().ok()?.duration_since(UNIX_EPOCH).map_or(0, |t| t.as_millis() as i64);
    Some(Found { path: path.to_string_lossy().into_owned(), size: data.len() as i64, modified, in_folder: false })
}

/// Collects the songs in a folder, in name order. If it's `deep`, every folder inside it is looked in too.
fn look_in(path: &Path, deep: bool, found: &mut Vec<Found>, unsupported: &mut usize) {
    if path.is_dir() {
        let mut inside: Vec<_> = fs::read_dir(path).into_iter().flatten().flatten().collect();
        inside.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
        for entry in inside {
            // A shortcut to another folder could lead round in circles.
            if entry.file_type().is_ok_and(|t| !t.is_symlink() && (deep || !t.is_dir())) {
                look_in(&entry.path(), deep, found, unsupported);
            }
        }
        return;
    }
    let kind = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    // Macs leave hidden "._song.mp3" files behind that aren't songs.
    if path.file_name().is_some_and(|n| n.to_string_lossy().starts_with("._")) {
        return;
    }
    if PLAYABLE.contains(&kind.as_str()) {
        found.extend(at(path));
    } else if NOT_PLAYABLE.contains(&kind.as_str()) {
        *unsupported += 1;
    }
}

/// A first guess at the title and artist, until the file's own tags are read.
fn names_from(path: &Path) -> (String, String) {
    let name = path.file_stem().unwrap_or_default().to_string_lossy().replace('_', " ");
    let name = name.trim();
    // Leave out a track number, as in "07 Song", "7. Song" or "12 - Song", but not "50 Ways".
    let after = name.trim_start_matches(|c: char| c.is_ascii_digit());
    let separated = after.trim_start().starts_with(['.', '-']) || (name.starts_with('0') && after.starts_with(' '));
    let numbered = (1..=3).contains(&(name.len() - after.len())) && separated;
    let rest = after.trim_start_matches([' ', '.', '-']);
    let name = if numbered && !rest.is_empty() { rest } else { name };
    match name.split_once(" - ") {
        Some((artist, title)) if !artist.trim().is_empty() && !title.trim().is_empty() => {
            (title.trim().to_string(), artist.trim().to_string())
        }
        _ => (name.to_string(), String::new()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_come_from_the_file() {
        let names = |file: &str| {
            let (title, artist) = names_from(Path::new(file));
            format!("{artist}|{title}")
        };
        assert_eq!(names("C:/Music/07 - Peach Radio.mp3"), "|Peach Radio");
        assert_eq!(names("The Daymarks - Peach Radio.mp3"), "The Daymarks|Peach Radio");
        assert_eq!(names("03. The_Daymarks - Peach_Radio.flac"), "The Daymarks|Peach Radio");
        assert_eq!(names("1999.mp3"), "|1999");
        assert_eq!(names("50 Ways.mp3"), "|50 Ways");
        assert_eq!(names("05 Ways.mp3"), "|Ways");
        assert_eq!(names("1000 Miles.mp3"), "|1000 Miles");
    }
}
