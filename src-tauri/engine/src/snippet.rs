//! Cutting out a sample and changing it, and reading and writing its file.

use std::{fs, path::Path};

use anyhow::{ensure, Context, Result};
use serde::Deserialize;

use crate::{
    decode, dsp,
    grab::{full, small, Small, LONGEST},
    Frame, SAMPLE_RATE,
};

const RATE: f64 = SAMPLE_RATE as f64;
/// Every cut is eased over this long, as a sudden one clicks.
const EASE: f64 = 0.003;
/// The shortest sample worth having, in seconds.
pub const SHORTEST: f64 = 0.02;

/// What to do to a sound. Times are in seconds.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Edit {
    /// The part to keep.
    pub from: f64,
    pub to: f64,
    pub reverse: bool,
    /// 2 is twice as fast. The notes stay the same.
    pub speed: f64,
    /// How long it takes to fade in and to fade out.
    pub fade: f64,
}

impl Edit {
    /// Where a moment ends up in the finished sample, in seconds.
    fn place(&self, time: f64) -> f64 {
        (if self.reverse { self.to - time } else { time - self.from }) / self.speed
    }
}

/// Makes the finished sample.
pub fn cut(sound: &[Small], edit: &Edit) -> Vec<Small> {
    let at = |seconds: f64| ((seconds.max(0.0) * RATE).round() as usize).min(sound.len());
    let part = &sound[at(edit.from).min(at(edit.to))..at(edit.to)];
    let mut frames: Vec<Frame> = part.iter().copied().map(full).collect();
    if edit.reverse {
        frames.reverse();
    }
    let speed = edit.speed.clamp(0.25, 4.0);
    if (speed - 1.0).abs() > 0.001 {
        let source = |from: i64, len: usize| {
            (from..from + len as i64).map(|i| usize::try_from(i).ok().and_then(|i| frames.get(i)).copied().unwrap_or_default()).collect()
        };
        let len = (frames.len() as f64 / speed).round() as usize;
        frames = dsp::stretch(source, |t| t * speed, len);
    }
    let len = frames.len();
    let ease = ((edit.fade.max(EASE) * RATE) as usize).min(len / 2).max(1);
    for i in 0..ease.min(len) {
        let level = i as f32 / ease as f32;
        for at in [i, len - 1 - i] {
            frames[at] = frames[at].map(|s| s * level);
        }
    }
    frames.into_iter().map(small).collect()
}

/// Turns a finished sample up or down, without letting it distort.
pub fn turn(sound: &mut [Small], gain: f32) {
    if gain == 1.0 {
        return;
    }
    let mut frames: Vec<Frame> = sound.iter().map(|s| full(*s).map(|s| s * gain)).collect();
    dsp::limit(&mut frames, 0.98);
    sound.iter_mut().zip(frames).for_each(|(s, f)| *s = small(f));
}

/// The beats that are left after a change, on the finished sample's own clock.
pub fn beats_left(beats: &[f64], edit: &Edit) -> Vec<f64> {
    let last = (edit.to - edit.from) / edit.speed - 0.01;
    let mut left: Vec<f64> = beats.iter().map(|b| edit.place(*b)).filter(|b| (-0.01..last).contains(b)).map(|b| b.max(0.0)).collect();
    left.sort_by(f64::total_cmp);
    left
}

/// The lowest and highest each part of a sound goes, as bytes where 128 is silence, for
/// drawing `count` columns from one time to another.
pub fn outline(sound: &[Small], from: f64, to: f64, count: usize) -> Vec<u8> {
    let byte = |s: i32| (s.div_euclid(256) + 128) as u8;
    let step = (to - from) * RATE / count as f64;
    (0..count)
        .flat_map(|i| {
            let start = ((from * RATE + i as f64 * step).max(0.0) as usize).min(sound.len());
            let end = ((from * RATE + (i + 1) as f64 * step).max(0.0) as usize).clamp(start, sound.len()).max(start + 1);
            let part = sound.get(start..end.min(sound.len())).unwrap_or_default();
            let low = part.iter().map(|f| f[0].min(f[1])).min().unwrap_or(0);
            let high = part.iter().map(|f| f[0].max(f[1])).max().unwrap_or(0);
            [byte(low as i32), byte(high as i32)]
        })
        .collect()
}

