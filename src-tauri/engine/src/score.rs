//! Plays samples laid out along a line, for the studio. The sound card's thread runs `Player`,
//! so nothing here may wait, or be the last to let go of a score, as freeing one takes time.

use std::sync::Arc;

use crate::{grab::full, pads::Sample, Frame, SAMPLE_RATE};

pub const TRACKS: usize = 8;
/// The longest a score can be, in seconds.
pub const LONGEST: usize = 300;
const RATE: usize = SAMPLE_RATE as usize;
/// Starting, stopping, changing and cutting a sample short take 3 ms, so they don't click.
const EASE: f32 = 1.0 / (0.003 * SAMPLE_RATE as f32);

/// A sample on a track. Times are in frames.
pub struct Clip {
    pub sound: Sample,
    pub track: usize,
    pub at: usize,
    /// How long it goes on, which may be less than the sample, or many times round.
    pub len: usize,
    /// It starts again this often.
    pub every: usize,
}

pub struct Score {
    clips: Vec<Clip>,
    /// The clips that can be heard in each second, so only those have to be looked at.
    seconds: Vec<Vec<u16>>,
    len: usize,
    /// How long a beat is, so the place can be kept when the tempo changes.
    beat: f64,
    levels: [f32; TRACKS],
    looped: bool,
}

impl Score {
    pub fn new(mut clips: Vec<Clip>, len: usize, beat: f64, levels: [f32; TRACKS], looped: bool) -> Self {
        let len = len.clamp(1, LONGEST * RATE);
        clips.retain(|c| c.track < TRACKS && c.at < len && c.len > 0 && !c.sound.is_empty());
        clips.truncate(u16::MAX as usize);
        let mut seconds = vec![Vec::new(); len.div_ceil(RATE)];
        for (i, clip) in clips.iter_mut().enumerate() {
            clip.every = clip.every.max(1);
            clip.len = clip.len.min(len - clip.at);
            seconds[clip.at / RATE..=(clip.at + clip.len - 1) / RATE].iter_mut().for_each(|s| s.push(i as u16));
        }
        Self { clips, seconds, len, beat: beat.max(1.0), levels, looped }
    }

    pub fn is_empty(&self) -> bool {
        self.clips.is_empty()
    }

    fn frame(&self, at: usize, levels: &[f32; TRACKS]) -> Frame {
        let mut sum = [0.0; 2];
        for i in self.seconds.get(at / RATE).into_iter().flatten() {
            let clip = &self.clips[*i as usize];
            let Some(into) = at.checked_sub(clip.at).filter(|i| *i < clip.len) else { continue };
            let place = into % clip.every;
            let Some(sound) = clip.sound.get(place) else { continue };
            // The sample's own end is eased already, but this may come before it.
            let left = (clip.len - into).min(clip.every - place);
            let level = levels[clip.track] * (left as f32 * EASE).min(1.0);
            let [l, r] = full(*sound);
            sum = [sum[0] + l * level, sum[1] + r * level];
        }
        sum
    }

    /// All of it at once, to be saved. It can be too loud, so it needs limiting.
    pub fn render(&self) -> Vec<Frame> {
        (0..self.len).map(|at| self.frame(at, &self.levels)).collect()
    }
}

pub enum Turn {
    /// Changes the score, and carries on from the same beat if it's playing. The caller has to
    /// keep a copy of the `Arc`.
    Load(Arc<Score>),
    Play { at: usize },
    Stop,
}

#[derive(Default)]
pub struct Player {
    score: Option<Arc<Score>>,
    /// The score before, and its place, while the sound goes over to the new one.
    old: Option<(Arc<Score>, usize)>,
    /// How far that has got, from 0 to 1.
    over: f32,
    levels: [f32; TRACKS],
    on: bool,
    at: usize,
    /// Where to go once it's quiet.
    jump: Option<usize>,
    ease: f32,
}

