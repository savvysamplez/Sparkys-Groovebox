//! Finds the drum hits in a sound, for cutting it up.

use std::f32::consts::TAU;

use crate::{
    grab::{full, Small},
    SAMPLE_RATE,
};

/// How many frames are looked at together, which is about 3 ms.
const STEP: usize = 128;
/// How much of the start is left out when looking for the clearest hit, in steps.
const START: usize = 21;
/// Where the low, middle and high parts of the sound meet.
const MEET: [f32; 2] = [180.0, 3_500.0];
/// The least that a hit stands out from what came before, and from the clearest one.
const CLEAR: f32 = 1.0;
const SHARE: f32 = 0.18;

/// How to choose where to cut.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct How {
    /// How far a hit has to stand out, where 1 is usual and less finds quieter ones.
    pub least: f32,
    /// The closest that two cuts can be, in seconds.
    pub apart: f64,
    /// How long before the hit to cut, so that none of it is lost.
    pub lead: f64,
}

impl Default for How {
    fn default() -> Self {
        Self { least: 1.0, apart: 0.06, lead: 0.002 }
    }
}

/// How loud the low, middle and high parts are in each step.
fn loudness(sound: &[Small]) -> Vec<[f32; 3]> {
    let follow = MEET.map(|hz| 1.0 - (-TAU * hz / SAMPLE_RATE as f32).exp());
    let mut under = [[0.0f32; 2]; 2];
    let (steps, _) = sound.as_chunks::<STEP>();
    steps
        .iter()
        .map(|step| {
            let mut sum = [0.0; 3];
            for frame in step {
                let frame = full(*frame);
                for side in 0..2 {
                    for (under, follow) in under.iter_mut().zip(follow) {
                        under[side] += (frame[side] - under[side]) * follow;
                    }
                    let [low, middle] = [under[0][side], under[1][side]];
                    for (sum, part) in sum.iter_mut().zip([low, middle - low, frame[side] - middle]) {
                        *sum += part * part;
                    }
                }
            }
            sum.map(|s| s / STEP as f32)
        })
        .collect()
}

/// How much louder each step is than what came just before it.
fn rises(loud: &[[f32; 3]]) -> Vec<f32> {
    let most: [f32; 3] = std::array::from_fn(|i| loud.iter().map(|l| l[i]).fold(0.0, f32::max));
    let all = most.iter().copied().fold(0.0, f32::max);
    // A part of the sound with next to nothing in it doesn't count for as much as the others.
    let scale = most.map(|m| 1_000.0 / m.max(all * 0.02).max(1e-7));
    let average = |from: usize, to: usize, i: usize| {
        let part = &loud[from.min(loud.len())..to.min(loud.len())];
        part.iter().map(|l| l[i]).sum::<f32>() / part.len().max(1) as f32
    };
    (0..loud.len())
        .map(|at| {
            (0..3)
                .map(|i| {
                    let now = average(at, at + 3, i) * scale[i];
                    let before = average(at.saturating_sub(6), at, i) * scale[i];
                    ((1.0 + now) / (1.0 + before)).ln().max(0.0)
                })
                .sum()
        })
        .collect()
}

/// So many frames before the hit that's somewhere near `around`.
fn start_of(sound: &[Small], around: usize, lead: usize) -> usize {
    const FINE: usize = 16;
    let from = around.saturating_sub(STEP * 2);
    let part = &sound[from..(around + STEP * 4).min(sound.len())];
    let peaks: Vec<f32> = part.chunks(FINE).map(|c| c.iter().flat_map(|f| full(*f)).fold(0.0, |a: f32, s| a.max(s.abs()))).collect();
    let before = peaks.iter().take(STEP / FINE).copied().fold(0.0, f32::max);
    let most = peaks.iter().copied().fold(0.0, f32::max);
    // A quiet hit under a louder sound doesn't show here, so the step it's in has to do.
    let first = if most > before * 1.2 { peaks.iter().position(|p| *p > before + (most - before) * 0.15) } else { None };
    first.map_or(around, |i| from + i * FINE).saturating_sub(lead)
}

