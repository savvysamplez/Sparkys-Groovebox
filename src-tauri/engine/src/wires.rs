//! Effects on the studio's tracks and groups. Plugins run somewhere else, so their sound comes back a little
//! late, and everything beside them is held back just as long, so that it all stays together. The sound card's
//! thread runs this, so nothing here may wait or make room for anything: a `Room` brings all it needs along.

use std::sync::{
    atomic::{AtomicU32, Ordering::Relaxed},
    mpsc::Sender,
    Arc,
};

use crate::{
    console::{add, with, Mix, Sides, Split, Sum, BUSES},
    rack::{Beat, Change, Effects, MOST},
    score::Score,
    Frame, SAMPLE_RATE,
};

/// The longest that anything can be held back, in frames, which is about three quarters of a second.
const HELD: usize = 1 << 15;
/// Going to the plugins' sound and back fades over about this long.
const FOLLOW: f32 = 1.0 / (0.01 * SAMPLE_RATE as f32);
/// Going from one place in what's held to another takes 10 ms.
const GLIDE: f32 = 1.0 / (0.01 * SAMPLE_RATE as f32);
/// How often to look at how late the plugins are.
const EVERY: u32 = 64;
/// An effect may be this long between two echoes, so it's only over after more than that.
const HOLD: usize = SAMPLE_RATE as usize * 3;
const SILENT: f32 = 1e-5;
/// It wasn't in the last score.
const NEW: usize = usize::MAX;

fn blend(a: Frame, b: Frame, part: f32) -> Frame {
    [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part]
}

/// The last so many frames.
struct Past {
    held: Vec<Frame>,
    at: usize,
}

impl Past {
    fn new() -> Self {
        Self { held: vec![[0.0; 2]; HELD], at: 0 }
    }
    fn push(&mut self, frame: Frame) {
        self.at = (self.at + 1) % HELD;
        self.held[self.at] = frame;
    }
    /// 0 is the one that was put in last.
    fn ago(&self, frames: usize) -> Frame {
        self.held[(self.at + HELD - frames.min(HELD - 1)) % HELD]
    }
}

/// Reads what's held from so long ago, and goes over to another place without a click.
#[derive(Clone, Copy, Default)]
struct Tap {
    now: usize,
    to: usize,
    over: f32,
}

impl Tap {
    fn read(&mut self, past: &Past, want: usize) -> Frame {
        if self.now == self.to {
            if want == self.now {
                return past.ago(want);
            }
            (self.to, self.over) = (want, 0.0);
        }
        self.over += GLIDE;
        let out = blend(past.ago(self.now), past.ago(self.to), self.over.min(1.0));
        if self.over >= 1.0 {
            self.now = self.to;
        }
        out
    }
}

/// What a node is for. A strip has just one, unless its sound goes several ways: then there's one for what comes
/// before each split, one for what comes after them all, and the same again for each lane.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Wire {
    /// What its effects are known by.
    id: u32,
    strip: usize,
    /// The first on its strip, which has the strip's own samples and what's in it.
    first: bool,
    /// The last on its strip, which is what's heard of it.
    last: bool,
    /// The last on its strip or its lane. The others leave their sound for the lanes that come after them.
    ends: bool,
    /// The node that a lane takes its sound from, which is after it.
    from: Option<usize>,
    /// The node it's added to, which is before it.
    into: Option<usize>,
    /// How loud it is when it goes on, and what it sends.
    gains: Sides,
    sends: [Sides; BUSES],
}

/// The nodes for these strips. Each one's sound is ready before any that need it, going from the last to the first.
fn wires(mix: &Mix) -> Vec<Wire> {
    let mut all: Vec<Wire> = Vec::with_capacity(mix.strips.len());
    let mut firsts = Vec::with_capacity(mix.strips.len());
    for (i, strip) in mix.strips.iter().enumerate() {
        let end = Wire { id: strip.id, strip: i, first: false, last: true, ends: true, from: None, into: strip.into.map(|up| firsts[up]), gains: strip.gains, sends: strip.sends };
        let first = lay(&mut all, end, &strip.splits);
        all[first].first = true;
        firsts.push(first);
    }
    all
}

/// Adds the nodes of a strip or a lane that ends like this, and says which is its first. That has the `id` it came with.
fn lay(all: &mut Vec<Wire>, end: Wire, splits: &[Split]) -> usize {
    let id = |after: usize| if after == 0 { end.id } else { splits[after - 1].id };
    all.push(Wire { id: id(splits.len()), ..end });
    for (n, split) in splits.iter().enumerate().rev() {
        let after = all.len() - 1;
        let plain = Wire { last: false, sends: Default::default(), into: None, ..end };
        let heads: Vec<usize> = split.lanes.iter().map(|lane| lay(all, Wire { id: lane.id, into: Some(after), gains: lane.gains, ..plain }, &lane.splits)).collect();
        let before = all.len();
        heads.into_iter().for_each(|head| all[head].from = Some(before));
        all.push(Wire { id: id(n), ends: false, gains: [1.0; 2], ..plain });
    }
    all.len() - 1
}

/// A track or a group with its effects, or a part of one.
struct Node {
    effects: Option<Box<dyn Effects>>,
    change: Option<Change>,
    sound: [Vec<f32>; 2],
    back: [Vec<f32>; 2],
    at: usize,
    /// The plugins have started to give sound back, and how much of it is heard.
    ready: bool,
    /// How many frames they've been given.
    given: usize,
    mix: f32,
    /// Its own samples, which wait for what's in it. Then all of it before the effects, and after them.
    own: Past,
    inside: Past,
    out: Past,
    /// Where each of those is read: the last one on its way up, and on its way to A and B.
    taps: [Tap; 4],
    /// How late the effects are, when everything in it has come, and when it leaves.
    late: usize,
    arrives: usize,
    leaves: usize,
    up: usize,
    /// How long its own samples wait, and what it sends to A and B.
    own_waits: usize,
    sends_wait: usize,
    /// What the tracks in it have come to.
    fed: Frame,
    /// How loud it is now, and was when that was last changed.
    gains: Sides,
    sends: [Sides; BUSES],
    was: (Sides, [Sides; BUSES]),
}

impl Node {
    fn new(wire: &Wire) -> Self {
        let empty = || [vec![0.0; MOST], vec![0.0; MOST]];
        let Wire { gains, sends, .. } = *wire;
        Self {
            effects: None, change: None, sound: empty(), back: empty(), at: 0, ready: false, given: 0, mix: 0.0, own: if wire.first { Past::new() } else { Past { held: Vec::new(), at: 0 } }, inside: Past::new(), out: Past::new(), taps: Default::default(),
            late: 0, arrives: 0, leaves: 0, up: 0, own_waits: 0, sends_wait: 0, fed: [0.0; 2], gains, sends, was: (gains, sends),
        }
    }

