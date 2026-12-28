//! Finds the user's own Milkdrop files (.milk).

use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
};

use anyhow::{ensure, Context, Result};

/// The biggest packs have about 10,000 files.
const MOST: usize = 20_000;

fn is_milk(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("milk"))
}

/// Every Milkdrop file in these files and folders. Any that have gone are left out.
pub fn files(places: &[PathBuf]) -> Vec<PathBuf> {
    let mut found = BTreeSet::new();
    let mut folders = Vec::new();
    for place in places {
        if place.is_dir() {
            folders.push(place.clone());
        } else if is_milk(place) && place.is_file() {
            found.insert(place.clone());
        }
    }
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            // Shortcuts to other folders aren't followed, as they can go round in circles.
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => folders.push(entry.path()),
                Ok(kind) if kind.is_file() && is_milk(&entry.path()) => {
                    found.insert(entry.path());
                }
                _ => {}
            }
            if found.len() >= MOST {
                return found.into_iter().collect();
            }
        }
    }
    found.into_iter().collect()
}

pub fn read(path: &Path) -> Result<String> {
    ensure!(is_milk(path), "That isn't a Milkdrop file");
    let bytes = fs::read(path).context("The file couldn't be opened")?;
    ensure!(bytes.len() < 1_000_000, "The file is too big");
    // These are old files, and some have names in them that aren't in today's text format.
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_milk_files_in_folders_inside_folders() {
        let folder = std::env::temp_dir().join(format!("groovebox-visuals-{}", std::process::id()));
        fs::create_dir_all(folder.join("a/b")).unwrap();
        for name in ["one.milk", "a/two.MILK", "a/b/three.milk", "a/song.mp3", "a/four.milk2"] {
            fs::write(folder.join(name), b"[preset00]\nname=caf\xe9").unwrap();
        }
        let one = folder.join("one.milk");
        let found = files(&[folder.clone(), one.clone(), folder.join("gone")]);
        let text = read(&one);
        let refused = read(&folder.join("a/song.mp3"));
        fs::remove_dir_all(&folder).unwrap();
        assert_eq!(found.len(), 3, "{found:?}");
        assert!(text.unwrap().starts_with("[preset00]"));
        assert!(refused.is_err());
    }
}
