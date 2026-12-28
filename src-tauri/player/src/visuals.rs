//! Finds the user's own Milkdrop files (.milk), and keeps the ones they make here. Those are
//! saved as `My Visuals\Category\Name.milk` in the app's own folder.

use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
};

use anyhow::{ensure, Context, Result};
use serde::Serialize;

use crate::files;

/// The biggest packs have about 10,000 files.
const MOST: usize = 20_000;

fn is_milk(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("milk"))
}

/// Every Milkdrop file in these files and folders. Any that have gone are left out.
pub fn find(places: &[PathBuf]) -> Vec<PathBuf> {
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

/// A visual in the My Visuals folder.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Made {
    pub path: PathBuf,
    pub name: String,
    /// The folder it's in, or nothing if it's loose.
    pub category: String,
    /// Who made it, if the file says.
    pub by: String,
    /// The end of the file, which has the look in it if it was made here.
    pub look: Option<String>,
}

/// The line that a look is saved on. It's the same in create.ts.
const MARK: &str = "// Sparkys Groovebox look: ";

/// The line that says who made a visual. It's the same in create.ts.
const MADE_BY: &str = "// Made by: ";

/// Everything in the My Visuals folder, including files the user has put there themselves.
pub fn made(folder: &Path) -> Vec<Made> {
    let mut all: Vec<Made> = find(&[folder.to_path_buf()])
        .into_iter()
        .filter_map(|path| {
            let inside = path.strip_prefix(folder).ok()?;
            let category = match inside.components().count() {
                0 | 1 => String::new(),
                _ => inside.components().next()?.as_os_str().to_string_lossy().into_owned(),
            };
            let name = path.file_stem()?.to_string_lossy().into_owned();
            let text = read(&path).ok()?;
            let look = text.rfind(MARK).map(|at| text[at..].trim_end().to_owned());
            let by = text.lines().find_map(|l| l.strip_prefix(MADE_BY)).unwrap_or_default().trim().chars().take(60).collect();
            Some(Made { name, category, by, look, path })
        })
        .collect();
    all.sort_by_key(|m| (m.category.to_lowercase(), m.name.to_lowercase()));
    all
}

/// Saves a visual, and gives back where it went. `old` is the one it takes the place of.
pub fn save(folder: &Path, category: &str, name: &str, text: &str, old: Option<&Path>) -> Result<PathBuf> {
    ensure!(old.is_none_or(is_milk), "That isn't a Milkdrop file");
    files::keep(folder, category, name, "milk", text.as_bytes(), old)
}

/// Pictures that the user puts in their visuals, which are all PNG files.
const PICTURES: &str = "Pictures";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";
const BIGGEST_PICTURE: u64 = 50_000_000;

fn picture_file(folder: &Path, name: &str) -> Result<PathBuf> {
    let plain = name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    ensure!(plain && name.starts_with("pic_") && name.len() < 100, "That isn't a picture's name");
    Ok(folder.join(PICTURES).join(format!("{name}.png")))
}

/// Reads a picture from anywhere, for the user to put in a visual.
pub fn open_picture(path: &Path) -> Result<Vec<u8>> {
    let kinds = ["png", "jpg", "jpeg", "svg", "webp", "gif", "bmp"];
    let known = path.extension().is_some_and(|e| kinds.iter().any(|k| e.eq_ignore_ascii_case(k)));
    ensure!(known, "That isn't a picture that can be used here");
    let size = fs::metadata(path).context("The picture couldn't be opened")?.len();
    ensure!(size < BIGGEST_PICTURE, "That picture is too big");
    fs::read(path).context("The picture couldn't be opened")
}

/// Reads a picture that's kept with the user's visuals.
pub fn picture(folder: &Path, name: &str) -> Result<Vec<u8>> {
    fs::read(picture_file(folder, name)?).context("The picture isn't there any more")
}

/// Keeps a picture with the user's visuals. Its name comes from what's in it, so one with the
/// same name is the same picture.
pub fn save_picture(folder: &Path, name: &str, png: &[u8]) -> Result<()> {
    let path = picture_file(folder, name)?;
    ensure!(png.starts_with(PNG) && (png.len() as u64) < BIGGEST_PICTURE, "That isn't a picture");
    if path.exists() {
        return Ok(());
    }
    fs::create_dir_all(folder.join(PICTURES)).context("The folder for pictures couldn't be made")?;
    let part = path.with_extension("saving");
    let written = fs::write(&part, png).and_then(|_| fs::rename(&part, &path));
    if written.is_err() {
        let _ = fs::remove_file(&part);
    }
    written.context("The picture couldn't be saved")
}