impl Player {
    pub fn obey(&mut self, turn: Turn) {
        match turn {
            Turn::Load(score) => {
                let old = self.score.replace(score.clone());
                if let Some(old) = old.filter(|_| self.active()) {
                    let at = (self.at as f64 * score.beat / old.beat).round() as usize;
                    self.old = Some((old, self.at));
                    self.over = 0.0;
                    self.at = if at < score.len { at } else { at % score.len };
                }
            }
            Turn::Play { at } => {
                self.on = true;
                self.jump = Some(at);
            }
            Turn::Stop => (self.on, self.jump) = (false, None),
        }
    }

    pub fn active(&self) -> bool {
        self.on || self.ease > 0.0
    }

    /// The frame it's at plus 1, or 0 when it's quiet.
    pub fn place(&self) -> u32 {
        if self.on { self.jump.unwrap_or(self.at) as u32 + 1 } else { 0 }
    }

    pub fn next(&mut self) -> Frame {
        if !self.active() {
            return [0.0; 2];
        }
        let Some(score) = self.score.as_ref() else {
            (self.on, self.ease) = (false, 0.0);
            return [0.0; 2];
        };
        self.ease = if self.on && self.jump.is_none() { (self.ease + EASE).min(1.0) } else { (self.ease - EASE).max(0.0) };
        if self.ease == 0.0 {
            self.old = None;
            let Some(at) = self.jump.take() else { return [0.0; 2] };
            self.at = if at < score.len { at } else { 0 };
            self.levels = score.levels;
            // From the very start there's nothing to cut into.
            self.ease = if self.at == 0 { 1.0 } else { EASE };
        }
        for (level, want) in self.levels.iter_mut().zip(score.levels) {
            // It has to get there: numbers that are nearly nothing are slow to work with.
            *level = if (want - *level).abs() < 0.0001 { want } else { *level + (want - *level) * EASE };
        }
        let mut frame = score.frame(self.at, &self.levels);
        if let Some((old, at)) = self.old.as_mut() {
            if *at >= old.len && old.looped {
                *at = 0;
            }
            let before = old.frame(*at, &self.levels);
            let over = self.over;
            frame = std::array::from_fn(|i| before[i] + (frame[i] - before[i]) * over);
            *at += 1;
            self.over += EASE;
            if self.over >= 1.0 {
                self.old = None;
            }
        }
        self.at += 1;
        if self.at >= score.len {
            self.at = 0;
            if !score.looped && self.jump.is_none() {
                (self.on, self.ease, self.old) = (false, 0.0, None);
            }
        }
        frame.map(|s| s * self.ease)
    }