/// A WAV file. The beats go in as cue points, which other programs can show too.
pub fn to_wav(sound: &[Small], beats: &[f64]) -> Vec<u8> {
    let cues = if beats.is_empty() { 0 } else { 12 + beats.len() * 24 };
    let data = sound.len() * 4;
    let mut file = Vec::with_capacity(44 + cues + data);
    let number = |file: &mut Vec<u8>, n: usize| file.extend((n as u32).to_le_bytes());
    file.extend(b"RIFF");
    number(&mut file, 36 + cues + data);
    file.extend(b"WAVEfmt ");
    number(&mut file, 16);
    for n in [1u16, 2] {
        file.extend(n.to_le_bytes()); // plain samples, in stereo
    }
    number(&mut file, SAMPLE_RATE as usize);
    number(&mut file, SAMPLE_RATE as usize * 4);
    for n in [4u16, 16] {
        file.extend(n.to_le_bytes());
    }
    if cues > 0 {
        file.extend(b"cue ");
        number(&mut file, cues - 8);
        number(&mut file, beats.len());
        for (i, beat) in beats.iter().enumerate() {
            let at = (beat * RATE).round() as usize;
            number(&mut file, i + 1);
            number(&mut file, at);
            file.extend(b"data");
            number(&mut file, 0);
            number(&mut file, 0);
            number(&mut file, at);
        }
    }
    file.extend(b"data");
    number(&mut file, data);
    file.extend(sound.iter().flatten().flat_map(|s| s.to_le_bytes()));
    file
}

/// The beats saved in a WAV file, if it has any.
fn beats_in(file: &[u8]) -> Vec<f64> {
    let number = |at: usize| file.get(at..at + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    let mut at = 12;
    let mut rate = RATE;
    while let (Some(name), Some(size)) = (file.get(at..at + 4), number(at + 4)) {
        match name {
            b"fmt " => rate = number(at + 12).filter(|r| *r > 0).unwrap_or(SAMPLE_RATE as usize) as f64,
            b"cue " => {
                let count = number(at + 8).unwrap_or(0).min(size / 24);
                return (0..count).filter_map(|i| Some(number(at + 12 + i * 24 + 20)? as f64 / rate)).collect();
            }
            _ => {}
        }
        at += 8 + size + size % 2;
    }
    Vec::new()
}

/// Reads a sample from any kind of sound file, with its beats if they were saved in it.
pub fn read(path: &Path) -> Result<(Vec<Small>, Vec<f64>)> {
    let frames = decode::load(path)?;
    let seconds = frames.len() as f64 / RATE;
    ensure!(seconds <= LONGEST as f64 + 1.0, "It's longer than {} minutes, which is too long for a sample", LONGEST / 60);
    ensure!(seconds >= SHORTEST, "There's nothing in it");
    let wav = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("wav"));
    let mut beats = if wav { beats_in(&fs::read(path).context("The file couldn't be opened")?) } else { Vec::new() };
    beats.retain(|b| *b < seconds);
    beats.sort_by(f64::total_cmp);
    Ok((frames.into_iter().map(small).collect(), beats))
}

#[cfg(test)]
mod tests {
    use super::*;

    const EDIT: Edit = Edit { from: 0.0, to: 1.0, reverse: false, speed: 1.0, fade: 0.0 };

    /// A tone that rises in loudness, so its direction shows.
    fn tone(seconds: f64) -> Vec<Small> {
        let len = (seconds * RATE) as usize;
        (0..len)
            .map(|i| {
                let s = ((i as f64 * 440.0 / RATE * std::f64::consts::TAU).sin() * 20_000.0 * i as f64 / len as f64) as i16;
                [s, -s]
            })
            .collect()
    }

    fn power(sound: &[Small]) -> f64 {
        (sound.iter().map(|s| (s[0] as f64).powi(2)).sum::<f64>() / sound.len() as f64).sqrt()
    }

    fn crossings(sound: &[Small]) -> usize {
        sound.windows(2).filter(|w| (w[0][0] < 0) != (w[1][0] < 0)).count()
    }

    #[test]
    fn a_part_is_cut_out_and_turned_round() {
        let sound = tone(2.0);
        let same = cut(&sound, &Edit { from: 0.5, to: 1.5, ..EDIT });
        assert_eq!(same.len(), 44_100);
        assert_eq!(same[500..43_000], sound[22_550..65_050], "the middle isn't touched");
        assert_eq!((same[0], same[44_099]), ([0, 0], [0, 0]), "the ends are silent, so they can't click");
        let back = cut(&sound, &Edit { from: 0.5, to: 1.5, reverse: true, ..EDIT });
        assert!(back.iter().rev().eq(&same));
        assert!(cut(&sound, &Edit { from: 5.0, to: 9.0, ..EDIT }).is_empty());
        assert!(cut(&sound, &Edit { from: 1.0, to: 0.5, ..EDIT }).is_empty());
    }