    /// Makes a change that's waiting, now that the old plugins can't be heard.
    fn land(&mut self) {
        let Some(Change { to, old }) = self.change.take() else { return };
        let _ = old.send(std::mem::replace(&mut self.effects, to));
        self.back.iter_mut().for_each(|side| side.fill(0.0));
        // Those that are never late are heard from the start, and so are synths, as they start with silence.
        self.ready = self.effects.as_ref().is_some_and(|e| e.sure() || e.plays());
        (self.at, self.given, self.mix) = (0, if self.ready { usize::MAX } else { 0 }, f32::from(u8::from(self.ready)));
    }

    fn change(&mut self, change: Change) {
        if let Some(missed) = self.change.replace(change) {
            let _ = missed.old.send(missed.to);
        }
    }

    /// Through the effects, or just as late as they'd be.
    fn run(&mut self, frame: Frame, now: Option<usize>, beat: f64, (run, clock): (f64, f64)) -> Frame {
        if self.change.is_some() && self.mix == 0.0 {
            self.land();
        }
        self.inside.push(frame);
        let plain = self.taps[1].read(&self.inside, self.late);
        let Some(effects) = &mut self.effects else { return plain };
        let size = effects.size().clamp(1, MOST);
        if self.at == 0 {
            // What gets here now was on the tracks a little while ago.
            let at = now.map_or(0, |at| at.saturating_sub(self.arrives)) as f64 / beat;
            let ago = self.arrives as f64;
            effects.place(Beat { at, tempo: 60.0 * f64::from(SAMPLE_RATE) / beat, playing: now.is_some(), run: run - ago / beat, clock: clock - ago / f64::from(SAMPLE_RATE) });
        }
        if effects.plays() {
            return self.play(plain);
        }
        // One bad number from a plugin would silence everything after it for good.
        let back = [self.back[0][self.at], self.back[1][self.at]].map(|s| if s.is_finite() { s } else { 0.0 });
        // What they get comes up from nothing, as it does when anything starts.
        let ease = if self.given < HELD { (self.given as f32 * GLIDE).min(1.0) } else { 1.0 };
        self.given = self.given.saturating_add(1);
        for (side, s) in self.sound.iter_mut().zip(frame) {
            side[self.at] = s * ease;
        }
        self.at += 1;
        if self.at == size {
            self.at = 0;
            let [left, right] = &mut self.back;
            self.ready |= effects.run([&self.sound[0][..size], &self.sound[1][..size]], [&mut left[..size], &mut right[..size]]);
        }
        // They have nothing to say until the first of it has been all the way through.
        if self.ready && self.given > self.late + (1.0 / GLIDE) as usize && self.change.is_none() {
            if self.mix < 1.0 {
                self.mix = if self.mix > 0.999 { 1.0 } else { self.mix + (1.0 - self.mix) * FOLLOW };
            }
        } else {
            self.mix = if self.mix < 1e-3 { 0.0 } else { self.mix - self.mix * FOLLOW };
        }
        blend(plain, back, self.mix)
    }
}

impl Node {
    /// What a synth plays, beside the plain sound. It isn't given any, so it doesn't have to wait until there's enough.
    fn play(&mut self, plain: Frame) -> Frame {
        let Some(effects) = &mut self.effects else { return plain };
        let size = effects.size().clamp(1, MOST);
        if self.at == 0 {
            let [left, right] = &mut self.back;
            effects.run([&[], &[]], [&mut left[..size], &mut right[..size]]);
        }
        let back = [self.back[0][self.at], self.back[1][self.at]].map(|s| if s.is_finite() { s } else { 0.0 });
        self.at = (self.at + 1) % size;
        if self.change.is_none() {
            self.mix = if self.mix > 0.999 { 1.0 } else { self.mix + (1.0 - self.mix) * FOLLOW };
        } else {
            self.mix = if self.mix < 1e-3 { 0.0 } else { self.mix - self.mix * FOLLOW };
        }
        [plain[0] + back[0] * self.mix, plain[1] + back[1] * self.mix]
    }
}

/// How loud each track is, by its number, for whoever is looking.
pub struct Levels(Vec<(u32, [AtomicU32; 2])>);

impl Levels {
    pub fn all(&self) -> Vec<Frame> {
        self.0.iter().map(|(_, level)| level.each_ref().map(|l| f32::from_bits(l.load(Relaxed)))).collect()
    }

    /// So the meters don't drop when the tracks change.
    pub fn begin_as(&self, last: &Levels) {
        for (i, (id, level)) in self.0.iter().enumerate() {
            let same = last.0.get(i).filter(|(was, _)| was == id).or_else(|| last.0.iter().find(|(was, _)| was == id));
            if let Some((_, was)) = same {
                level.iter().zip(was).for_each(|(l, w)| l.store(w.load(Relaxed), Relaxed));
            }
        }
    }
}

/// What a score needs while it plays: somewhere to add its tracks up, and with `wired`, somewhere for the effects
/// on them. It's made along with the score, however many tracks that has, and the one before is sent back.
pub struct Room {
    pub(crate) tracks: Vec<Frame>,
    /// The same for the last score, while it goes over to this one.
    pub(crate) before: Vec<Frame>,
    /// Where each track was in that.
    from: Vec<usize>,
    /// The frame it's at, while it's playing, and how long a beat is.
    pub(crate) now: Option<usize>,
    pub(crate) beat: f64,
    /// `Beat::run` and `Beat::clock` for this frame.
    pub(crate) runs: (f64, f64),
    /// How loud each has just been.
    pub(crate) levels: Vec<Frame>,
    shown: Arc<Levels>,
    wires: Vec<Wire>,
    nodes: Vec<Node>,
    /// The metronome has to wait as well.
    clicks: Option<Past>,
    tap: Tap,
    /// How late everything is.
    late: usize,
    until: u32,
    over: f32,
    direct: (f32, f32),
    /// How many frames it has been silent for.
    quiet: usize,
    /// A key is down on one of the synths.
    held: bool,
    /// The track that's being played by hand, which doesn't wait for the others.
    pub(crate) live: Option<u32>,
    back: Option<Sender<Box<Room>>>,
}

impl Default for Room {
    fn default() -> Self {
        Self::new(&Mix::default(), false)
    }
}

