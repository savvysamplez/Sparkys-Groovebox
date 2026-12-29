//! Finds songs that are in the library more than once, and puts the best one of each first.

use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

use serde::Serialize;

/// Files that keep all of the sound, so they're better to keep than any that don't.
const WHOLE: [&str; 9] = ["flac", "wav", "wave", "aif", "aiff", "aifc", "alac", "ape", "wv"];
/// The same song can come out a little longer from one kind of file than from another.
const CLOSE: f64 = 2.0;
/// How much of a file is compared, at its start, middle and end.
const PIECE: usize = 65536;

/// What's known of a song when looking for copies.
#[derive(Clone, Debug, Default)]
pub struct Entry {
    pub id: i64,
    pub path: String,
    pub title: String,
    pub artist: String,
    pub seconds: Option<f64>,
    pub size: i64,
    /// It's missing or can't be played.
    pub broken: bool,
    /// The user has corrected its beat.
    pub fixed: bool,
    pub checked: bool,
}

/// One of the copies, as it's shown.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Copy {
    pub id: i64,
    pub path: String,
    pub size: i64,
}

/// Groups of the same song, with the best one to keep at the front of each.
/// Two are the same if the files match, or the title, artist and length do.
pub fn find(songs: &[Entry]) -> Vec<Vec<Copy>> {
    let mut groups = Groups((0..songs.len()).collect());

    let mut sizes: HashMap<i64, Vec<usize>> = HashMap::new();
    for (i, song) in songs.iter().enumerate().filter(|(_, s)| s.size > 0) {
        sizes.entry(song.size).or_default().push(i);
    }
    // Only files of the same size can match, so few of them are ever opened.
    for same in sizes.values().filter(|s| s.len() > 1) {
        let mut seen: HashMap<Vec<u8>, usize> = HashMap::new();
        for &i in same {
            if let Some(pieces) = pieces(Path::new(&songs[i].path)) {
                groups.join(*seen.entry(pieces).or_insert(i), i);
            }
        }
    }

    let mut names: HashMap<(String, String), Vec<usize>> = HashMap::new();
    for (i, song) in songs.iter().enumerate().filter(|(_, s)| s.seconds.is_some()) {
        names.entry((plain(&song.title), plain(&song.artist))).or_default().push(i);
    }
    for mut same in names.into_values() {
        let seconds = |i: usize| songs[i].seconds.unwrap_or_default();
        same.sort_by(|a, b| seconds(*a).total_cmp(&seconds(*b)));
        let mut first = same[0];
        for i in same {
            // Each is compared with the shortest, so a row of small steps can't join two different versions.
            if seconds(i) - seconds(first) <= CLOSE {
                groups.join(first, i);
            } else {
                first = i;
            }
        }
    }

    let mut found: HashMap<usize, Vec<&Entry>> = HashMap::new();
    for (i, song) in songs.iter().enumerate() {
        found.entry(groups.top(i)).or_default().push(song);
    }
    let mut found: Vec<_> = found.into_values().filter(|g| g.len() > 1).collect();
    for group in &mut found {
        group.sort_by_key(|s| (s.broken, !is_whole(&s.path), -s.size, !s.fixed, !s.checked, s.id));
    }
    found.sort_by_key(|g| g[0].id);
    found.into_iter().map(|g| g.into_iter().map(|s| Copy { id: s.id, path: s.path.clone(), size: s.size }).collect()).collect()
}

/// Which songs belong together, each pointing towards the top one of its group.
struct Groups(Vec<usize>);

impl Groups {
    fn top(&self, mut i: usize) -> usize {
        while self.0[i] != i {
            i = self.0[i];
        }
        i
    }

    fn join(&mut self, a: usize, b: usize) {
        let (a, b) = (self.top(a), self.top(b));
        self.0[a.max(b)] = a.min(b);
    }
}

fn is_whole(path: &str) -> bool {
    Path::new(path).extension().is_some_and(|e| WHOLE.iter().any(|w| e.eq_ignore_ascii_case(w)))
}

/// A name without its capitals, punctuation and extra spaces, which often differ between copies.
fn plain(name: &str) -> String {
    let lower = name.to_lowercase().replace(['\'', '’', '`'], "");
    let words: Vec<&str> = lower.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
    if words.is_empty() { lower } else { words.join(" ") }
}

/// The start, middle and end of a file. Two songs that match in all three and in size are the same.
fn pieces(path: &Path) -> Option<Vec<u8>> {
    let mut file = File::open(path).ok()?;
    let size = file.metadata().ok()?.len();
    let mut all = Vec::with_capacity(PIECE * 3);
    for from in [0, size / 2, size.saturating_sub(PIECE as u64)] {
        file.seek(SeekFrom::Start(from)).ok()?;
        file.by_ref().take(PIECE as u64).read_to_end(&mut all).ok()?;
    }
    Some(all)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(id: i64, path: &str, title: &str, artist: &str, seconds: f64, size: i64) -> Entry {
        Entry { id, path: path.into(), title: title.into(), artist: artist.into(), seconds: Some(seconds), size, ..Entry::default() }
    }

    fn ids(songs: &[Entry]) -> Vec<Vec<i64>> {
        find(songs).iter().map(|g| g.iter().map(|c| c.id).collect()).collect()
    }

    #[test]
    fn the_same_song_is_found_and_the_best_one_kept() {
        let songs = [
            song(1, "a.mp3", "Don't Stop", "The Band", 200.0, 5_000_000),
            song(2, "b.mp3", "DON’T  STOP", "the band", 201.2, 9_000_000),
            song(3, "c.flac", "Don't Stop!", "The Band", 200.4, 8_000_000),
            song(4, "d.mp3", "Don't Stop (Extended Mix)", "The Band", 200.0, 9_000_000),
            song(5, "e.mp3", "Don't Stop", "The Band", 260.0, 9_000_000),
            song(6, "f.mp3", "Don't Stop", "Someone Else", 200.0, 9_000_000),
        ];
        assert_eq!(ids(&songs), [[3, 2, 1]], "other versions, lengths and artists are left alone");
        // One that won't play is never the one to keep.
        let mut songs = songs;
        songs[2].broken = true;
        assert_eq!(ids(&songs), [[2, 1, 3]]);
    }

    #[test]
    fn small_steps_dont_join_different_lengths() {
        let songs: Vec<_> = (0..4).map(|i| song(i, "x.mp3", "Song", "Artist", 100.0 + i as f64 * 1.5, 100 + i)).collect();
        assert_eq!(ids(&songs), [[1, 0], [3, 2]]);
    }

    #[test]
    fn names_that_are_only_signs_still_differ() {
        assert_ne!(plain("???"), plain("!!!"));
    }
}
