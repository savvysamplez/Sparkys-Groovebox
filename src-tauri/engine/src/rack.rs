//! Lets the user's own plugins change the sound. They run somewhere else, so what comes back is a
//! little late, but nothing here ever waits for them.

use std::sync::mpsc::Sender;

use crate::{Frame, SAMPLE_RATE};

/// The most frames that plugins can be given at a time.
pub const MOST: usize = 1024;
/// The longest that other sound can be held back to stay in time with theirs, which is a second.
const LATEST: usize = SAMPLE_RATE as usize;
/// Going to the plugins' sound and back fades over about this long.
const FOLLOW: f32 = 1.0 / (0.01 * SAMPLE_RATE as f32);

/// Where the music has got to, for plugins that keep in time with it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Beat {
    /// Counted from the start.
    pub at: f64,
    /// How many go by in a minute.
    pub tempo: f64,
    pub playing: bool,
    /// The same as `at`, in beats, but it goes on from there while nothing plays.
    pub run: f64,
    /// How long there's been sound, in seconds. It goes on whatever the music does.
    pub clock: f64,
}

/// The way to the plugins.
pub trait Effects: Send {
    /// How many frames they're given at a time, which never changes.
    fn size(&self) -> usize;
    /// How many frames late their sound comes out in all, which can change.
    fn late(&self) -> usize;
    /// Gives them `sound`, and fills `out` with what's ready from earlier. Returns whether it's from
    /// the plugins. If they're late it has to be the plain sound, just as late as theirs would be.
    fn run(&mut self, sound: [&[f32]; 2], out: [&mut [f32]; 2]) -> bool;
    /// Where the first frame they're given next is.
    fn place(&mut self, _beat: Beat) {}
    /// It can wait for them, as nobody is listening, so there's always sound from them.
    fn sure(&self) -> bool {
        false
    }
    /// The first of them is a synth, which makes its own sound from notes. It has nothing to wait for, and
    /// what's on its track goes beside it.
    fn plays(&self) -> bool {
        false
    }
    /// Presses a key, from 0 to 127, or lets go of it if `loud` is 0. It's played with the next frames they're given.
    fn note(&mut self, _key: u8, _loud: f32) {}
    /// Lets go of all the keys.
    fn hands_off(&mut self) {}
    /// Whether any key is down.
    fn held(&self) -> bool {
        false
    }
}

/// Plugins to change to, or none, and where to send the old ones, as they take time to let go of.
pub struct Change {
    pub to: Option<Box<dyn Effects>>,
    pub old: Sender<Option<Box<dyn Effects>>>,
}

pub struct Rack {
    effects: Option<Box<dyn Effects>>,
    change: Option<Change>,
    sound: [Vec<f32>; 2],
    back: [Vec<f32>; 2],
    at: usize,
    /// The last second of what goes round the plugins, and where in it the next frame goes.
    beside: Vec<Frame>,
    along: usize,
    /// The plugins have started to give sound back.
    ready: bool,
    /// How much of the plugins' sound is heard, from 0 to 1.
    mix: f32,
}

impl Default for Rack {
    fn default() -> Self {
        let empty = || [vec![0.0; MOST], vec![0.0; MOST]];
        Self { effects: None, change: None, sound: empty(), back: empty(), at: 0, beside: vec![[0.0; 2]; LATEST], along: 0, ready: false, mix: 0.0 }
    }
}

impl Rack {
    pub fn change(&mut self, change: Change) {
        if let Some(missed) = self.change.replace(change) {
            let _ = missed.old.send(missed.to);
        }
    }

    /// Whether they may still be sounding after the music stops.
    pub fn active(&self) -> bool {
        self.effects.is_some()
    }

    /// Makes a change that's waiting, now that the old plugins can't be heard.
    pub fn land(&mut self) {
        let Some(Change { to, old }) = self.change.take() else { return };
        let _ = old.send(std::mem::replace(&mut self.effects, to));
        self.back.iter_mut().for_each(|side| side.fill(0.0));
        (self.at, self.ready, self.mix) = (0, false, 0.0);
    }

    /// `on` is whether the plugins are wanted at the moment.
    pub fn next(&mut self, frame: Frame, on: bool) -> Frame {
        if self.change.is_some() && self.mix == 0.0 {
            self.land();
        }
        let Some(effects) = &mut self.effects else { return frame };
        let size = effects.size().clamp(1, MOST);
        let back = [self.back[0][self.at], self.back[1][self.at]];
        for (side, s) in self.sound.iter_mut().zip(frame) {
            side[self.at] = s;
        }
        self.at += 1;
        if self.at == size {
            self.at = 0;
            let [left, right] = &mut self.back;
            self.ready |= effects.run([&self.sound[0][..size], &self.sound[1][..size]], [&mut left[..size], &mut right[..size]]);
        }
        let wanted = on && self.ready && self.change.is_none();
        self.mix += (wanted as u8 as f32 - self.mix) * FOLLOW;
        if !wanted && self.mix < 1e-3 {
            self.mix = 0.0;
            return frame;
        }
        // One bad number from a plugin would silence everything after it for good.
        let back = back.map(|s| if s.is_finite() { s } else { 0.0 });
        std::array::from_fn(|i| frame[i] + (back[i] - frame[i]) * self.mix)
    }