impl Room {
    pub fn new(mix: &Mix, wired: bool) -> Self {
        let count = mix.strips.len();
        let wires = if wired { wires(mix) } else { Vec::new() };
        let nodes = wires.iter().map(Node::new).collect();
        Self {
            tracks: vec![[0.0; 2]; count], before: Vec::new(), from: vec![NEW; count], now: None, beat: f64::from(SAMPLE_RATE) / 2.0, runs: (0.0, 0.0), levels: vec![[0.0; 2]; count], shown: Arc::new(Levels(mix.strips.iter().map(|s| (s.id, Default::default())).collect())), clicks: wired.then(Past::new), wires, nodes,
            tap: Tap::default(), late: 0, until: 0, over: 1.0, direct: (mix.direct, mix.direct), quiet: usize::MAX, held: false, live: None, back: None,
        }
    }

    /// Where to send it once it isn't needed, as letting go of it takes time.
    pub fn back_to(mut self, back: Sender<Box<Room>>) -> Self {
        self.back = Some(back);
        self
    }

    pub fn shown(&self) -> Arc<Levels> {
        self.shown.clone()
    }
    pub(crate) fn show(&self) {
        for ((_, shown), now) in self.shown.0.iter().zip(&self.levels) {
            shown.iter().zip(now).for_each(|(s, n)| s.store(n.to_bits(), Relaxed));
        }
    }

    pub(crate) fn go_back(mut self: Box<Self>) {
        if let Some(back) = self.back.take() {
            let _ = back.send(self);
        }
    }

    pub fn wired(&self) -> bool {
        self.clicks.is_some()
    }
    pub(crate) fn late(&self) -> usize {
        self.late
    }
    /// `Beat::run` and `Beat::clock` for what's heard now.
    pub(crate) fn runs(&self) -> (f64, f64) {
        let ago = self.late as f64;
        (self.runs.0 - ago / self.beat, self.runs.1 - ago / f64::from(SAMPLE_RATE))
    }
    /// Something may still be ringing.
    pub(crate) fn sounding(&self) -> bool {
        self.wired() && (self.held || self.quiet <= self.late + HOLD)
    }
    /// Presses or lets go of a key on the synth that's on this track or lane. See `Effects::note`.
    pub(crate) fn note(&mut self, id: u32, key: u8, loud: f32) {
        let Some((_, node)) = self.wires.iter().zip(&mut self.nodes).find(|(w, _)| w.id == id) else { return };
        // One that's on its way is the one that'll be heard.
        let coming = node.change.as_mut().and_then(|c| c.to.as_mut());
        let Some(effects) = coming.or(node.effects.as_mut()).filter(|e| e.plays()) else { return };
        effects.note(key, loud);
        if loud > 0.0 {
            // It may have been resting, and this has to wake it.
            (self.held, self.quiet) = (true, 0);
        }
    }
    /// See `Turn::Wake`.
    pub(crate) fn wake(&mut self, id: u32) {
        let Some((_, node)) = self.wires.iter().zip(&self.nodes).find(|(w, _)| w.id == id) else { return };
        let coming = node.change.as_ref().and_then(|c| c.to.as_ref());
        if coming.or(node.effects.as_ref()).is_some_and(|e| e.plays()) {
            (self.held, self.quiet) = (true, 0);
        }
    }
    pub(crate) fn hands_off(&mut self) {
        for node in &mut self.nodes {
            node.effects.iter_mut().chain(node.change.iter_mut().filter_map(|c| c.to.as_mut())).for_each(|e| e.hands_off());
        }
    }
    pub(crate) fn rest(&mut self) {
        self.quiet = usize::MAX;
        self.nodes.iter_mut().for_each(Node::land);
    }

    /// Puts other effects on a track or a lane, or gives them straight back if it isn't here.
    pub(crate) fn change(&mut self, id: u32, change: Change) -> Result<(), Change> {
        match self.wires.iter().zip(&mut self.nodes).find(|(w, _)| w.id == id) {
            Some((_, node)) => node.change(change),
            None => return Err(change),
        }
        if !self.sounding() {
            self.nodes.iter_mut().for_each(Node::land);
        }
        Ok(())
    }

    /// Whether it can go from one score to the other without going quiet, which it can't if a track goes away, or
    /// into another group, or its sound goes other ways.
    pub(crate) fn fits(&self, was: &Mix, to: &Room, mix: &Mix) -> bool {
        if self.wired() && !to.wired() {
            return false; // it isn't late any more
        }
        let group = |mix: &Mix, i: usize| mix.strips[i].into.map(|up| mix.strips[up].id);
        (0..was.strips.len()).all(|i| place(mix, was.strips[i].id, i).is_some_and(|now| group(was, i) == group(mix, now) && Split::same(&was.strips[i].splits, &mix.strips[now].splits)))
    }

    /// Carries on from what the last score had. If it's to `glide`, it goes over a little at a time.
    pub(crate) fn follow(&mut self, last: &mut Room, was: &Mix, mix: &Mix, glide: bool) {
        std::mem::swap(&mut self.before, &mut last.tracks);
        self.runs = last.runs;
        for (i, strip) in mix.strips.iter().enumerate() {
            let from = place(was, strip.id, i).filter(|from| *from < last.levels.len());
            self.from[i] = from.unwrap_or(NEW);
            if let Some(from) = from {
                self.levels[i] = last.levels[from];
            }
        }
        for (i, (wire, node)) in self.wires.iter().zip(&mut self.nodes).enumerate() {
            // It's most likely where it was.
            let at = Some(i).filter(|i| last.wires.get(*i).is_some_and(|w| w.id == wire.id)).or_else(|| last.wires.iter().position(|w| w.id == wire.id));
            if let Some(at) = at {
                std::mem::swap(node, &mut last.nodes[at]);
            } else if let Some(from) = self.from.get(wire.strip).filter(|from| **from != NEW && wire.last) {
                (node.gains, node.sends) = (was.strips[*from].gains, was.strips[*from].sends);
            }
            (node.was, node.fed) = ((node.gains, node.sends), [0.0; 2]);
        }
        if self.wired() && last.wired() {
            std::mem::swap(&mut self.clicks, &mut last.clicks);
            (self.tap, self.late, self.quiet, self.held) = (last.tap, last.late, last.quiet, last.held);
        }
        self.direct.0 = if last.wired() { last.direct.1 } else { was.direct };
        self.over = if glide { 0.0 } else { 1.0 };
        self.until = 0;
    }