/// Where to cut, in frames: just before each hit, leaving out the weakest if there are more than
/// `most`. One right at the start isn't given, as there's nothing before it to cut off.
pub fn hits(sound: &[Small], most: usize, how: &How) -> Vec<usize> {
    let frames = |seconds: f64| (seconds.clamp(0.0, 10.0) * SAMPLE_RATE as f64).round() as usize;
    let (lead, apart) = (frames(how.lead), (frames(how.apart) + STEP / 2) / STEP);
    let apart = apart.max(1);
    let rises = rises(&loudness(sound));
    let clearest = rises.iter().skip(START).copied().fold(0.0, f32::max);
    let least = CLEAR.max(clearest * SHARE) * how.least.max(0.01);
    let mut found: Vec<usize> = (apart..rises.len())
        .filter(|at| {
            let near = &rises[at.saturating_sub(4)..(at + 5).min(rises.len())];
            rises[*at] >= least && near.iter().all(|r| *r <= rises[*at])
        })
        .collect();
    found.sort_by(|a, b| rises[*b].total_cmp(&rises[*a]));
    let mut kept: Vec<usize> = Vec::new();
    for at in found {
        if kept.len() < most && kept.iter().all(|k| k.abs_diff(at) >= apart) {
            kept.push(at);
        }
    }
    let mut cuts: Vec<usize> = kept.into_iter().map(|at| start_of(sound, at * STEP, lead)).filter(|at| at + apart * STEP < sound.len()).collect();
    cuts.sort_unstable();
    cuts.dedup();
    cuts
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = SAMPLE_RATE as f32;
    const USUAL: How = How { least: 1.0, apart: 0.06, lead: 0.002 };

    /// Kicks, snares and hats at these times, over a quiet held note.
    fn drums(seconds: f32, hits: &[(f32, char)]) -> Vec<Small> {
        let mut noise = 0x1234_5678u32;
        (0..(seconds * RATE) as usize)
            .map(|i| {
                noise ^= noise << 13;
                noise ^= noise >> 17;
                noise ^= noise << 5;
                let (t, n) = (i as f32 / RATE, noise as f32 / u32::MAX as f32 * 2.0 - 1.0);
                let mut s = 0.03 * (TAU * 220.0 * t).sin();
                for (at, kind) in hits {
                    let x = t - at;
                    if x >= 0.0 {
                        s += match kind {
                            'k' => 0.7 * (TAU * 55.0 * x).sin() * (-x * 12.0).exp() + 0.2 * n * (-x * 400.0).exp(),
                            's' => 0.5 * n * (-x * 22.0).exp(),
                            _ => 0.12 * n * (-x * 80.0).exp(),
                        };
                    }
                }
                [(s.clamp(-1.0, 1.0) * 32_000.0) as i16; 2]
            })
            .collect()
    }

    #[test]
    fn it_cuts_just_before_every_hit() {
        // They aren't evenly spaced, as in a real break.
        let beat = [(0.0, 'k'), (0.21, 'h'), (0.43, 's'), (0.66, 'h'), (0.74, 'k'), (1.08, 'k'), (1.29, 's'), (1.52, 'h'), (1.71, 'k')];
        let cuts = hits(&drums(2.0, &beat), 15, &USUAL);
        assert_eq!(cuts.len(), beat.len() - 1, "{:?}", cuts.iter().map(|c| *c as f32 / RATE).collect::<Vec<_>>());
        for (cut, (at, kind)) in cuts.iter().zip(&beat[1..]) {
            let early = at - *cut as f32 / RATE;
            assert!((0.0..0.012).contains(&early), "{kind} at {at} was cut {early} early");
        }
    }

    #[test]
    fn the_clearest_ones_are_kept_when_there_are_too_many() {
        let beat = [(0.0, 'k'), (0.25, 'h'), (0.5, 's'), (0.75, 'h'), (1.0, 'k'), (1.25, 'h'), (1.5, 's'), (1.75, 'h')];
        let cuts = hits(&drums(2.0, &beat), 3, &USUAL);
        assert_eq!(cuts.len(), 3);
        assert!(cuts.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn a_sound_with_no_hits_has_no_cuts() {
        assert!(hits(&drums(2.0, &[]), 15, &USUAL).is_empty());
        assert!(hits(&vec![[0; 2]; 88_200], 15, &USUAL).is_empty());
        assert!(hits(&[], 15, &USUAL).is_empty() && hits(&[[5; 2]; 100], 15, &USUAL).is_empty());
    }

    #[test]
    fn how_it_cuts_can_be_changed() {
        assert_eq!(USUAL, How::default());
        let beat = [(0.5, 'k'), (0.75, 'h'), (1.0, 's'), (1.25, 'h'), (1.5, 'k'), (1.6, 'h')];
        let sound = drums(2.0, &beat);
        let cuts = |how: How| hits(&sound, 15, &how);
        let usual = cuts(USUAL);
        // Less keen leaves out the quiet hats, and keener loses nothing.
        let loud = cuts(How { least: 3.5, ..USUAL });
        assert!(loud.len() < usual.len() && !loud.is_empty(), "{loud:?} {usual:?}");
        assert!(cuts(How { least: 0.25, ..USUAL }).len() >= usual.len());
        // Further apart, the one that's close behind another goes.
        let far = cuts(How { apart: 0.25, ..USUAL });
        assert!(far.len() < usual.len() && far.windows(2).all(|w| w[1] - w[0] > 9_000), "{far:?}");
        // The same cuts, only sooner.
        let early = cuts(How { lead: 0.01, ..USUAL });
        assert!(early.len() == usual.len() && early.iter().zip(&usual).all(|(a, b)| b - a == 353), "{early:?} {usual:?}");
    }
}
