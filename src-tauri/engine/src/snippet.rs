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
pub const EASE: f64 = 0.003;
/// The end of one that goes round takes this long to go over to its start.
const JOIN: f64 = 0.005;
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
    /// All of a sound as it is.
    pub fn whole(seconds: f64) -> Self {
        Self { from: 0.0, to: seconds, reverse: false, speed: 1.0, fade: 0.0 }
    }

    /// Where a moment ends up in the finished sample, in seconds.
    pub fn place(&self, time: f64) -> f64 {
        (if self.reverse { self.to - time } else { time - self.from }) / self.speed
    }

    /// The other way round: the moment that's this far into the finished sample.
    pub fn back(&self, at: f64) -> f64 {
        if self.reverse { self.to - at * self.speed } else { self.from + at * self.speed }
    }
}

/// Makes the finished sample. With `looped`, its end runs into its start without a gap, unless
/// it's meant to fade.
pub fn cut(sound: &[Small], edit: &Edit, looped: bool) -> Vec<Small> {
    eased(sound, edit, looped, EASE)
}

/// The same, with at least this many seconds of fade at each end. A sound that goes round has none.
pub fn eased(sound: &[Small], edit: &Edit, looped: bool, least: f64) -> Vec<Small> {
    let at = |seconds: f64| ((seconds.max(0.0) * RATE).round() as usize).min(sound.len());
    let (from, to) = (at(edit.from).min(at(edit.to)), at(edit.to));
    if from == to {
        return Vec::new();
    }
    let speed = edit.speed.clamp(0.1, 10.0);
    let speed = if (speed - 1.0).abs() > 0.001 { speed } else { 1.0 };
    let len = ((to - from) as f64 / speed).round() as usize;
    let looped = looped && edit.fade <= EASE;
    // What comes just before the start is made too, for the end to go over to.
    let lead = if looped { ((JOIN * RATE) as usize).min(len / 2) } else { 0 };
    let last = sound.len() as i64 - 1;
    let frame = |i: i64| {
        if !looped && !(0..(to - from) as i64).contains(&i) {
            return [0.0; 2];
        }
        let i = if edit.reverse { to as i64 - 1 - i } else { from as i64 + i };
        // Past either end is the same sound turned round, which joins on without a jump.
        full(sound[(if i < 0 { -i } else if i > last { 2 * last - i } else { i }).clamp(0, last) as usize])
    };
    let mut frames: Vec<Frame> = if speed == 1.0 {
        (-(lead as i64)..len as i64).map(frame).collect()
    } else {
        dsp::stretch(|from, len| (from..from + len as i64).map(frame).collect(), |t| (t - lead as f64 / RATE) * speed, lead + len)
    };
    if looped {
        for i in 0..lead {
            let (before, over) = (frames[i], (i + 1) as f32 / lead as f32);
            let end = &mut frames[len + i];
            *end = std::array::from_fn(|side| end[side] + (before[side] - end[side]) * over);
        }
        frames.drain(..lead);
    } else {
        let fade = edit.fade.max(least);
        if fade > 0.0 {
            ease(&mut frames, fade);
        }
    }
    frames.into_iter().map(small).collect()
}

/// Makes a part of a sound, in frames, faster or slower, and does nothing to its ends.
pub fn paced(sound: &[Small], (from, to): (usize, usize), speed: f64) -> Vec<Small> {
    let part = &sound[from..to];
    let frame = |i: i64| usize::try_from(i).ok().and_then(|i| part.get(i)).map_or([0.0; 2], |s| full(*s));
    let len = (part.len() as f64 / speed).round() as usize;
    let frames = dsp::stretch(|from, len| (from..from + len as i64).map(frame).collect(), |t| t * speed, len);
    frames.into_iter().map(small).collect()
}