    /// The last score's sound, part of the way over to this one's, on the tracks that were in both.
    pub(crate) fn blend(&mut self, over: Option<f32>, ease: f32) {
        let Some(over) = over else {
            if ease < 1.0 {
                self.tracks.iter_mut().flatten().for_each(|s| *s *= ease);
            }
            return;
        };
        for (now, from) in self.tracks.iter_mut().zip(&self.from) {
            let before = self.before.get(*from).copied().unwrap_or_default();
            *now = blend(before, *now, over).map(|s| s * ease);
        }
    }

    /// Works out how long each has to wait for the others.
    fn time(&mut self) {
        self.nodes.iter_mut().for_each(|n| n.arrives = 0);
        self.late = 0;
        for i in (0..self.nodes.len()).rev() {
            let wire = self.wires[i];
            if let Some(from) = wire.from {
                self.nodes[i].arrives = self.nodes[from].leaves;
            }
            let node = &mut self.nodes[i];
            node.late = node.effects.as_ref().map_or(0, |e| e.late());
            node.leaves = node.arrives + node.late;
            let leaves = node.leaves;
            self.late = self.late.max(leaves);
            if let Some(up) = wire.into {
                self.nodes[up].arrives = self.nodes[up].arrives.max(leaves);
            }
        }
        for i in 0..self.nodes.len() {
            let node = &self.nodes[i];
            let up = self.wires[i].into.map_or(self.late, |up| self.nodes[up].arrives) - node.leaves;
            let (own_waits, sends_wait) = (node.arrives, self.late - node.leaves);
            (self.nodes[i].up, self.nodes[i].own_waits, self.nodes[i].sends_wait) = (up, own_waits, sends_wait);
        }
        if let Some(live) = self.live {
            self.hurry(live);
        }
    }

    /// Lets a track go straight on, and the groups it's in, with whatever is being played on it by hand. The samples on
    /// it and everything else in those groups wait before they get there instead, so they stay with the rest.
    fn hurry(&mut self, live: u32) {
        let Some(track) = self.wires.iter().find(|w| w.first && w.id == live).map(|w| w.strip) else { return };
        let last = |wires: &[Wire], strip: usize| wires.iter().position(|w| w.last && w.strip == strip);
        let up = |wires: &[Wire], strip: usize| last(wires, strip).and_then(|i| wires[i].into).map(|i| wires[i].strip);
        let mut above = Some(track);
        while let Some(top) = above {
            let Some(end) = last(&self.wires, top) else { return };
            let saved = std::mem::take(&mut self.nodes[end].up);
            // What's saved here has to be waited for by all that comes in on the way.
            let (mut on, mut from) = (Some(track), None);
            while let Some(strip) = on {
                for (i, wire) in self.wires.iter().enumerate() {
                    let node = &mut self.nodes[i];
                    if wire.strip == strip {
                        node.own_waits += if wire.first { saved } else { 0 };
                        node.sends_wait = node.sends_wait.saturating_sub(if wire.last { saved } else { 0 });
                    } else if wire.last && Some(wire.strip) != from && wire.into.is_some_and(|to| self.wires[to].strip == strip) {
                        node.up += saved;
                    }
                }
                from = Some(strip);
                on = if strip == top { None } else { up(&self.wires, strip) };
            }
            above = up(&self.wires, top);
        }
    }

    /// Everything is where it should be from the start, as nobody has heard anything yet.
    pub(crate) fn settle(&mut self) {
        self.rest();
        self.snap();
    }

    /// Has everything wait as long as it should at once, for when it can't be heard.
    pub(crate) fn snap(&mut self) {
        self.time();
        let there = |at| Tap { now: at, to: at, over: 0.0 };
        self.tap = there(self.late);
        for node in &mut self.nodes {
            node.taps = [node.own_waits, node.late, node.up, node.sends_wait].map(there);
        }
        (self.over, self.until) = (1.0, 0);
    }

    /// Puts these on the tracks and lanes with these numbers, before anything has played.
    pub(crate) fn fill(&mut self, effects: Vec<(u32, Box<dyn Effects>)>) {
        for (id, to) in effects {
            let _ = self.change(id, Change { to: Some(to), old: std::sync::mpsc::channel().0 });
        }
        self.settle();
    }

    /// Forgets all the sound that's in it.
    pub(crate) fn clear(&mut self) {
        let pasts = self.nodes.iter_mut().flat_map(|n| [&mut n.own, &mut n.inside, &mut n.out]).chain(&mut self.clicks);
        pasts.for_each(|p| p.held.fill([0.0; 2]));
        self.rest();
    }

    /// The metronome, as late as everything else.
    pub(crate) fn click(&mut self, click: f32) -> f32 {
        let Some(clicks) = &mut self.clicks else { return click };
        clicks.push([click; 2]);
        self.tap.read(clicks, self.late)[0]
    }

    /// Adds up what's in `tracks`, through all the effects.
    pub(crate) fn sum(&mut self, mix: &Mix, ease: f32) -> Sum {
        if self.until == 0 {
            self.time();
            self.until = EVERY;
            self.held = self.nodes.iter().any(|n| n.effects.as_ref().is_some_and(|e| e.held()));
        }
        self.until -= 1;
        if let Some(at) = self.now {
            self.runs.0 = at as f64 / self.beat;
        }
        self.over = (self.over + ease).min(1.0);
        let part = self.over;
        let mut sum = Sum::default();
        // From the bottom, as whatever is in a group is under it.
        for i in (0..self.nodes.len()).rev() {
            let wire = self.wires[i];
            let (above, rest) = self.nodes.split_at_mut(i);
            let (node, below) = rest.split_first_mut().expect("it's one of them");
            let mut sound = std::mem::take(&mut node.fed);
            if let Some(from) = wire.from {
                sound = below[from - i - 1].out.ago(0);
            } else if wire.first {
                node.own.push(self.tracks[wire.strip]);
                add(&mut sound, node.taps[0].read(&node.own, node.own_waits));
            }
            let sound = node.run(sound, self.now, self.beat, self.runs);
            node.out.push(sound);
            let Wire { gains, sends, .. } = wire;
            (node.gains, node.sends) = if part < 1.0 { (blend(node.was.0, gains, part), std::array::from_fn(|b| blend(node.was.1[b], sends[b], part))) } else { (gains, sends) };
            if !wire.ends {
                continue; // its lanes take it from here
            }
            let out = with(node.taps[2].read(&node.out, node.up), node.gains);
            if wire.last {
                let sent = node.taps[3].read(&node.out, node.sends_wait);
                for (bus, gains) in sum.sends.iter_mut().zip(node.sends) {
                    add(bus, with(sent, gains));
                }
                louder(&mut self.levels[wire.strip], out);
            }
            add(wire.into.map_or(&mut sum.direct, |up| &mut above[up].fed), out);
        }
        self.runs = (self.runs.0 + 1.0 / self.beat, self.runs.1 + 1.0 / f64::from(SAMPLE_RATE));
        self.direct.1 = self.direct.0 + (mix.direct - self.direct.0) * part;
        sum.direct = sum.direct.map(|s| s * self.direct.1);
        let heard = sum.direct.iter().chain(sum.sends.iter().flatten()).chain(self.tracks.iter().flatten()).any(|s| s.abs() > SILENT);
        self.quiet = if heard { 0 } else { self.quiet.saturating_add(1) };
        sum
    }
}