    /// Sound that the plugins don't change, held back as much as what they do, so the two stay in time. Call it
    /// after `next`, for every frame.
    pub fn beside(&mut self, frame: Frame) -> Frame {
        self.beside[self.along] = frame;
        let late = self.effects.as_ref().map_or(0, |e| e.late()).min(LATEST - 1);
        let held = self.beside[(self.along + LATEST - late) % LATEST];
        self.along = (self.along + 1) % LATEST;
        std::array::from_fn(|i| frame[i] + (held[i] - frame[i]) * self.mix)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;

    /// Halves the sound, and gives it back one block late.
    struct Half {
        size: usize,
        held: [Vec<f32>; 2],
        blocks: usize,
        bad: bool,
    }

    impl Effects for Half {
        fn size(&self) -> usize {
            self.size
        }
        fn late(&self) -> usize {
            self.size * 2
        }
        fn run(&mut self, sound: [&[f32]; 2], out: [&mut [f32]; 2]) -> bool {
            for ((held, sound), out) in self.held.iter_mut().zip(sound).zip(out) {
                assert_eq!((sound.len(), out.len()), (self.size, self.size));
                out.copy_from_slice(held);
                held.iter_mut().zip(sound).for_each(|(h, s)| *h = if self.bad { f32::NAN } else { s * 0.5 });
            }
            self.blocks += 1;
            self.blocks > 1
        }
    }

    fn half(size: usize, bad: bool) -> Option<Box<dyn Effects>> {
        Some(Box::new(Half { size, held: [vec![0.0; size], vec![0.0; size]], blocks: 0, bad }))
    }

    #[test]
    fn nothing_is_changed_or_late_without_plugins() {
        let mut rack = Rack::default();
        for i in 0..2000 {
            assert_eq!(rack.next([i as f32, -(i as f32)], true), [i as f32, -(i as f32)]);
        }
        assert!(!rack.active());
    }

    #[test]
    fn it_fades_to_the_plugins_and_back_without_a_jump() {
        let (mut rack, (send, old)) = (Rack::default(), channel());
        let mut last = 1.0f32;
        let mut run = |rack: &mut Rack, on: bool| {
            for _ in 0..8000 {
                let [l, r] = rack.next([1.0, 1.0], on);
                assert!(l == r && (l - last).abs() < 0.003, "{last} then {l}");
                last = l;
            }
            last
        };
        rack.change(Change { to: half(256, false), old: send.clone() });
        assert!((run(&mut rack, true) - 0.5).abs() < 1e-3);
        assert!(old.try_recv().unwrap().is_none());
        // Off for a moment, which keeps them.
        assert_eq!(run(&mut rack, false), 1.0);
        assert!(rack.active() && old.try_recv().is_err());
        assert!((run(&mut rack, true) - 0.5).abs() < 1e-3);
        // Others in their place, which want a different size, and then none.
        rack.change(Change { to: half(1024, false), old: send.clone() });
        assert!((run(&mut rack, true) - 0.5).abs() < 1e-3);
        assert!(old.try_recv().unwrap().is_some());
        rack.change(Change { to: None, old: send });
        assert_eq!(run(&mut rack, true), 1.0);
        assert!(old.try_recv().unwrap().is_some() && !rack.active());
    }

    #[test]
    fn what_goes_round_the_plugins_stays_in_time_and_is_not_changed() {
        let (mut rack, (send, _old)) = (Rack::default(), channel());
        let click = |i: usize| if i % 5000 == 0 { [0.8, 0.8] } else { [0.0; 2] };
        for i in 0..10_000 {
            rack.next(click(i), true);
            assert_eq!(rack.beside(click(i)), click(i), "nothing is late without plugins");
        }
        rack.change(Change { to: half(256, false), old: send });
        let mut clicks = 0;
        for i in 0..60_000 {
            let (music, pad) = (rack.next(click(i), true), rack.beside(click(i)));
            if i > 20_000 && pad[0] > 0.1 {
                clicks += 1;
                assert_eq!(i % 5000, 512);
                assert!((pad[0] - 0.8).abs() < 1e-3 && (music[0] - 0.4).abs() < 1e-3, "{pad:?} {music:?}");
            }
        }
        assert_eq!(clicks, 8);
    }

    #[test]
    fn a_change_that_is_replaced_goes_back() {
        let (mut rack, (send, old)) = (Rack::default(), channel());
        rack.change(Change { to: half(256, false), old: send.clone() });
        rack.change(Change { to: None, old: send });
        assert!(old.try_recv().unwrap().is_some());
        rack.land();
        assert!(old.try_recv().unwrap().is_none() && !rack.active());
    }

    #[test]
    fn bad_numbers_are_left_out() {
        let (mut rack, (send, _old)) = (Rack::default(), channel());
        rack.change(Change { to: half(64, true), old: send });
        for _ in 0..5000 {
            assert!(rack.next([0.5, 0.5], true).iter().all(|s| s.is_finite()));
        }
    }
}