    #[test]
    fn speed_changes_the_length_and_not_the_note() {
        let sound = tone(2.0);
        for speed in [0.5, 0.8, 1.25, 2.0] {
            let new = cut(&sound, &Edit { to: 2.0, speed, ..EDIT });
            assert!((new.len() as f64 * speed / 88_200.0 - 1.0).abs() < 0.001);
            let middle = &new[new.len() / 4..new.len() * 3 / 4];
            let hz = crossings(middle) as f64 / 2.0 / (middle.len() as f64 / RATE);
            assert!((hz / 440.0 - 1.0).abs() < 0.02, "{hz} Hz at {speed}");
            assert!((power(middle) / power(&sound[22_050..66_150]) - 1.0).abs() < 0.15);
        }
    }

    #[test]
    fn fades_and_volume() {
        let steady: Vec<Small> = (0..88_200).map(|i| if i % 100 < 50 { [10_000, 10_000] } else { [-10_000, -10_000] }).collect();
        let faded = cut(&steady, &Edit { to: 2.0, fade: 0.5, ..EDIT });
        let level = |at: f64| faded[(at * RATE) as usize][0].abs() as f64 / 10_000.0;
        for (at, want) in [(0.1, 0.2), (0.25, 0.5), (1.0, 1.0), (1.75, 0.5), (1.9, 0.2)] {
            assert!((level(at) - want).abs() < 0.01, "{} at {at}", level(at));
        }
        let mut loud = steady.clone();
        turn(&mut loud, 5.0);
        assert!(loud.iter().all(|s| s[0].abs() <= 32_114) && power(&loud) > 25_000.0);
        turn(&mut loud, 0.1);
        assert!(power(&loud) < 3_300.0);
    }

    #[test]
    fn beats_follow_every_change() {
        let beats = [0.5, 1.0, 1.5, 2.0, 2.5];
        let edit = Edit { from: 1.0, to: 2.0, ..EDIT };
        assert_eq!(beats_left(&beats, &edit), [0.0, 0.5]);
        assert_eq!(beats_left(&beats, &Edit { speed: 2.0, ..edit }), [0.0, 0.25]);
        assert_eq!(beats_left(&beats, &Edit { from: 0.9, to: 1.6, reverse: true, ..edit }).len(), 2);
        assert_eq!(beats_left(&beats, &Edit { reverse: true, ..edit }), [0.0, 0.5]);
    }

    #[test]
    fn files_come_back_the_same() {
        let sound = tone(0.7);
        let path = std::env::temp_dir().join(format!("groovebox-snippet-{}.wav", std::process::id()));
        for beats in [vec![], vec![0.0, 0.25, 0.5]] {
            fs::write(&path, to_wav(&sound, &beats)).unwrap();
            let (back, found) = read(&path).unwrap();
            assert!(back == sound);
            assert_eq!(found.len(), beats.len());
            assert!(found.iter().zip(&beats).all(|(a, b)| (a - b).abs() < 0.0001));
            assert_eq!(hound::WavReader::open(&path).unwrap().duration() as usize, sound.len(), "other programs can read it");
        }
        fs::write(&path, b"RIFF....WAVEcue \xff\xff\xff\xff\xff\xff\xff\xff").unwrap();
        assert!(read(&path).is_err() && beats_in(&fs::read(&path).unwrap()).is_empty());
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn the_outline_shows_every_peak_at_any_zoom() {
        let mut sound = vec![[0, 0]; 44_100];
        sound[30_000] = [32_767, 32_767];
        sound[30_001] = [-32_768, -32_768];
        for count in [10, 300, 2000] {
            let all = outline(&sound, 0.0, 1.0, count);
            assert_eq!(all.len(), count * 2);
            assert_eq!((*all.iter().min().unwrap(), *all.iter().max().unwrap()), (0, 255));
        }
        assert!(outline(&sound, 0.0, 0.5, 100).iter().all(|b| *b == 128));
        assert_eq!(outline(&sound, 0.9, 3.0, 50).len(), 100, "past the end is silence");
    }
}
