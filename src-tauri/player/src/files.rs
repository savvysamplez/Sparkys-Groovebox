//! Keeps things the user makes in a folder of their own, as `Folder\Category\Name`.

use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};

use anyhow::{bail, ensure, Context, Result};
use serde::Serialize;

/// The most files that are looked at.
const MOST: usize = 5_000;

/// Something the user has made.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Made {
    pub path: PathBuf,
    pub name: String,
    /// The folder it's in, or nothing if it's loose.
    pub category: String,
}

/// Makes a name safe to use for a file or folder.
fn safe_name(name: &str) -> Result<String> {
    let clean: String = name.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c }).collect();
    let short: String = clean.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(60).collect();
    // Windows can't have names that end in a dot.
    let name = short.trim_matches(|c: char| c == '.' || c == ' ').to_owned();
    ensure!(!name.is_empty(), "It needs a name");
    let first = name.split('.').next().unwrap_or_default().trim().to_uppercase();
    let number = |start: &str| first.strip_prefix(start).is_some_and(|n| n.chars().count() == 1 && n != "0");
    if ["CON", "PRN", "AUX", "NUL"].contains(&first.as_str()) || number("COM") || number("LPT") {
        bail!("Windows keeps the name {name} for itself, so please choose another");
    }
    Ok(name)
}

/// Whether it's really in this folder, wherever its path seems to lead.
fn inside(folder: &Path, path: &Path) -> bool {
    matches!((fs::canonicalize(folder), fs::canonicalize(path)), (Ok(folder), Ok(path)) if path.starts_with(&folder))
}

/// The category as it's spelled already, as Windows doesn't tell capital letters apart.
fn as_spelled(folder: &Path, category: String) -> String {
    let there = fs::read_dir(folder).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned());
    there.into_iter().find(|name| name.to_lowercase() == category.to_lowercase()).unwrap_or(category)
}

/// Saves a file, and gives back where it went. `old` is the one it takes the place of,
/// which may have had another name or category. Only files in the folder may be replaced.
pub fn keep(folder: &Path, category: &str, name: &str, ending: &str, contents: &[u8], old: Option<&Path>) -> Result<PathBuf> {
    let (category, name) = (as_spelled(folder, safe_name(category).context("The category")?), safe_name(name)?);
    let old = old.filter(|p| p.exists());
    ensure!(old.is_none_or(|old| inside(folder, old)), "The old one isn't in your own folder");
    let place = folder.join(&category);
    let path = place.join(format!("{name}.{ending}"));
    if path.exists() {
        let same = old.is_some_and(|old| fs::canonicalize(old).ok() == fs::canonicalize(&path).ok());
        ensure!(same, "There's already one called {name} in {category}");
    }
    fs::create_dir_all(&place).context("The folder for it couldn't be made")?;
    // Written beside it first, so that a full disk can't spoil the one that's there.
    let (part, mut file) = unused(&place, &name).context("It couldn't be saved")?;
    let filled = file.write_all(contents);
    drop(file);
    let written = filled.and_then(|_| fs::rename(&part, &path));
    if written.is_err() {
        let _ = fs::remove_file(&part);
    }
    written.context("It couldn't be saved")?;
    if let Some(old) = old {
        // It has moved, unless only the capital letters in its name changed.
        if fs::canonicalize(old).ok() != fs::canonicalize(&path).ok() {
            fs::remove_file(old).context("It was saved, but the old one couldn't be taken away")?;
            tidy(folder, old);
        }
    }
    Ok(path)
}

/// Starts a file to write to, under a name that nothing has.
fn unused(place: &Path, name: &str) -> std::io::Result<(PathBuf, fs::File)> {
    let mut n = 1;
    loop {
        let path = place.join(format!("{name}.saving{n}"));
        match fs::File::create_new(&path) {
            Err(e) if e.kind() == ErrorKind::AlreadyExists && n < 1000 => n += 1,
            made => return Ok((path, made?)),
        }
    }
}

/// Takes away a category that has nothing left in it.
fn tidy(folder: &Path, gone: &Path) {
    if let Some(place) = gone.parent().filter(|p| *p != folder) {
        let _ = fs::remove_dir(place); // Windows refuses if there's anything in it
    }
}

/// Puts a file in the Recycle Bin, if it's in this folder.
pub fn delete(folder: &Path, path: &Path) -> Result<()> {
    ensure!(path.exists(), "It isn't there any more");
    ensure!(inside(folder, path), "It isn't in your own folder");
    recycle(path)?;
    tidy(folder, path);
    Ok(())
}

#[cfg(windows)]
fn recycle(path: &Path) -> Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE, SHFILEOPSTRUCTW,
    };
    // The list of files ends with two empty letters.
    let from: Vec<u16> = path.as_os_str().encode_wide().chain([0, 0]).collect();
    // SAFETY: everything else in it may be empty, and `from` lasts until the call is over.
    let (result, stopped) = unsafe {
        let mut job: SHFILEOPSTRUCTW = std::mem::zeroed();
        job.wFunc = FO_DELETE;
        job.pFrom = from.as_ptr();
        job.fFlags = (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16;
        let result = SHFileOperationW(&mut job);
        (result, job.fAnyOperationsAborted)
    };
    ensure!(result == 0 && stopped == 0, "It couldn't be deleted");
    Ok(())
}

#[cfg(not(windows))]
fn recycle(path: &Path) -> Result<()> {
    fs::remove_file(path).context("It couldn't be deleted")
}

/// Everything of one kind in a folder, including what the user has put there themselves.
pub fn made(folder: &Path, wanted: impl Fn(&Path) -> bool) -> Vec<Made> {
    let mut all = Vec::new();
    let mut folders = vec![folder.to_path_buf()];
    while let Some(place) = folders.pop() {
        for entry in std::fs::read_dir(place).into_iter().flatten().flatten() {
            let path = entry.path();
            // Shortcuts to other folders aren't followed, as they can go round in circles.
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => folders.push(path),
                Ok(kind) if kind.is_file() && wanted(&path) && all.len() < MOST => {
                    let mut inside = path.strip_prefix(folder).unwrap_or(&path).components();
                    let first = inside.next().map(|c| c.as_os_str().to_string_lossy().into_owned()).unwrap_or_default();
                    let category = if inside.next().is_some() { first } else { String::new() };
                    let name = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
                    all.push(Made { path, name, category });
                }
                _ => {}
            }
        }
    }
    all.sort_by_key(|m| (m.category.to_lowercase(), m.name.to_lowercase()));
    all
}
