//! A loaded song, ready to play and mix.

use std::{path::Path, sync::Arc};

use anyhow::{bail, Result};

use crate::{
    analyse::{Analyser, Beats},
    decode, Frame, SAMPLE_RATE,
};

/// Songs are levelled to this loudness so one isn't louder than the next.
const TARGET_LUFS: f64 = -14.0;
/// Points a second in a song's outline, the picture of its loudness.
pub const OUTLINE_RATE: usize = 10;
/// The same, for drawing it zoomed in.
pub const FINE_RATE: usize = 100;

#[derive(Clone)]
pub struct Song {
    pub title: String,
    /// Shared, so adding the beats later doesn't copy the audio.
    pub frames: Arc<Vec<Frame>>,
    /// `None` when no steady beat was found, or nobody has looked yet.
    pub beats: Option<Beats>,
    /// Where the song is really playing, in seconds, leaving out silence and fade-outs.
    pub starts: f64,
    pub ends: f64,
    /// How much the recording was turned up or down.
    pub gain: f32,
    /// Loudness from 0 to 255, `OUTLINE_RATE` times a second, for drawing the song.
    pub outline: Arc<Vec<u8>>,
    /// How sure it is that someone is singing, as `ears` finds it, if that has been looked for.
    pub voices: Option<Arc<Vec<u8>>>,
}

/// Everything worked out about a song, small enough to save for every song.
#[derive(Clone, Debug, PartialEq)]
pub struct Findings {
    pub gain: f32,
    pub starts: f64,
    pub ends: f64,
    pub seconds: f64,
    pub beats: Option<Beats>,
    pub outline: Vec<u8>,
}

impl Song {
    pub fn load(path: &Path, analyser: &mut Analyser) -> Result<Song> {
        let mut song = Song::open(path)?;
        song.find_beats(analyser)?;
        Ok(song)
    }

    /// Loads a song without looking for its beats, so it can play straight away.
    pub fn open(path: &Path) -> Result<Song> {
        Song::levelled(title_of(path), decode::load(path)?)
    }

    /// Loads a song that has been worked out before.
    pub fn open_known(path: &Path, known: &Findings) -> Result<Song> {
        let mut frames = decode::load(path)?;
        turn(&mut frames, known.gain);
        Ok(Song {
            title: title_of(path),
            frames: Arc::new(frames),
            beats: known.beats.clone(),
            starts: known.starts,
            ends: known.ends,
            gain: known.gain,
            outline: Arc::new(known.outline.clone()),
            voices: None,
        })
    }

    pub fn from_frames(title: String, frames: Vec<Frame>, analyser: &mut Analyser) -> Result<Song> {
        let mut song = Song::levelled(title, frames)?;
        song.find_beats(analyser)?;
        Ok(song)
    }

    fn levelled(title: String, mut frames: Vec<Frame>) -> Result<Song> {
        if frames.len() < SAMPLE_RATE as usize * 10 {
            bail!("This song is shorter than 10 seconds, which is too short to mix");
        }
        let gain = level(&frames)?;
        turn(&mut frames, gain);
        let (starts, ends) = playing_range(&frames);
        let outline = Arc::new(outline(&frames, OUTLINE_RATE));
        Ok(Song { title, frames: Arc::new(frames), beats: None, starts, ends, gain, outline, voices: None })
    }

    /// As loud as its file, for when songs aren't to be levelled.
    pub fn as_recorded(mut self) -> Song {
        let back = 1.0 / self.gain;
        turn(Arc::make_mut(&mut self.frames).as_mut_slice(), back);
        self.outline = Arc::new(self.outline.iter().map(|x| (*x as f32 * back) as u8).collect());
        self.gain = 1.0;
        self
    }

    pub fn find_beats(&mut self, analyser: &mut Analyser) -> Result<()> {
        self.beats = analyser.beats(&self.frames, self.starts, self.ends)?;
        Ok(())
    }

    pub fn findings(&self) -> Findings {
        Findings {
            gain: self.gain,
            starts: self.starts,
            ends: self.ends,
            seconds: self.seconds(),
            beats: self.beats.clone(),
            outline: self.outline.to_vec(),
        }
    }

    pub fn seconds(&self) -> f64 {
        self.frames.len() as f64 / SAMPLE_RATE as f64
    }
}

/// Loudness from 0 to 255, `rate` times a second.
pub fn outline(frames: &[Frame], rate: usize) -> Vec<u8> {
    frames
        .chunks(SAMPLE_RATE as usize / rate)
        .map(|c| {
            let power = c.iter().map(|f| f[0] * f[0] + f[1] * f[1]).sum::<f32>();
            ((power / (2 * c.len()) as f32).sqrt() * 2.5 * 255.0).min(255.0) as u8
        })
        .collect()
}

fn title_of(path: &Path) -> String {
    path.file_stem().map_or_else(String::new, |s| s.to_string_lossy().into_owned())
}

fn turn(frames: &mut [Frame], gain: f32) {
    frames.as_flattened_mut().iter_mut().for_each(|s| *s *= gain);
}

/// How much to turn it up or down to reach the usual loudness. Nothing says how loud it is if it's silent or very short.
pub fn to_usual(frames: &[Frame]) -> Result<Option<f32>> {
    let mut meter = ebur128::EbuR128::new(2, SAMPLE_RATE, ebur128::Mode::I)?;
    meter.add_frames_f32(frames.as_flattened())?;
    let loudness = meter.loudness_global()?;
    Ok(loudness.is_finite().then(|| 10f64.powf((TARGET_LUFS - loudness) / 20.0) as f32))
}

/// The same, without making the loudest part of it distort.
fn level(frames: &[Frame]) -> Result<f32> {
    let Some(gain) = to_usual(frames)? else { bail!("This file is silent") };
    let peak = frames.as_flattened().iter().fold(1e-6f32, |m, s| m.max(s.abs()));
    Ok(gain.min(0.98 / peak))
}

/// Start and end of the part that is within 12 dB of the song's usual level.
fn playing_range(frames: &[Frame]) -> (f64, f64) {
    let size = SAMPLE_RATE as usize / 2;
    let level: Vec<f32> = frames
        .chunks(size)
        .map(|c| c.iter().map(|f| f[0] * f[0] + f[1] * f[1]).sum::<f32>() / c.len() as f32)
        .collect();
    let mut sorted = level.clone();
    sorted.sort_by(f32::total_cmp);
    let floor = sorted[sorted.len() * 6 / 10] / 16.0;
    let first = level.iter().position(|l| *l > floor).unwrap_or(0);
    let last = level.iter().rposition(|l| *l > floor).unwrap_or(level.len() - 1);
    let seconds = |chunk: usize| (chunk * size).min(frames.len()) as f64 / SAMPLE_RATE as f64;
    (seconds(first), seconds(last + 1))
}
