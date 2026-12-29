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
/// The shortest part that can go round, in frames, which leaves time for that.
const SHORTEST: usize = RATE / 50;

/// A sample on a track. Times are in frames.
pub struct Clip {
    pub sound: Sample,
    pub track: usize,
    pub at: usize,
    /// How long it goes on, which may be less than the sample, or many times round.
    pub len: usize,
    /// It starts again this often.
    pub every: usize,
    /// How far into all of that it starts, as the second half of one that was split does.
    pub skip: usize,
}

impl Clip {
    /// Whether the other one carries straight on from this, as if they were one.
    fn runs_into(&self, next: &Clip) -> bool {
        let same = self.track == next.track && self.every == next.every && self.at + self.len == next.at && Arc::ptr_eq(&self.sound, &next.sound);
        // Rounding to whole frames can put them one or two out.
        same && {
            let out = ((self.skip + self.len) % self.every).abs_diff(next.skip % next.every);
            out.min(self.every - out) <= 2
        }
    }
}

pub struct Score {
    clips: Vec<Clip>,
    /// Whether each has to be eased in, and out, where it cuts into the sound.
    eased: Vec<[bool; 2]>,
    /// The clips that can be heard in each second, so only those have to be looked at.
    seconds: Vec<Vec<u16>>,
    len: usize,
    /// How long a beat is, so the place can be kept when the tempo changes.
    beat: f64,
    levels: [f32; TRACKS],
    /// Where it goes back to and from, if it goes round.
    round: Option<(usize, usize)>,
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
        let eased = clips.iter().map(|c| [c.skip % c.every != 0 && !clips.iter().any(|b| b.runs_into(c)), !clips.iter().any(|n| c.runs_into(n))]).collect();
        Self { clips, eased, seconds, len, beat: beat.max(1.0), levels, round: looped.then_some((0, len)) }
    }

    /// Goes round only this part, if it goes round at all. It can still be played from anywhere.
    pub fn around(mut self, from: usize, to: usize) -> Self {
        let to = to.min(self.len);
        if self.round.is_some() && from + SHORTEST <= to {
            self.round = Some((from, to));
        }
        self
    }

    /// The frame after this one, or nothing at the end.
    fn after(&self, at: usize) -> Option<usize> {
        let next = at + 1;
        match self.round {
            Some((from, to)) if next == to || next == self.len => Some(from),
            None if next >= self.len => None,
            _ => Some(next),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.clips.is_empty()
    }

    /// `part` is how loud each clip is, from 0 to 1. It's told whether the clip only carries on from the one
    /// before, as the second half of a split one does.
    fn frame(&self, at: usize, levels: &[f32; TRACKS], part: impl Fn(&Clip, bool) -> f32) -> Frame {
        let mut sum = [0.0; 2];
        for i in self.seconds.get(at / RATE).into_iter().flatten() {
            let clip = &self.clips[*i as usize];
            let Some(into) = at.checked_sub(clip.at).filter(|i| *i < clip.len) else { continue };
            let [start, end] = self.eased[*i as usize];
            let place = (clip.skip + into) % clip.every;
            let Some(sound) = clip.sound.get(place) else { continue };
            // The sample's own end is eased already, but this may come before it.
            let left = if end { (clip.len - into).min(clip.every - place) } else { clip.every - place };
            let near = if start { left.min(into + 1) } else { left };
            let level = levels[clip.track] * (near as f32 * EASE).min(1.0) * part(clip, !start && clip.skip % clip.every != 0);
            let [l, r] = full(*sound);
            sum = [sum[0] + l * level, sum[1] + r * level];
        }
        sum
    }

    /// All of it at once, to be saved. It can be too loud, so it needs limiting.
    pub fn render(&self) -> Vec<Frame> {
        (0..self.len).map(|at| self.frame(at, &self.levels, |_, _| 1.0)).collect()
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
    /// Where it would be if it hadn't just gone round, and how far it has got with leaving that.
    tail: Option<(usize, f32)>,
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
                    let before = self.at;
                    let at = (self.at as f64 * score.beat / old.beat).round() as usize;
                    let mut at = if at < score.len { at } else { at % score.len };
                    if let (Some((_, was)), Some((from, to))) = (old.round, score.round) {
                        // It was going round, so it still does when the end is brought in past it.
                        if self.at < was && at >= to {
                            at = from + at.saturating_sub(from) % (to - from);
                        }
                    }
                    (self.at, self.tail) = (at, None);
                    (self.old, self.over) = (Some((old, before)), 0.0);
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
            (self.old, self.tail) = (None, None);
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
        let mut frame = if let Some((at, over)) = self.tail {
            // What was cut off dies away, and what's cut into comes up. What begins at the start isn't
            // touched, and what would have begun at the end isn't heard.
            let (from, to) = score.round.unwrap_or((0, score.len));
            let left = score.frame(at, &self.levels, |c, carries_on| if c.at < to || carries_on { 1.0 - over } else { 0.0 });
            let now = score.frame(self.at, &self.levels, |c, carries_on| if c.at < from || carries_on { over } else { 1.0 });
            self.tail = (over + EASE < 1.0).then_some((at + 1, over + EASE));
            [now[0] + left[0], now[1] + left[1]]
        } else {
            score.frame(self.at, &self.levels, |_, _| 1.0)
        };
        if let Some((old, at)) = self.old.as_mut() {
            let before = old.frame(*at, &self.levels, |_, _| 1.0);
            let over = self.over;
            frame = std::array::from_fn(|i| before[i] + (frame[i] - before[i]) * over);
            *at = old.after(*at).unwrap_or(old.len);
            self.over += EASE;
            if self.over >= 1.0 {
                self.old = None;
            }
        }
        match score.after(self.at) {
            Some(next) => {
                if next != self.at + 1 {
                    self.tail = Some((self.at + 1, 0.0));
                }
                self.at = next;
            }
            None => {
                self.at = 0;
                if self.jump.is_none() {
                    (self.on, self.ease, self.old) = (false, 0.0, None);
                }
            }
        }
        frame.map(|s| s * self.ease)
    }

    /// Stops at once, for when there's nothing to play through.
    pub fn hush(&mut self) {
        (self.on, self.jump, self.ease, self.old, self.tail) = (false, None, 0.0, None, None);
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
            Clip { sound: steady(5_000, 8_192), track: 0, at: beat, len: beat * 3, every: beat, skip: 0 },
            Clip { sound: steady(90_000, 16_384), track: 1, at: beat * 6, len: beat, every: 90_000, skip: 0 },
            Clip { sound: steady(10, 1), track: 99, at: 0, len: 10, every: 1, skip: 0 },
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
    fn a_split_sample_sounds_like_it_did_until_a_half_is_moved() {
        let (beat, every) = (20_000, 50_000);
        let sound: Sample = Arc::new((0..45_000).map(|i| [((i as f32 * 0.05).sin() * 12_000.0 * ((45_000 - i) as f32 / 1_000.0).min(1.0)) as i16; 2]).collect());
        let clip = |at, len, skip| Clip { sound: sound.clone(), track: 0, at, len, every, skip };
        let render = |clips| Score::new(clips, beat * 10, beat as f64, ALL, false).render();
        let whole = render(vec![clip(beat, 120_000, 0)]);
        // In the first time round, in the second, and into three with the last one first.
        for cut in [30_000, 70_000] {
            assert!(render(vec![clip(beat, cut, 0), clip(beat + cut, 120_000 - cut, cut)]) == whole, "split at {cut}");
        }
        assert!(render(vec![clip(beat + 90_000, 30_000, 90_000), clip(beat, 10_000, 0), clip(beat + 10_000, 80_000, 10_000)]) == whole);
        // A frame out from rounding is still one sound, without a gap.
        let near = render(vec![clip(beat, 30_000, 0), clip(beat + 30_000, 90_000, 30_001)]);
        assert!(near.windows(2).all(|w| (w[0][0] - w[1][0]).abs() < 0.05));
        // Moved away, both ends are eased, and it still starts partway in.
        let moved = render(vec![clip(beat, 30_000, 0), clip(beat + 40_000, 90_000, 30_000)]);
        assert!(moved.windows(2).all(|w| (w[0][0] - w[1][0]).abs() < 0.05), "no clicks");
        assert_eq!((moved[beat + 35_000], moved[beat + 41_000]), ([0.0; 2], whole[beat + 31_000]));
    }

    #[test]
    fn it_loops_stops_and_moves_without_clicks() {
        let score = |looped| Arc::new(Score::new(vec![Clip { sound: steady(50_000, 16_384), track: 0, at: 0, len: 50_000, every: 50_000, skip: 0 }], 50_000, 10_000.0, ALL, looped));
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
    fn a_part_goes_round_without_clicks() {
        // One sound goes on all through, and another begins just where the part does.
        let clips = || {
            vec![
                Clip { sound: steady(200_000, 8_192), track: 0, at: 0, len: 200_000, every: 200_000, skip: 0 },
                Clip { sound: steady(5_000, 16_384), track: 1, at: 50_000, len: 5_000, every: 5_000, skip: 0 },
            ]
        };
        let score = |from, to| Arc::new(Score::new(clips(), 200_000, 10_000.0, ALL, true).around(from, to));
        let mut player = Player::default();
        player.obey(Turn::Load(score(50_000, 100_000)));
        player.obey(Turn::Play { at: 0 });
        let heard = play(&mut player, 200_000);
        assert_eq!((heard[49_999], heard[50_000], heard[99_999]), (0.25, 0.75, 0.25), "it runs up to it first");
        for n in [100_000, 150_000] {
            assert!((heard[n] - 0.75).abs() < 0.01, "what begins there begins at once, not {}", heard[n]);
            assert!(heard[n - 500..n].iter().chain(&heard[n + 5_000..n + 6_000]).all(|s| (s - 0.25).abs() < 0.01));
        }
        assert_eq!(player.place(), 50_001);
        // From after it, it plays to the end and then goes back to it.
        player.obey(Turn::Play { at: 150_000 });
        play(&mut player, 60_000);
        assert!((59_000..61_000).contains(&player.place()), "{}", player.place());
        // Brought in past where it is, it's still inside.
        play(&mut player, 30_000);
        player.obey(Turn::Load(score(50_000, 70_000)));
        assert!((50_000..70_000).contains(&player.place()), "{}", player.place());
        // A sound that's cut into has no click, and nonsense goes round all of it.
        let wave: Sample = Arc::new((0..200_000).map(|i| [((i as f32 * 0.03).sin() * 12_000.0) as i16; 2]).collect());
        // The same goes for one that's split right where the part starts and ends.
        for cuts in [vec![0, 200_000], vec![0, 33_333, 77_777, 200_000]] {
            let split = cuts.windows(2).map(|c| Clip { sound: wave.clone(), track: 0, at: c[0], len: c[1] - c[0], every: 200_000, skip: c[0] }).collect();
            player.obey(Turn::Load(Arc::new(Score::new(split, 200_000, 10_000.0, ALL, true).around(33_333, 77_777))));
            player.obey(Turn::Play { at: 33_333 });
            assert!(play(&mut player, 150_000).windows(2).all(|w| (w[0] - w[1]).abs() < 0.03), "{cuts:?}");
        }
        // One that begins where the part ends is never heard.
        let next = Clip { sound: steady(5_000, 16_384), track: 0, at: 50_000, len: 5_000, every: 5_000, skip: 0 };
        player.obey(Turn::Load(Arc::new(Score::new(vec![next], 100_000, 10_000.0, ALL, true).around(20_000, 50_000))));
        player.obey(Turn::Play { at: 20_000 });
        assert!(play(&mut player, 100_000)[1_000..].iter().all(|s| *s == 0.0));
        assert_eq!(Score::new(clips(), 200_000, 1.0, ALL, true).around(9_000, 9_010).round, Some((0, 200_000)));
        assert_eq!(Score::new(clips(), 200_000, 1.0, ALL, false).around(0, 90_000).round, None);
    }

    #[test]
    fn a_change_carries_on_from_the_same_beat() {
        let score = |beat: usize, level| Arc::new(Score::new(vec![Clip { sound: steady(beat * 8, level), track: 0, at: 0, len: beat * 8, every: beat * 8, skip: 0 }], beat * 8, beat as f64, ALL, true));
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
