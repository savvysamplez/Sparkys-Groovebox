//! A loaded song, ready to play and mix.

use std::path::Path;

use anyhow::{bail, Result};

use crate::{
    analyse::{Analyser, Beats},
    decode, Frame, SAMPLE_RATE,
};

/// Songs are levelled to this loudness so one isn't louder than the next.
const TARGET_LUFS: f64 = -14.0;

pub struct Song {
    pub title: String,
    pub frames: Vec<Frame>,
    /// `None` when no steady beat was found.
    pub beats: Option<Beats>,
    /// Where the song is really playing, in seconds, leaving out silence and fade-outs.
    pub starts: f64,
    pub ends: f64,
}

impl Song {
    pub fn load(path: &Path, analyser: &mut Analyser) -> Result<Song> {
        let title = path.file_stem().map_or_else(String::new, |s| s.to_string_lossy().into_owned());
        Song::from_frames(title, decode::load(path)?, analyser)
    }

    pub fn from_frames(title: String, mut frames: Vec<Frame>, analyser: &mut Analyser) -> Result<Song> {
        if frames.len() < SAMPLE_RATE as usize * 10 {
            bail!("This song is too short to mix. Pick one longer than 10 seconds");
        }
        level(&mut frames)?;
        let (starts, ends) = playing_range(&frames);
        let beats = analyser.beats(&frames)?;
        Ok(Song { title, frames, beats, starts, ends })
    }

    pub fn seconds(&self) -> f64 {
        self.frames.len() as f64 / SAMPLE_RATE as f64
    }

    /// Peak heights from 0 to 1, for drawing the waveform.
    pub fn waveform(&self, bars: usize) -> Vec<f32> {
        let size = self.frames.len().div_ceil(bars).max(1);
        self.frames
            .chunks(size)
            .map(|c| {
                let power = c.iter().map(|f| f[0] * f[0] + f[1] * f[1]).sum::<f32>();
                (power / (2 * c.len()) as f32).sqrt() * 2.5
            })
            .map(|h| h.min(1.0))
            .collect()
    }
}

fn level(frames: &mut [Frame]) -> Result<()> {
    let mut meter = ebur128::EbuR128::new(2, SAMPLE_RATE, ebur128::Mode::I)?;
    meter.add_frames_f32(frames.as_flattened())?;
    let loudness = meter.loudness_global()?;
    if !loudness.is_finite() {
        bail!("This file is silent");
    }
    let peak = frames.as_flattened().iter().fold(1e-6f32, |m, s| m.max(s.abs()));
    let gain = (10f64.powf((TARGET_LUFS - loudness) / 20.0) as f32).min(0.98 / peak);
    frames.as_flattened_mut().iter_mut().for_each(|s| *s *= gain);
    Ok(())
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