    /// Stops at once, for when there's nothing to play through.
    pub fn hush(&mut self) {
        (self.on, self.jump, self.ease, self.old) = (false, None, 0.0, None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [f32; TRACKS] = [1.0; TRACKS];

    fn steady(len: usize, level: i16) -> Sample {
        Arc::new(vec![[level, level]; len])
    }

    fn play(player: &mut Player, frames: usize) -> Vec<f32> {
        (0..frames).map(|_| player.next()[0]).collect()
    }

    #[test]
    fn samples_play_where_they_are_put_and_go_round() {
        let beat = 20_000;
        let clips = vec![
            Clip { sound: steady(5_000, 8_192), track: 0, at: beat, len: beat * 3, every: beat },
            Clip { sound: steady(90_000, 16_384), track: 1, at: beat * 6, len: beat, every: 90_000 },
            Clip { sound: steady(10, 1), track: 99, at: 0, len: 10, every: 1 },
        ];
        let mut levels = ALL;
        levels[1] = 0.5;
        let all = Score::new(clips, beat * 8, beat as f64, levels, false).render();
        assert_eq!(all.len(), beat * 8);
        let level = |at: usize| all[at][0];
        assert_eq!(level(beat - 1), 0.0);
        for n in 1..4 {
            assert_eq!((level(beat * n), level(beat * n + 4_999), level(beat * n + 5_000)), (0.25, 0.25, 0.0), "beat {n}");
        }
        assert_eq!((level(beat * 4), level(beat * 6), level(beat * 7)), (0.0, 0.25, 0.0));
        assert!(all.windows(2).skip(beat * 6 + 1).all(|w| (w[0][0] - w[1][0]).abs() < 0.003), "cut short without a click");
    }

    #[test]
    fn it_loops_stops_and_moves_without_clicks() {
        let score = |looped| Arc::new(Score::new(vec![Clip { sound: steady(50_000, 16_384), track: 0, at: 0, len: 50_000, every: 50_000 }], 50_000, 10_000.0, ALL, looped));
        let mut player = Player::default();
        player.obey(Turn::Play { at: 0 });
        assert_eq!((play(&mut player, 10), player.active()), (vec![0.0; 10], false), "nothing to play");
        player.obey(Turn::Load(score(false)));
        assert_eq!(player.place(), 0);
        player.obey(Turn::Play { at: 40_000 });
        assert_eq!(player.place(), 40_001);
        let heard = play(&mut player, 20_000);
        assert!((heard[5_000] - 0.5).abs() < 0.001 && heard[10_001..].iter().all(|s| *s == 0.0));
        assert!(!player.active(), "it stopped at the end");
        player.obey(Turn::Load(score(true)));
        player.obey(Turn::Play { at: 40_000 });
        assert!(play(&mut player, 120_000)[1_000..].iter().filter(|s| **s > 0.49).count() > 118_000, "it goes round");
        // Going back just before the end, where it would have stopped.
        player.obey(Turn::Load(score(false)));
        player.obey(Turn::Play { at: 40_000 });
        play(&mut player, 9_999);
        player.obey(Turn::Play { at: 0 });
        assert_eq!(play(&mut player, 1_000)[999], 0.5);
        player.obey(Turn::Load(score(true)));
        player.obey(Turn::Play { at: 20_000 });
        let moved = play(&mut player, 1_000);
        player.obey(Turn::Stop);
        let stopped = play(&mut player, 1_000);
        assert!(moved.windows(2).chain(stopped.windows(2)).all(|w| (w[0] - w[1]).abs() < 0.02));
        assert!(!player.active() && stopped[200] == 0.0);
    }

    #[test]
    fn a_change_carries_on_from_the_same_beat() {
        let score = |beat: usize, level| Arc::new(Score::new(vec![Clip { sound: steady(beat * 8, level), track: 0, at: 0, len: beat * 8, every: beat * 8 }], beat * 8, beat as f64, ALL, true));
        let mut player = Player::default();
        player.obey(Turn::Load(score(20_000, 16_384)));
        player.obey(Turn::Play { at: 0 });
        play(&mut player, 50_000);
        player.obey(Turn::Load(score(10_000, 8_192)));
        assert_eq!(player.place(), 25_001, "two and a half beats");
        let heard = play(&mut player, 1_000);
        assert!(heard.windows(2).all(|w| (w[0] - w[1]).abs() < 0.01) && (heard[0] - 0.5).abs() < 0.01 && heard[999] == 0.25);
        // A change just before it goes round.
        let round = [false, true].map(|again| {
            let mut player = Player::default();
            player.obey(Turn::Load(score(10_000, 8_192)));
            player.obey(Turn::Play { at: 79_000 });
            play(&mut player, 990);
            if again {
                player.obey(Turn::Load(score(10_000, 8_192)));
            }
            play(&mut player, 1_000)
        });
        assert!(round[0].contains(&0.25) && round[0].iter().zip(&round[1]).all(|(a, b)| (a - b).abs() < 1e-6));
        // One that's shorter than the place it's at.
        play(&mut player, 40_000);
        player.obey(Turn::Load(Arc::new(Score::new(Vec::new(), 40_000, 10_000.0, ALL, true))));
        assert!(player.place() <= 40_000);
        assert_eq!(play(&mut player, 1_000)[999], 0.0);
    }
}