/// Puts a visual in the Recycle Bin.
pub fn delete(folder: &Path, path: &Path) -> Result<()> {
    ensure!(is_milk(path), "That isn't a Milkdrop file");
    files::delete(folder, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A new empty folder for a test.
    fn empty(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("groovebox-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn saves_renames_and_moves_the_users_visuals() {
        let folder = empty("made");
        let text = |n: u32| format!("[preset00]\r\nzoom=1\r\n{MARK}{{\"zoom\":{n}}}\r\n");
        let names = || made(&folder).into_iter().map(|m| format!("{}/{}", m.category, m.name)).collect::<Vec<_>>();
        let first = save(&folder, "Party", "Velvet Tornado", &text(1), None).unwrap();
        assert_eq!(first, folder.join("Party").join("Velvet Tornado.milk"));
        assert_eq!(made(&folder)[0].look.as_deref(), Some(format!("{MARK}{{\"zoom\":1}}").as_str()));

        // Another can't take its name by accident, but it can be changed.
        let clash = save(&folder, "party", "velvet tornado", &text(2), None).unwrap_err();
        assert!(clash.to_string().contains("already"), "{clash}");
        assert_eq!(save(&folder, "Party", "Velvet Tornado", &text(3), Some(&first)).unwrap(), first);
        assert!(read(&first).unwrap().contains("\"zoom\":3"));

        // It can move to a new category, and the empty one goes.
        let moved = save(&folder, "Chill", "Honey Lagoon", &text(4), Some(&first)).unwrap();
        assert_eq!(names(), ["Chill/Honey Lagoon"]);
        assert!(!folder.join("Party").exists());

        // Only the capital letters change.
        let louder = save(&folder, "Chill", "HONEY lagoon", &text(5), Some(&moved)).unwrap();
        assert_eq!(made(&folder).len(), 1);
        assert!(read(&louder).unwrap().contains("\"zoom\":5"));

        // Files that the user puts there themselves are found too.
        fs::write(folder.join("loose.milk"), "[preset00]").unwrap();
        save(&folder, "Signed", "Mine", &format!("[preset00]\r\n{MADE_BY}Zoë\r\n"), None).unwrap();
        assert_eq!(made(&folder).last().unwrap().by, "Zoë");
        assert_eq!(made(&folder)[0], Made { path: folder.join("loose.milk"), name: "loose".into(), category: "".into(), by: "".into(), look: None });
        fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn names_are_made_safe_and_nothing_outside_is_touched() {
        let folder = empty("safe");
        let outside = empty("outside").join("song.milk");
        fs::write(&outside, "[preset00]").unwrap();
        let path = save(&folder, "../Rock: & \"Roll\"", "  ..\\What? A/B.. ", "x", None).unwrap();
        assert_eq!(path, folder.join("Rock & Roll").join("What A B.milk"));
        for bad in ["", " . ", "con", "Com1", "???", "nul.txt"] {
            assert!(save(&folder, "Party", bad, "x", None).is_err(), "{bad}");
        }
        assert!(save(&folder, "Party", "COM10 Console", "x", None).is_ok());
        assert!(delete(&folder, &outside).is_err());
        assert!(delete(&folder, &folder.join("..").join(outside.parent().unwrap().file_name().unwrap()).join("song.milk")).is_err());
        assert!(save(&folder, "Party", "Mine now", "x", Some(&outside)).is_err());
        assert!(outside.exists());
        fs::remove_dir_all(outside.parent().unwrap()).unwrap();
        fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn pictures_are_kept_with_the_visuals() {
        let folder = empty("pictures");
        let png = [PNG, b"the rest"].concat();
        let name = "pic_logo_640x480_1a2b3c4d";
        assert!(picture(&folder, name).is_err());
        save_picture(&folder, name, &png).unwrap();
        save_picture(&folder, name, &png).unwrap();
        assert_eq!(picture(&folder, name).unwrap(), png);
        assert_eq!(open_picture(&folder.join("Pictures").join(format!("{name}.png"))).unwrap(), png);
        assert!(made(&folder).is_empty(), "a picture isn't a visual");
        for bad in ["logo", "pic_../../x", "pic_a.b", "pic_a:b", ""] {
            assert!(save_picture(&folder, bad, &png).is_err() && picture(&folder, bad).is_err(), "{bad}");
        }
        assert!(save_picture(&folder, "pic_page", b"<html>").is_err());
        fs::write(folder.join("private.txt"), "x").unwrap();
        assert!(open_picture(&folder.join("private.txt")).is_err());
        fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn finds_milk_files_in_folders_inside_folders() {
        let folder = std::env::temp_dir().join(format!("groovebox-visuals-{}", std::process::id()));
        fs::create_dir_all(folder.join("a/b")).unwrap();
        for name in ["one.milk", "a/two.MILK", "a/b/three.milk", "a/song.mp3", "a/four.milk2"] {
            fs::write(folder.join(name), b"[preset00]\nname=caf\xe9").unwrap();
        }
        let one = folder.join("one.milk");
        let found = find(&[folder.clone(), one.clone(), folder.join("gone")]);
        let text = read(&one);
        let refused = read(&folder.join("a/song.mp3"));
        fs::remove_dir_all(&folder).unwrap();
        assert_eq!(found.len(), 3, "{found:?}");
        assert!(text.unwrap().starts_with("[preset00]"));
        assert!(refused.is_err());
    }
}