pub(crate) fn louder(meter: &mut Frame, frame: Frame) {
    *meter = [meter[0].max(frame[0].abs()), meter[1].max(frame[1].abs())];
}

/// Where a track is, which is most likely where it was.
fn place(mix: &Mix, id: u32, likely: usize) -> Option<usize> {
    if mix.strips.get(likely).is_some_and(|s| s.id == id) {
        return Some(likely);
    }
    mix.strips.iter().position(|s| s.id == id)
}

impl Score {
    /// Somewhere for it to play. With `wired`, there can be effects on its tracks.
    pub fn room(&self, wired: bool) -> Room {
        Room { beat: self.beat(), ..Room::new(self.mix(), wired) }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::channel;

    use super::*;
    use crate::{
        console::{Bus, Effect, Lane, Strip},
        score::{Clip, Ending, Player, Turn},
    };

    /// Turns the sound up or down, and gives it back this much later than it has to.
    struct Slow {
        size: usize,
        after: usize,
        gain: f32,
        held: Vec<Frame>,
        told: Option<Arc<std::sync::Mutex<Vec<Beat>>>>,
        sure: bool,
    }
    impl Slow {
        fn new(size: usize, after: usize, gain: f32) -> Box<Self> {
            Box::new(Self { size, after, gain, held: vec![[0.0; 2]; after], told: None, sure: true })
        }
    }
    impl Effects for Slow {
        fn size(&self) -> usize {
            self.size
        }
        fn late(&self) -> usize {
            self.size + self.after
        }
        fn run(&mut self, sound: [&[f32]; 2], [left, right]: [&mut [f32]; 2]) -> bool {
            self.held.extend(sound[0].iter().zip(sound[1]).map(|(l, r)| [*l, *r]));
            for (i, f) in self.held.drain(..self.size).enumerate() {
                (left[i], right[i]) = (f[0] * self.gain, f[1] * self.gain);
            }
            true
        }
        fn sure(&self) -> bool {
            self.sure
        }
        fn place(&mut self, beat: Beat) {
            if let Some(told) = &self.told {
                told.lock().unwrap().push(beat);
            }
        }
    }
    /// One that's heard once it gives something back, as they are while it plays.
    fn live(size: usize, after: usize) -> Box<Slow> {
        Box::new(Slow { sure: false, ..*Slow::new(size, after, 1.0) })
    }

    fn strip(id: u32, into: Option<usize>) -> Strip {
        Strip { id, into, ..Strip::default() }
    }
    /// A short sound at the same time on each of these tracks, and all of them go round.
    fn score(strips: Vec<Strip>, on: &[usize]) -> Arc<Score> {
        let sound = Arc::new(vec![[4_096i16; 2]; 2_000]);
        let clips = on.iter().map(|t| Clip { sound: sound.clone(), track: *t, at: 10_000, len: 2_000, every: 2_000, skip: 0 }).collect();
        Arc::new(Score::new(clips, 30_000, 10_000.0, Mix { strips, ..Mix::default() }, true))
    }
    fn play(player: &mut Player, frames: usize) -> Vec<f32> {
        (0..frames).map(|_| player.next()[0]).collect()
    }
    fn give(player: &mut Player, id: u32, to: Box<dyn Effects>) -> std::sync::mpsc::Receiver<Option<Box<dyn Effects>>> {
        let (old, back) = channel();
        player.obey(Turn::Effects { id, change: Change { to: Some(to), old } });
        back
    }
    fn load(player: &mut Player, score: &Arc<Score>) {
        let room = Box::new(score.room(true));
        player.obey(Turn::Load(score.clone(), room));
    }
    fn smooth(all: &[f32], step: f32) {
        let most = all.windows(2).map(|w| (w[0] - w[1]).abs()).fold(0.0, f32::max);
        assert!(most < step, "it clicks: {most}");
    }

    #[test]
    fn tracks_with_effects_stay_in_time_with_the_rest() {
        // The first two are a group and a track in it, each with effects, and the last is a track without any.
        let score = score(vec![strip(7, None), strip(8, Some(0)), strip(9, Some(0)), strip(4, None)], &[0, 1, 2, 3]);
        let mut player = Player::default();
        load(&mut player, &score);
        give(&mut player, 7, Slow::new(256, 100, 0.5));
        give(&mut player, 8, Slow::new(256, 31, 2.0));
        player.obey(Turn::Play { at: 0 });
        let heard = play(&mut player, 30_000);
        let late = 256 + 100 + 256 + 31;
        // Its own, one that's twice as loud and a plain one go at half through the group, and then there's the last.
        let level = 0.125 * ((1.0 + 2.0 + 1.0) * 0.5 + 1.0);
        assert!(heard[..10_000 + late].iter().all(|s| *s == 0.0), "nothing comes early");
        assert!((heard[10_000 + late] - level).abs() < 1e-5 && (heard[11_000 + late] - level).abs() < 1e-5, "all of it comes together, at {level}, not {}", heard[10_000 + late]);
        assert!(heard[12_000 + late..].iter().all(|s| s.abs() < 1e-5));
        assert_eq!(player.place() as usize, 30_000 - late + 1, "and it says it's where it's heard");
    }

    #[test]
    fn what_is_saved_is_what_was_heard_from_the_very_start() {
        let mut mix = Mix { strips: vec![strip(1, None), strip(2, Some(0)), strip(3, None)], ..Mix::default() };
        mix.strips[1].sends[1] = [0.5; 2];
        mix.buses[1] = Bus { effect: Effect::Delay { seconds: 0.4, again: 0.3, tone: 1.0, cross: false }, gains: [1.0; 2] };
        let clips = || (0..3).map(|track| Clip { sound: Arc::new((0..9_000).map(|i| [((i as f32 * 0.05).sin() * 9_000.0) as i16; 2]).collect()), track, at: 3_000 * track, len: 20_000, every: 9_000, skip: 0 }).collect::<Vec<_>>();
        let score = Score::new(clips(), 40_000, 10_000.0, mix, true);
        for ending in [Ending::Ring, Ending::Round, Ending::Cut] {
            let plain = score.render(ending);
            let with = score.render_with(ending, vec![(2, Slow::new(512, 77, 1.0)), (3, Slow::new(512, 0, 1.0))]);
            assert!(with.len().abs_diff(plain.len()) < 3, "{ending:?}: {} and {}", with.len(), plain.len());
            let apart = with.iter().zip(&plain).map(|(a, b)| (a[0] - b[0]).abs()).fold(0.0, f32::max);
            assert!(apart < 2e-3, "{ending:?} is {apart} apart");
        }
    }

    #[test]
    fn effects_stay_with_their_track_when_it_moves_and_go_when_it_goes() {
        let first = score(vec![strip(1, None), strip(2, None)], &[0]);
        let mut player = Player::default();
        load(&mut player, &first);
        give(&mut player, 1, Slow::new(64, 0, 3.0));
        player.obey(Turn::Play { at: 0 });
        play(&mut player, 10_300);
        // Now it's under the other one.
        let moved = score(vec![strip(2, None), strip(1, None)], &[1]);
        load(&mut player, &moved);
        let heard = play(&mut player, 500);
        assert!(heard.iter().all(|s| (s - 0.375).abs() < 1e-4), "nobody can tell");
        // And now it's gone, so its effects come back with the room it was in.
        let (send, back) = channel();
        let gone = score(vec![strip(2, None)], &[0]);
        player.obey(Turn::Load(gone.clone(), Box::new(gone.room(true).back_to(send))));
        let heard = play(&mut player, 400);
        assert!((heard[399] - 0.125).abs() < 1e-4, "{}", heard[399]);
        smooth(&heard, 0.01);
        // Without any effects at all it's as it was before.
        player.obey(Turn::load(gone.clone()));
        smooth(&play(&mut player, 90), 0.01);
        play(&mut player, 400);
        assert_eq!(player.next()[0], 0.0625 * 2.0);
        assert!(back.try_recv().is_ok());
    }

    #[test]
    fn effects_come_and_go_while_it_plays_without_a_click() {
        let long = Arc::new((0..200_000).map(|i| [((i as f32 * 0.02).sin() * 8_000.0) as i16; 2]).collect::<Vec<_>>());
        let score = |gain: f32| Arc::new(Score::new((0..2).map(|track| Clip { sound: long.clone(), track, at: 0, len: 200_000, every: 200_000, skip: 0 }).collect(), 200_000, 10_000.0, Mix { strips: vec![strip(1, None), Strip { gains: [gain; 2], ..strip(2, None) }], ..Mix::default() }, true));
        let mut player = Player::default();
        let scores = [score(1.0), score(1.0), score(0.3), score(0.9)];
        player.obey(Turn::load(scores[0].clone()));
        player.obey(Turn::Play { at: 0 });
        let mut heard = play(&mut player, 5_000);
        load(&mut player, &scores[1]);
        heard.extend(play(&mut player, 3_000));
        let back = give(&mut player, 1, live(128, 900));
        heard.extend(play(&mut player, 5_000));
        load(&mut player, &scores[2]);
        heard.extend(play(&mut player, 40));
        load(&mut player, &scores[3]);
        heard.extend(play(&mut player, 5_000));
        let other = give(&mut player, 1, live(256, 10));
        heard.extend(play(&mut player, 9_000));
        let (old, _) = channel();
        player.obey(Turn::Effects { id: 1, change: Change { to: None, old } });
        heard.extend(play(&mut player, 9_000));
        smooth(&heard, 0.035);
        assert!(matches!(back.try_iter().collect::<Vec<_>>()[..], [None, ..]) && other.try_iter().count() == 1, "each comes back once it isn't needed");
        // Nothing has that number, so they come straight back.
        assert!(matches!(give(&mut player, 99, Slow::new(64, 0, 1.0)).try_recv(), Ok(Some(_))));
        player.obey(Turn::Stop);
        play(&mut player, 200_000);
        assert!(!player.sounding() && player.levels().iter().flatten().all(|l| *l == 0.0));
    }

    /// Gives out a steady sound while a key is down, this many frames after it was pressed.
    struct Synth {
        size: usize,
        behind: usize,
        keys: u32,
        coming: std::collections::VecDeque<f32>,
    }
    impl Synth {
        fn new(size: usize, behind: usize) -> Box<Self> {
            Box::new(Self { size, behind, keys: 0, coming: vec![0.0; behind].into() })
        }
    }
    impl Effects for Synth {
        fn size(&self) -> usize {
            self.size
        }
        fn late(&self) -> usize {
            self.behind
        }
        fn run(&mut self, sound: [&[f32]; 2], [left, right]: [&mut [f32]; 2]) -> bool {
            assert!(sound[0].is_empty() && left.len() == self.size);
            for (l, r) in left.iter_mut().zip(right) {
                self.coming.push_back(if self.keys > 0 { 0.25 } else { 0.0 });
                (*l, *r) = (self.coming[0], self.coming[0]);
                self.coming.pop_front();
            }
            true
        }
        fn plays(&self) -> bool {
            true
        }
        fn note(&mut self, _key: u8, loud: f32) {
            self.keys = if loud > 0.0 { self.keys + 1 } else { self.keys.saturating_sub(1) };
        }
        fn hands_off(&mut self) {
            self.keys = 0;
        }
        fn held(&self) -> bool {
            self.keys > 0
        }
    }

    #[test]
    fn a_synth_is_heard_while_everything_is_stopped() {
        let score = score(vec![strip(1, None), strip(2, None)], &[0, 1]);
        let mut player = Player::default();
        load(&mut player, &score);
        give(&mut player, 1, Synth::new(160, 480));
        give(&mut player, 2, Slow::new(256, 3_000, 1.0));
        player.obey(Turn::Live(Some(1)));
        // It's been quiet for so long that nothing is being worked out any more.
        play(&mut player, 200_000);
        assert!(!player.sounding());
        player.obey(Turn::Note { id: 1, key: 60, loud: 0.8 });
        let heard = play(&mut player, 2_000);
        let first = heard.iter().position(|s| *s > 0.0).unwrap();
        assert!(first <= 480 + 160, "it comes after {first}, and doesn't wait for the other track's effects");
        assert!(heard[1_999] > 0.24, "{}", heard[1_999]);
        // As long as the key is down it goes on, and then it ends.
        play(&mut player, 400_000);
        assert!(player.next()[0] > 0.24);
        player.obey(Turn::Note { id: 1, key: 60, loud: 0.0 });
        play(&mut player, 200_000);
        assert!(!player.sounding());
        // Letting go of the keyboard lets go of its keys, and keys for tracks without a synth do nothing.
        player.obey(Turn::Note { id: 1, key: 60, loud: 0.8 });
        player.obey(Turn::Note { id: 2, key: 60, loud: 0.8 });
        play(&mut player, 1_000);
        player.obey(Turn::Live(None));
        assert_eq!(play(&mut player, 10_000)[9_999], 0.0);
    }

    #[test]
    fn a_synth_is_heard_when_it_is_played_from_its_own_window() {
        let score = score(vec![strip(1, None), strip(2, None)], &[0, 1]);
        let mut player = Player::default();
        load(&mut player, &score);
        // This one says it's held, as one with a window does, and nobody has sent it a note.
        let mut synth = Synth::new(160, 480);
        synth.note(60, 0.8);
        give(&mut player, 1, synth);
        give(&mut player, 2, Slow::new(256, 100, 1.0));
        play(&mut player, 200_000);
        assert!(!player.sounding());
        player.obey(Turn::Wake(2));
        assert!(!player.sounding(), "only synths are woken");
        player.obey(Turn::Wake(1));
        play(&mut player, 400_000);
        assert!(player.sounding() && player.next()[0] > 0.24);
        player.obey(Turn::Live(None));
        play(&mut player, 200_000);
        assert!(!player.sounding());
    }

    #[test]
    fn samples_stay_in_time_beside_a_synth_that_is_played_live() {
        // A group with a slow effect, in which one track has a synth and another has nothing, and a slower track beside it.
        let score = score(vec![strip(7, None), strip(8, Some(0)), strip(9, Some(0)), strip(4, None)], &[0, 1, 2, 3]);
        let late = (256 + 100 + 480).max(256 + 3_000);
        for live in [None, Some(8), Some(7), Some(4), Some(99)] {
            let mut player = Player::default();
            load(&mut player, &score);
            give(&mut player, 7, Slow::new(256, 100, 1.0));
            give(&mut player, 8, Synth::new(160, 480));
            give(&mut player, 4, Slow::new(256, 3_000, 1.0));
            player.obey(Turn::Live(live));
            player.obey(Turn::Play { at: 0 });
            let mut heard = play(&mut player, 14_000);
            assert!(heard[..10_000 + late].iter().all(|s| *s == 0.0), "{live:?}: nothing comes early");
            assert!((heard[10_000 + late] - 0.5).abs() < 1e-5, "{live:?}: all of it comes together, not {}", heard[10_000 + late]);
            heard.extend(play(&mut player, 3_000));
            assert!(heard[12_000 + late..].iter().all(|s| s.abs() < 1e-5));
            player.obey(Turn::Note { id: 8, key: 60, loud: 1.0 });
            let heard = play(&mut player, 5_000);
            let first = heard.iter().position(|s| *s > 1e-4).unwrap();
            let most = if live == Some(8) { 480 + 160 + 256 + 100 } else { late + 160 };
            assert!(first <= most && (live == Some(8) || first >= late), "{live:?}: {first}");
        }
    }

    fn lane(id: u32, gain: f32) -> Lane {
        Lane { id, gains: [gain; 2], splits: Vec::new() }
    }

    #[test]
    fn lanes_are_added_together_in_time() {
        // Through one effect, then three ways of which one is plain and one is silent, and then through another. It's
        // in a group that goes two ways itself, and there's a plain track beside them.
        let three = Split { id: 20, lanes: vec![lane(21, 1.0), lane(22, 0.5), lane(23, 0.0)] };
        let two = Split { id: 30, lanes: vec![lane(31, 0.5), lane(32, 0.25)] };
        let score = score(vec![Strip { splits: vec![two], gains: [0.5; 2], ..strip(1, None) }, Strip { splits: vec![three], ..strip(2, Some(0)) }, strip(3, None)], &[0, 1, 2]);
        let mut player = Player::default();
        load(&mut player, &score);
        for (id, after, gain) in [(2, 10, 0.5), (21, 300, 3.0), (23, 700, 9.0), (20, 5, 0.5), (32, 40, 2.0)] {
            give(&mut player, id, Slow::new(256, after, gain));
        }
        player.obey(Turn::Play { at: 0 });
        let heard = play(&mut player, 30_000);
        let late = (256 + 10) + (256 + 700) + (256 + 5) + (256 + 40);
        // The track comes to (3 + 0.5) / 4, and the group's own is 1. The group adds up to all of that, at half.
        let level = 0.125 * ((0.875 + 1.0) * 0.5 + 1.0);
        assert!(heard[..10_000 + late].iter().all(|s| *s == 0.0), "nothing comes early");
        assert!((heard[10_000 + late] - level).abs() < 1e-5 && (heard[11_800 + late] - level).abs() < 1e-5, "all of it comes together, at {level}, not {}", heard[10_000 + late]);
        assert!(heard[12_000 + late..].iter().all(|s| s.abs() < 1e-5));
        player.show();
        assert_eq!(player.levels().len(), 3, "only the tracks have meters");
    }

    #[test]
    fn a_lane_can_go_several_ways_itself() {
        // A lane with an effect, then a split of its own with a third inside that, and then another effect.
        let inner = Split { id: 40, lanes: vec![lane(41, 1.0), lane(42, 0.5)] };
        let middle = Split { id: 30, lanes: vec![Lane { splits: vec![inner], ..lane(31, 0.5) }, lane(32, 1.0)] };
        let outer = Split { id: 20, lanes: vec![Lane { splits: vec![middle], ..lane(21, 0.5) }, lane(22, 1.0)] };
        let effects = [(1, 9, 1.0), (21, 10, 2.0), (31, 20, 0.5), (41, 700, 3.0), (40, 1, 2.0), (30, 60, 0.5), (22, 5, 1.0)];
        let make = |outer: Split| score(vec![Strip { splits: vec![outer], ..strip(1, None) }, strip(2, None)], &[0, 1]);
        let mut player = Player::default();
        let first = make(outer.clone());
        load(&mut player, &first);
        for (id, after, gain) in effects {
            give(&mut player, id, Slow::new(256, after, gain));
        }
        player.obey(Turn::Play { at: 0 });
        let mut heard = play(&mut player, 11_800);
        let late = 7 * 256 - 256 + 9 + 10 + 20 + 700 + 1 + 60;
        // In the middle it's 2, then 1 on the way in, 3 and a half there, twice that and half of it, beside the 2.
        let level = |inside: f32| 0.125 * ((((inside + 0.5) * 2.0 * 0.5 + 2.0) * 0.5 * 0.5 + 1.0) + 1.0);
        assert!(heard[..10_000 + late.min(1_799)].iter().all(|s| *s == 0.0), "nothing comes early");
        heard.extend(play(&mut player, 1_000));
        assert!((heard[10_000 + late] - level(3.0)).abs() < 1e-5, "all of it comes together, at {}, not {}", level(3.0), heard[10_000 + late]);
        // Turning the innermost one down is only that, and everything else goes on.
        let mut quieter = outer;
        quieter.lanes[0].splits[0].lanes[0].splits[0].lanes[0].gains = [0.0; 2];
        load(&mut player, &make(quieter));
        // It has to come through what's after it first.
        let heard = play(&mut player, 1_400);
        smooth(&heard, 0.01);
        assert!((heard[0] - level(3.0)).abs() < 1e-4 && (heard[1_399] - level(0.0)).abs() < 1e-4, "{} and {}", heard[1_399], level(0.0));
    }

    #[test]
    fn a_split_before_and_after_another_is_the_same_as_what_is_saved() {
        let split = |id| Split { id, lanes: vec![lane(id + 1, 0.5), lane(id + 2, 0.5)] };
        let mix = Mix { strips: vec![Strip { splits: vec![split(10), split(20)], ..strip(1, None) }, strip(2, None)], ..Mix::default() };
        let clips = |track| Clip { sound: Arc::new((0..9_000).map(|i| [((i as f32 * 0.05).sin() * 9_000.0) as i16; 2]).collect()), track, at: 100, len: 20_000, every: 9_000, skip: 0 };
        let make = |mix| Score::new(vec![clips(0), clips(1)], 30_000, 10_000.0, mix, true);
        let plain = make(Mix::of(2)).render(Ending::Round);
        for effects in [vec![], vec![(1, 40), (11, 0), (12, 90), (20, 7), (22, 3)]] {
            let with = make(mix.clone()).render_with(Ending::Round, effects.into_iter().map(|(id, after)| (id, Slow::new(512, after, 1.0) as Box<dyn Effects>)).collect());
            assert_eq!(with.len(), plain.len());
            let apart = with.iter().zip(&plain).map(|(a, b)| (a[0] - b[0]).abs()).fold(0.0, f32::max);
            assert!(apart < 2e-3, "{apart} apart");
        }
    }

    #[test]
    fn lanes_come_and_go_while_it_plays_without_a_click() {
        let long = Arc::new((0..200_000).map(|i| [((i as f32 * 0.02).sin() * 8_000.0) as i16; 2]).collect::<Vec<_>>());
        let score = |lanes: &[(u32, f32)]| {
            let splits = if lanes.is_empty() { Vec::new() } else { vec![Split { id: 9, lanes: lanes.iter().map(|(id, gain)| lane(*id, *gain)).collect() }] };
            let clip = Clip { sound: long.clone(), track: 0, at: 0, len: 200_000, every: 200_000, skip: 0 };
            Arc::new(Score::new(vec![clip], 200_000, 10_000.0, Mix { strips: vec![Strip { splits, ..strip(1, None) }], ..Mix::default() }, true))
        };
        let scores: Vec<_> = [&[][..], &[(5, 1.0)], &[(5, 1.0), (6, 1.0)], &[(5, 0.0), (6, 0.6)], &[(6, 0.6)], &[]].map(score).into();
        let mut player = Player::default();
        load(&mut player, &scores[0]);
        let back = give(&mut player, 1, Slow::new(128, 50, 1.0));
        player.obey(Turn::Play { at: 0 });
        let mut heard = play(&mut player, 5_000);
        let mut kept = Vec::new();
        for score in &scores[1..] {
            load(&mut player, score);
            heard.extend(play(&mut player, 2_000));
            kept.push(give(&mut player, 6, live(128, 300)));
            heard.extend(play(&mut player, 6_000));
        }
        smooth(&heard, 0.04);
        assert!(heard[44_000..].iter().any(|s| s.abs() > 0.1));
        assert!(back.try_iter().count() == 1, "what's on the track itself stays there all along");
        assert!(matches!(kept[0].try_recv(), Ok(Some(_))) && matches!(kept[4].try_recv(), Ok(Some(_))), "there's nowhere to put them without that lane");
    }

    #[test]
    fn effects_know_where_the_beat_is() {
        let score = score(vec![strip(1, None), strip(2, Some(0))], &[1]);
        let mut player = Player::default();
        load(&mut player, &score);
        let told: Arc<std::sync::Mutex<Vec<Beat>>> = Arc::default();
        give(&mut player, 1, Box::new(Slow { told: Some(told.clone()), ..*Slow::new(100, 0, 1.0) }));
        give(&mut player, 2, Slow::new(100, 400, 1.0));
        player.obey(Turn::Play { at: 10_000 });
        play(&mut player, 1_000);
        let told = told.lock().unwrap();
        assert_eq!((told[0].at, told[0].tempo, told[0].playing), (0.95, 264.6, true), "the group hears what was there 500 frames ago");
        assert!((told[9].at - 1.04).abs() < 1e-9);
    }

    #[test]
    fn there_can_be_hundreds_of_tracks() {
        let strips: Vec<_> = (0..300).map(|i| strip(i + 1, None)).collect();
        let score = score(strips, &[0, 150, 299]);
        assert!((score.render(Ending::Cut)[11_000][0] - 0.375).abs() < 1e-6);
        let (mut player, room) = (Player::default(), score.room(true));
        let shown = room.shown();
        player.obey(Turn::Load(score.clone(), Box::new(room)));
        give(&mut player, 300, Slow::new(64, 0, 1.0));
        player.obey(Turn::Play { at: 10_000 });
        let heard = play(&mut player, 500);
        assert!((heard[400] - 0.375).abs() < 1e-5);
        player.show();
        assert!(shown.all().len() == 300 && shown.all()[299][0] > 0.12 && shown.all()[298][0] == 0.0);
    }

    /// Not a test but a measure: `cargo test --release how_long -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn how_long_it_takes() {
        for count in [32, 100] {
            let score = score((0..count).map(|i| strip(i + 1, None)).collect(), &[0]);
            let mut player = Player::default();
            load(&mut player, &score);
            give(&mut player, 1, Slow::new(256, 0, 1.0));
            player.obey(Turn::Play { at: 0 });
            let start = std::time::Instant::now();
            play(&mut player, SAMPLE_RATE as usize * 2);
            println!("{count} tracks take {:.1}% of one core", start.elapsed().as_secs_f32() * 50.0);
        }
    }
}
