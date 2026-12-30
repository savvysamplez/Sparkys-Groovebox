//! The studio's mixer: what each track, group and bus goes out with, and the two buses' reverb and delay.
//! Groups feed the group they're in, and then the master. The buses are fed from any of them, and go straight
//! to the master, so they can't feed themselves. The sound card's thread runs this, so nothing here may wait.

use crate::{Frame, SAMPLE_RATE};

const RATE: f32 = SAMPLE_RATE as f32;
/// A and B.
pub const BUSES: usize = 2;
/// The meters that aren't a track's: the two buses, and then the master.
pub const ENDS: usize = BUSES + 1;
/// The longest between two of the delay's repeats, in frames.
const APART: usize = SAMPLE_RATE as usize * 3;
/// The longest before the reverb starts, in frames.
const BEFORE: usize = SAMPLE_RATE as usize / 4;
/// Quieter than this is silence.
const SILENT: f32 = 1e-5;

/// How loud the left and the right are.
pub type Sides = [f32; 2];
pub(crate) const fn with(frame: Frame, gains: Sides) -> Frame {
    [frame[0] * gains[0], frame[1] * gains[1]]
}
pub(crate) fn add(to: &mut Frame, frame: Frame) {
    *to = [to[0] + frame[0], to[1] + frame[1]];
}

impl Default for Strip {
    fn default() -> Self {
        Self { id: 0, gains: [1.0; 2], sends: [[0.0; 2]; BUSES], into: None, splits: Vec::new() }
    }
}

/// A track or a group. What it sends isn't affected by `gains`, so the caller decides if its fader counts.
#[derive(Clone, Debug, PartialEq)]
pub struct Strip {
    /// A number of its own, to know it by when tracks are moved about.
    pub id: u32,
    pub gains: Sides,
    pub sends: [Sides; BUSES],
    /// The group it's in, which always comes before it.
    pub into: Option<usize>,
    /// Where its sound goes several ways at once, on its way through its effects.
    pub splits: Vec<Split>,
}