/// Fades in and out over so many seconds.
fn ease(frames: &mut [Frame], seconds: f64) {
    let len = frames.len();
    let ease = ((seconds * RATE) as usize).min(len / 2).max(1);
    for i in 0..ease.min(len) {
        let level = i as f32 / ease as f32;
        for at in [i, len - 1 - i] {
            frames[at] = frames[at].map(|s| s * level);
        }
    }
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
    wav(16, sound.len(), sound.iter().flatten().flat_map(|s| s.to_le_bytes()), beats)
}

/// The same in 24 bits, which keeps quiet parts cleaner.
pub fn to_deep_wav(sound: &[Frame], beats: &[f64]) -> Vec<u8> {
    let number = |s: &f32| ((f64::from(*s) * 8_388_608.0).round() as i32).clamp(-8_388_608, 8_388_607);
    wav(24, sound.len(), sound.iter().flatten().flat_map(|s| number(s).to_le_bytes().into_iter().take(3)), beats)
}

fn wav(bits: u16, frames: usize, sound: impl Iterator<Item = u8>, beats: &[f64]) -> Vec<u8> {
    let each = usize::from(bits / 8) * 2;
    let cues = if beats.is_empty() { 0 } else { 12 + beats.len() * 24 };
    let data = frames * each;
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
    number(&mut file, SAMPLE_RATE as usize * each);
    for n in [each as u16, bits] {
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
    file.extend(sound);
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
        let same = cut(&sound, &Edit { from: 0.5, to: 1.5, ..EDIT }, false);
        assert_eq!(same.len(), 44_100);
        assert_eq!(same[500..43_000], sound[22_550..65_050], "the middle isn't touched");
        assert_eq!((same[0], same[44_099]), ([0, 0], [0, 0]), "the ends are silent, so they can't click");
        let back = cut(&sound, &Edit { from: 0.5, to: 1.5, reverse: true, ..EDIT }, false);
        assert!(back.iter().rev().eq(&same));
        assert!(cut(&sound, &Edit { from: 5.0, to: 9.0, ..EDIT }, false).is_empty());
        assert!(cut(&sound, &Edit { from: 1.0, to: 0.5, ..EDIT }, false).is_empty());
    }

    #[test]
    fn speed_changes_the_length_and_not_the_note() {
        let sound = tone(2.0);
        for speed in [0.5, 0.8, 1.25, 2.0] {
            let new = cut(&sound, &Edit { to: 2.0, speed, ..EDIT }, false);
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
        let faded = cut(&steady, &Edit { to: 2.0, fade: 0.5, ..EDIT }, false);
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
    fn one_that_goes_round_joins_without_a_jump() {
        let sound: Vec<Small> = (0..88_200).map(|i| [((i as f64 * 150.0 / RATE * std::f64::consts::TAU).sin() * 20_000.0) as i16; 2]).collect();
        for (from, reverse, speed) in [(0.5, false, 1.0), (0.0, false, 1.0), (0.5, true, 1.0), (0.5, false, 0.8), (0.5, true, 1.3)] {
            // It ends at another point of the wave than it starts at.
            let edit = Edit { from, to: 1.2033, reverse, speed, ..EDIT };
            let once = cut(&sound, &edit, true);
            assert_eq!(once.len(), cut(&sound, &edit, false).len());
            let round = [&once[..], &once[..]].concat();
            let jump = round.windows(2).map(|w| (w[1][0] as i32 - w[0][0] as i32).abs()).max().unwrap();
            assert!(jump < 1_100, "a jump of {jump} from {from}, {reverse}, {speed}");
            let join = &round[once.len() - 200..once.len() + 200];
            assert!(power(join) > 5_000.0, "there's no gap at the join");
        }
        let edit = Edit { to: 2.0, fade: 0.5, ..EDIT };
        assert!(cut(&sound, &edit, true) == cut(&sound, &edit, false), "a fade is still a fade");
    }

    #[test]
    fn a_moment_can_be_found_again() {
        for edit in [Edit { from: 1.0, to: 3.0, speed: 0.8, ..EDIT }, Edit { from: 1.0, to: 3.0, reverse: true, speed: 1.5, ..EDIT }] {
            assert!((edit.back(edit.place(2.2)) - 2.2).abs() < 1e-9);
        }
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