/// Lanes that are each given the same sound, and are added together again.
#[derive(Clone, Debug, PartialEq)]
pub struct Split {
    /// What the effects that come after it are known by. The ones before the first are known by the strip's own.
    pub id: u32,
    pub lanes: Vec<Lane>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Lane {
    /// What its effects are known by. All of these are different, on every track.
    pub id: u32,
    pub gains: Sides,
    /// Where it goes several ways itself, just as a strip can.
    pub splits: Vec<Split>,
}

impl Split {
    /// Whether two are known by the same numbers all the way in, however loud they are.
    pub(crate) fn same(a: &[Split], b: &[Split]) -> bool {
        a.len() == b.len() && a.iter().zip(b).all(|(a, b)| a.id == b.id && a.lanes.len() == b.lanes.len() && a.lanes.iter().zip(&b.lanes).all(|(a, b)| a.id == b.id && Split::same(&a.splits, &b.splits)))
    }
    /// Without a way through, nothing would be heard, so those that have none go.
    fn tidy(splits: &mut Vec<Split>) {
        splits.retain(|split| !split.lanes.is_empty());
        splits.iter_mut().flat_map(|split| &mut split.lanes).for_each(|lane| Split::tidy(&mut lane.splits));
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Effect {
    #[default]
    None,
    /// `seconds` is how long it takes to die away, and `before` how long until it starts. `tone` is from dark to bright, 0 to 1.
    Reverb { seconds: f32, before: f32, tone: f32 },
    /// `again` is how much of each repeat comes back, and with `cross` they go from side to side.
    Delay { seconds: f32, again: f32, tone: f32, cross: bool },
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Bus {
    pub effect: Effect,
    pub gains: Sides,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Mix {
    /// One for each track, and there can be any number.
    pub strips: Vec<Strip>,
    pub buses: [Bus; BUSES],
    /// How much of the tracks goes to the master, which is nothing when only a bus is listened to.
    pub direct: f32,
    pub master: f32,
    /// These two are only for listening, so they're never in what's saved.
    pub mono: bool,
    pub dim: f32,
}

impl Default for Mix {
    fn default() -> Self {
        Self { strips: Vec::new(), buses: Default::default(), direct: 1.0, master: 1.0, mono: false, dim: 1.0 }
    }
}

/// What the tracks come to, before the buses' effects and the master.
#[derive(Clone, Copy, Debug, Default)]
pub struct Sum {
    pub direct: Frame,
    pub sends: [Frame; BUSES],
}

impl Sum {
    pub fn times(self, by: f32) -> Self {
        Self { direct: self.direct.map(|s| s * by), sends: self.sends.map(|f| f.map(|s| s * by)) }
    }

    /// Part of the way from this to another.
    pub fn toward(self, to: Self, part: f32) -> Self {
        let blend = |a: Frame, b: Frame| -> Frame { std::array::from_fn(|i| a[i] + (b[i] - a[i]) * part) };
        Self { direct: blend(self.direct, to.direct), sends: std::array::from_fn(|i| blend(self.sends[i], to.sends[i])) }
    }
}

impl Mix {
    /// With this many tracks, just as they come.
    pub fn of(tracks: usize) -> Self {
        let mut mix = Self::default();
        mix.cover(tracks);
        mix
    }

    /// Any tracks up to this many that it doesn't say anything about are just as they come.
    pub fn cover(&mut self, tracks: usize) {
        for i in self.strips.len()..tracks {
            self.strips.push(Strip { id: i as u32 + 1, ..Strip::default() });
        }
    }

    /// Makes sure that nothing goes round in a circle.
    pub fn sound(mut self) -> Self {
        for (i, strip) in self.strips.iter_mut().enumerate() {
            strip.into = strip.into.filter(|up| *up < i);
            Split::tidy(&mut strip.splits);
        }
        self
    }

    /// Adds up what's on the tracks, which is left with the groups' sums in it. Each one's sound is told to `heard`.
    pub fn sum(&self, tracks: &mut [Frame], mut heard: impl FnMut(usize, Frame)) -> Sum {
        let mut sum = Sum::default();
        // From the bottom, as whatever is in a group is under it.
        for i in (0..tracks.len()).rev() {
            let (sound, strip) = (tracks[i], &self.strips[i]);
            for (bus, gains) in sum.sends.iter_mut().zip(strip.sends) {
                add(bus, with(sound, gains));
            }
            let out = with(sound, strip.gains);
            heard(i, out);
            add(strip.into.map_or(&mut sum.direct, |up| &mut tracks[up]), out);
        }
        sum.direct = sum.direct.map(|s| s * self.direct);
        sum
    }

    /// Whether the sound goes several ways on any track, which only a room that's `wired` can do.
    pub fn splits(&self) -> bool {
        self.strips.iter().any(|s| !s.splits.is_empty())
    }

    /// Whether anything is sent to a bus that does something with it.
    pub fn sends(&self) -> bool {
        (0..BUSES).any(|b| self.buses[b].effect != Effect::None && self.strips.iter().any(|s| s.sends[b] != [0.0; 2]))
    }
}

/// Lets through what's under a pitch, from about 700 Hz at 0 to 16 kHz at 1.
fn through(tone: f32) -> f32 {
    1.0 - (-std::f32::consts::TAU * 700.0 * 23.0f32.powf(tone.clamp(0.0, 1.0)) / RATE).exp()
}

/// The last so many frames.
struct Line {
    held: Vec<Frame>,
    at: usize,
}

impl Line {
    fn new(len: usize) -> Self {
        Self { held: vec![[0.0; 2]; len], at: 0 }
    }
    /// The frame from this long ago, which is at least 1.
    fn ago(&self, frames: usize) -> Frame {
        let len = self.held.len();
        self.held[(self.at + len - frames.clamp(1, len)) % len]
    }
    fn push(&mut self, frame: Frame) {
        self.held[self.at] = frame;
        self.at = (self.at + 1) % self.held.len();
    }
    fn clear(&mut self) {
        self.held.fill([0.0; 2]);
    }
}

/// Eight echoes that keep feeding each other, each a different length so that they never line up.
const LINES: [usize; 8] = [1_433, 1_601, 1_867, 2_053, 2_251, 2_399, 2_617, 2_903];
/// Short ones that smear the sound first, so that a drum doesn't come back as a rattle.
const SMEARS: [usize; 3] = [142, 379, 561];

struct Reverb {
    before: Line,
    smears: [Line; 3],
    lines: [Vec<f32>; 8],
    ats: [usize; 8],
    low: [f32; 8],
    keep: [f32; 8],
    /// It's as loud whether it's long or short.
    level: f32,
    bright: f32,
    quiet: usize,
}

impl Default for Reverb {
    fn default() -> Self {
        Self { before: Line::new(BEFORE), smears: SMEARS.map(Line::new), lines: LINES.map(|l| vec![0.0; l]), ats: [0; 8], low: [0.0; 8], keep: [0.0; 8], level: 0.0, bright: 1.0, quiet: usize::MAX }
    }
}

impl Reverb {
    fn next(&mut self, sound: Frame, how: Option<(f32, f32, f32)>) -> Frame {
        if rested(&mut self.quiet, sound, BEFORE + LINES[7]) {
            return [0.0; 2];
        }
        let mut wait = 1;
        if let Some((seconds, before, tone)) = how {
            for (keep, len) in self.keep.iter_mut().zip(LINES) {
                *keep = 0.001f32.powf(len as f32 / (RATE * seconds.clamp(0.1, 20.0)));
            }
            self.level = (1.0 - self.keep[3] * self.keep[3]).sqrt();
            self.bright = through(tone);
            wait = (before * RATE) as usize;
        }
        self.before.push(sound);
        let mut frame = self.before.ago(wait + 1);
        for (line, len) in self.smears.iter_mut().zip(SMEARS) {
            let old = line.ago(len);
            let new: Frame = std::array::from_fn(|i| frame[i] + old[i] * 0.6);
            frame = std::array::from_fn(|i| old[i] - new[i] * 0.6);
            line.push(new);
        }
        let mut out = [0.0; 8];
        for (i, out) in out.iter_mut().enumerate() {
            self.low[i] += (self.lines[i][self.ats[i]] - self.low[i]) * self.bright;
            *out = self.low[i] * self.keep[i];
        }
        let shared = out.iter().sum::<f32>() * 0.25;
        for (i, line) in self.lines.iter_mut().enumerate() {
            let into = out[i] - shared + frame[i % 2] * if i & 2 == 0 { 0.5 } else { -0.5 };
            line[self.ats[i]] = if into.abs() < 1e-15 { 0.0 } else { into };
            self.ats[i] = (self.ats[i] + 1) % line.len();
        }
        let wet: Frame = std::array::from_fn(|i| (out[i] - out[i + 2] + out[i + 4] - out[i + 6]) * self.level * 1.4);
        heard(&mut self.quiet, wet);
        wet
    }

    fn clear(&mut self) {
        self.before.clear();
        self.smears.iter_mut().for_each(Line::clear);
        self.lines.iter_mut().for_each(|l| l.fill(0.0));
        (self.low, self.quiet) = ([0.0; 8], usize::MAX);
    }
}

struct Delay {
    line: Line,
    /// How long ago it's reading from, and where it's going over to when that changes.
    from: usize,
    to: usize,
    over: f32,
    low: Frame,
    again: f32,
    bright: f32,
    cross: bool,
    quiet: usize,
}

impl Default for Delay {
    fn default() -> Self {
        Self { line: Line::new(APART), from: APART, to: APART, over: 0.0, low: [0.0; 2], again: 0.0, bright: 1.0, cross: false, quiet: usize::MAX }
    }
}

impl Delay {
    fn next(&mut self, sound: Frame, how: Option<(f32, f32, f32, bool)>) -> Frame {
        if rested(&mut self.quiet, sound, APART) {
            if let Some((seconds, ..)) = how {
                (self.from, self.over) = (frames(seconds), 0.0);
                self.to = self.from;
            }
            return [0.0; 2];
        }
        if let Some((seconds, again, tone, cross)) = how {
            self.again += (again.clamp(0.0, 0.95) - self.again) * 0.002;
            (self.bright, self.cross) = (through(tone), cross);
            if self.over == 0.0 {
                self.to = frames(seconds);
            }
        }
        let mut wet = self.line.ago(self.from);
        if self.to != self.from {
            // From one length to the other in 20 ms, so it doesn't click or change its pitch.
            let next = self.line.ago(self.to);
            self.over += 50.0 / RATE;
            wet = std::array::from_fn(|i| wet[i] + (next[i] - wet[i]) * self.over.min(1.0));
            if self.over >= 1.0 {
                (self.from, self.over) = (self.to, 0.0);
            }
        }
        self.low = std::array::from_fn(|i| self.low[i] + (wet[i] - self.low[i]) * self.bright);
        let back = self.low.map(|s| if s.abs() < 1e-15 { 0.0 } else { s });
        let into = if self.cross { [(sound[0] + sound[1]) * 0.5 + back[1] * self.again, back[0] * if self.again > 0.0 { 1.0 } else { 0.0 }] } else { std::array::from_fn(|i| sound[i] + back[i] * self.again) };
        self.line.push(into);
        heard(&mut self.quiet, back);
        back
    }

    fn clear(&mut self) {
        self.line.clear();
        (self.low, self.quiet) = ([0.0; 2], usize::MAX);
    }
}

fn frames(seconds: f32) -> usize {
    ((seconds * RATE).round() as usize).clamp(1, APART)
}

/// Whether there has been nothing for so long that there's no need to work anything out.
fn rested(quiet: &mut usize, sound: Frame, long: usize) -> bool {
    if sound.iter().any(|s| s.abs() > 1e-9) {
        *quiet = 0;
    } else {
        *quiet = quiet.saturating_add(1);
    }
    *quiet > long
}
fn heard(quiet: &mut usize, wet: Frame) {
    if wet.iter().any(|s| s.abs() > SILENT) {
        *quiet = 0;
    }
}

/// The effects on the two buses. Each has both, and the one that isn't in use any more dies away by itself.
#[derive(Default)]
pub struct Returns([(Reverb, Delay); BUSES]);

impl Returns {
    pub fn next(&mut self, buses: &[Bus; BUSES], sends: [Frame; BUSES]) -> [Frame; BUSES] {
        std::array::from_fn(|i| {
            let (reverb, delay) = &mut self.0[i];
            let quiet = [0.0; 2];
            let (a, b) = match buses[i].effect {
                Effect::None => (reverb.next(quiet, None), delay.next(quiet, None)),
                Effect::Reverb { seconds, before, tone } => (reverb.next(sends[i], Some((seconds, before, tone))), delay.next(quiet, None)),
                Effect::Delay { seconds, again, tone, cross } => (reverb.next(quiet, None), delay.next(sends[i], Some((seconds, again, tone, cross)))),
            };
            [a[0] + b[0], a[1] + b[1]]
        })
    }

    /// Something is still ringing.
    pub fn sounding(&self) -> bool {
        self.0.iter().any(|(r, d)| r.quiet <= BEFORE + LINES[7] || d.quiet <= APART)
    }

    pub fn clear(&mut self) {
        for (reverb, delay) in &mut self.0 {
            reverb.clear();
            delay.clear();
        }
    }
}

/// The buses and the master, which come after the effects and so have to glide by themselves.
#[derive(Clone, Copy, Debug)]
pub struct Ends {
    buses: [Sides; BUSES],
    master: f32,
    mono: f32,
    dim: f32,
}

impl From<&Mix> for Ends {
    fn from(mix: &Mix) -> Self {
        Self { buses: mix.buses.map(|b| b.gains), master: mix.master, mono: f32::from(u8::from(mix.mono)), dim: mix.dim }
    }
}

impl Ends {
    /// What's saved doesn't have these.
    pub fn plain(mix: &Mix) -> Self {
        Self { mono: 0.0, dim: 1.0, ..Self::from(mix) }
    }

    pub fn follow(&mut self, mix: &Mix, ease: f32) {
        let want = Self::from(mix);
        // It has to get there: numbers that are nearly nothing are slow to work with.
        let go = |now: &mut f32, want: f32| *now = if (want - *now).abs() < 0.0001 { want } else { *now + (want - *now) * ease };
        self.buses.iter_mut().flatten().zip(want.buses.into_iter().flatten()).for_each(|(now, want)| go(now, want));
        go(&mut self.master, want.master);
        go(&mut self.mono, want.mono);
        go(&mut self.dim, want.dim);
    }

    /// All of it together. The meters are told what the buses and the master come to.
    pub fn join(&self, direct: Frame, wet: [Frame; BUSES], mut heard: impl FnMut(usize, Frame)) -> Frame {
        let mut all = direct;
        for (i, wet) in wet.into_iter().enumerate() {
            let out = with(wet, self.buses[i]);
            heard(i, out);
            add(&mut all, out);
        }
        let all = all.map(|s| s * self.master);
        heard(BUSES, all);
        let middle = (all[0] + all[1]) * 0.5;
        all.map(|s| (s + (middle - s) * self.mono) * self.dim)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const REVERB: Effect = Effect::Reverb { seconds: 2.0, before: 0.0, tone: 0.7 };

    fn ring(effect: Effect, seconds: usize) -> Vec<Frame> {
        let mut returns = Returns::default();
        let buses = [Bus { effect, gains: [1.0; 2] }, Bus::default()];
        (0..seconds * SAMPLE_RATE as usize).map(|i| returns.next(&buses, [if i == 10 { [1.0, 1.0] } else { [0.0; 2] }, [1.0; 2]])[0]).collect()
    }
    fn energy(frames: &[Frame]) -> f32 {
        frames.iter().flatten().map(|s| s * s).sum::<f32>() / frames.len() as f32
    }

    #[test]
    fn groups_feed_the_group_they_are_in_and_the_buses_are_fed_apart() {
        let mut mix = Mix::of(4);
        mix.strips[0].gains = [0.5, 0.5];
        mix.strips[1] = Strip { id: 2, gains: [1.0, 0.0], sends: [[0.25; 2], [0.0; 2]], into: Some(0), splits: Vec::new() };
        (mix.strips[2].gains, mix.strips[2].into) = ([0.5; 2], Some(1));
        mix.strips[3].into = Some(3); // which would never end
        let mix = mix.sound();
        assert_eq!(mix.strips[3].into, None);
        let mut told = [[0.0; 2]; 4];
        let sum = mix.sum(&mut [[0.0; 2], [0.4; 2], [0.4; 2], [0.1; 2]], |i, f| told[i] = f);
        // The third goes at half into the second, which goes left only into the first, which goes at half.
        assert!((sum.direct[0] - 0.4).abs() < 1e-6 && (sum.direct[1] - 0.1).abs() < 1e-6, "{:?}", sum.direct);
        assert!((sum.sends[0][0] - 0.15).abs() < 1e-6 && sum.sends[1] == [0.0; 2], "both of what's in it is sent");
        assert!((told[1][0] - 0.6).abs() < 1e-6 && told[2] == [0.2; 2]);
        assert_eq!(Mix { direct: 0.0, ..mix }.sum(&mut [[0.4; 2]; 4], |_, _| {}).direct, [0.0; 2]);
    }

    #[test]
    fn the_reverb_dies_away_in_the_time_it_says() {
        let all = ring(REVERB, 5);
        let part = |from: f32| energy(&all[(from * RATE) as usize..((from + 0.2) * RATE) as usize]);
        let fell = 10.0 * (part(0.2) / part(1.2)).log10();
        assert!((22.0..45.0).contains(&fell), "30 dB in a second, or a little more as the top goes first, not {fell}");
        assert!(all.iter().flatten().all(|s| s.abs() < 1.0));
        let apart = all.iter().map(|f| (f[0] - f[1]).abs()).sum::<f32>() / all.iter().map(|f| f[0].abs()).sum::<f32>();
        assert!(apart > 0.5, "it's wide, {apart}");
        // Steady noise comes back about as loud, however long it is.
        for seconds in [0.5, 2.0, 8.0] {
            let mut returns = Returns::default();
            let buses = [Bus { effect: Effect::Reverb { seconds, before: 0.0, tone: 1.0 }, gains: [1.0; 2] }, Bus::default()];
            let mut seed = 1u32;
            let mut noise = || { seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223); (seed >> 16) as f32 / 65_536.0 - 0.5 };
            let out: Vec<Frame> = (0..SAMPLE_RATE as usize * 6).map(|_| returns.next(&buses, [[noise(), noise()], [0.0; 2]])[0]).collect();
            let loud = (energy(&out[SAMPLE_RATE as usize * 5..]) * 12.0).sqrt();
            assert!((0.25..1.6).contains(&loud), "{loud} at {seconds} seconds");
        }
    }

    #[test]
    fn the_delay_repeats_on_time_and_goes_from_side_to_side() {
        let half = SAMPLE_RATE as usize / 2;
        let peaks = |all: &[Frame], n: usize| -> Frame { std::array::from_fn(|s| all[10 + half * n - 5..10 + half * n + 60].iter().fold(0.0f32, |m, f| m.max(f[s].abs()))) };
        let all = ring(Effect::Delay { seconds: 0.5, again: 0.5, tone: 1.0, cross: false }, 3);
        assert!(all[..half].iter().all(|f| *f == [0.0; 2]));
        assert!(peaks(&all, 1)[0] > 0.7 && peaks(&all, 2)[0] < peaks(&all, 1)[0] && peaks(&all, 2)[0] > 0.1);
        let all = ring(Effect::Delay { seconds: 0.5, again: 0.5, tone: 1.0, cross: true }, 3);
        let [one, two] = [peaks(&all, 1), peaks(&all, 2)];
        assert!(one[0] > 0.7 && one[1] < 0.01 && two[1] > 0.3 && two[0] < 0.01, "{one:?} {two:?}");
    }

    #[test]
    fn they_rest_when_they_have_rung_out() {
        for effect in [REVERB, Effect::Delay { seconds: 0.3, again: 0.4, tone: 0.5, cross: false }] {
            let mut returns = Returns::default();
            assert!(!returns.sounding());
            let mut buses = [Bus { effect, gains: [1.0; 2] }, Bus::default()];
            returns.next(&buses, [[1.0; 2], [0.0; 2]]);
            // Taken off, it still dies away.
            buses[0].effect = Effect::None;
            let left = (0..SAMPLE_RATE * 12).map(|_| returns.next(&buses, [[1.0; 2]; 2])[0]).filter(|f| f[0].abs() > 0.0001).count();
            assert!(left > 5 && !returns.sounding(), "{left}");
        }
    }

    #[test]
    fn mono_and_dim_are_only_for_listening() {
        let mix = Mix { mono: true, dim: 0.1, master: 0.5, buses: [Bus { gains: [1.0, 0.0], ..Bus::default() }; 2], ..Mix::default() };
        let mut told = [[0.0; 2]; 3];
        let out = Ends::from(&mix).join([0.4, 0.0], [[0.2, 0.2], [0.0; 2]], |i, f| told[i] = f);
        assert!((out[0] - 0.015).abs() < 1e-6 && out[0] == out[1]);
        assert_eq!((told[0], told[2]), ([0.2, 0.0], [0.3, 0.0]));
        assert_eq!(Ends::plain(&mix).join([0.4, 0.0], [[0.0; 2]; 2], |_, _| {}), [0.2, 0.0]);
    }
}
