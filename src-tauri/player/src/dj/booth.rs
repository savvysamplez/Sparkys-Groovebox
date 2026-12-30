//! Mixing by hand. While the booth is open nothing is chosen or mixed automatically: songs go on
//! two decks when the user puts them there. Opening it takes the song that's playing along, and
//! closing it lets Auto mix carry on from the louder deck.

use super::*;
use crate::library::CUES;
use groovebox_engine::booth::{picture, Act, Mixer, Rules, Taken};

/// How many times a second the picture of a song is worked out.
pub const PICTURE_RATE: usize = 150;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", tag = "do")]
pub enum Press {
    Open { mixer: Mixer },
    Close,
    /// With no side, it goes on a deck that isn't playing.
    Load { side: Option<usize>, song: i64 },
    /// Plays, or pauses if it's playing.
    Play { side: usize },
    Cue { side: usize, down: bool },
    /// Goes to a hot cue, or marks this place if it isn't set.
    Hot { side: usize, slot: usize, down: bool },
    ClearHot { side: usize, slot: usize },
    /// With no beats, it leaves the loop.
    Loop { side: usize, beats: Option<f64> },
    LoopIn { side: usize },
    LoopOut { side: usize },
    Seek { side: usize, at: f64 },
    Hold { side: usize, to: Option<f64> },
    Nudge { side: usize, by: f64 },
    Speed { side: usize, speed: f64 },
    Lock { side: usize, on: bool },
    Sync { side: Option<usize> },
    Mix { mixer: Mixer },
    /// How the user likes the decks to work, which can be said before they're open.
    Rules { rules: Rules },
}

/// A song on one of the decks, for the screen.
#[derive(Clone, Debug, Serialize)]
pub struct InHand {
    #[serde(flatten)]
    pub song: OnDeck,
    /// Which positions refer to it.
    pub number: u32,
    /// When its beats are, and which are the first of a bar.
    pub beats: Vec<f64>,
    pub bars: Vec<bool>,
    /// The places the user has marked to jump to.
    pub cues: [Option<f64>; CUES],
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Hands {
    pub decks: [Option<InHand>; 2],
    /// Songs on their way to each deck.
    pub loading: [Option<i64>; 2],
}

/// How a deck is doing at this moment. Times are in seconds.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct SideNow {
    pub number: u32,
    pub at: f64,
    pub cue: f64,
    pub rate: f64,
    pub speed: f64,
    pub playing: bool,
    pub synced: bool,
    pub locked: bool,
    pub peak: f32,
    /// The ends of its loop. With only the first, it isn't going round yet.
    pub from: Option<f64>,
    pub to: Option<f64>,
}

struct Held {
    number: u32,
    id: i64,
    song: Arc<Song>,
}

type Arrival = (usize, i64, Result<Song, String>);

pub(super) struct Booth {
    sides: [Option<Held>; 2],
    loading: [Option<i64>; 2],
    /// The user put these there, so they can start by themselves if that's how they like it.
    eager: [bool; 2],
    mixer: Mixer,
    number: u32,
    /// The sound thread mustn't be the last to let go of a song, so they're held here until it has.
    lent: Vec<Arc<Song>>,
    arrive: Sender<Arrival>,
    arrivals: Receiver<Arrival>,
    /// The decks that were stopped together, to start together again.
    stopped: [bool; 2],
    /// The louder deck, and which are playing, the last time the screen was told.
    told: (usize, [bool; 2]),
    /// Where the song from last time had got to, until it's on its deck.
    resuming: Option<Place>,
}

impl Desk {
    pub fn sides(&self) -> [SideNow; 2] {
        std::array::from_fn(|i| {
            let s = self.controls.side(i);
            let peak = self.controls.peak(i);
            SideNow { number: s.number, at: s.at / RATE, cue: s.cue / RATE, rate: s.rate, speed: s.speed, playing: s.playing, synced: s.synced, locked: s.locked, peak, from: s.from.map(|f| f / RATE), to: s.to.map(|t| t / RATE) }
        })
    }

    /// The loudness of a loaded song's low, middle and high parts, for drawing it.
    pub fn picture(&self, id: i64) -> Option<Vec<u8>> {
        Some(picture(&self.frames(id)?, PICTURE_RATE))
    }
}

impl Dj {
    fn act(&self, act: Act) {
        let _ = self.commands.send(Command::Booth(act));
    }

    /// The deck that's heard most, if there's a song on either.
    fn front(&self) -> Option<usize> {
        let booth = self.booth.as_ref()?;
        let levels = booth.mixer.levels();
        let loud = |side: &usize| {
            let playing = self.controls.side(*side).playing;
            (playing && levels[*side] > 0.01, playing, levels[*side])
        };
        (0..2).filter(|s| booth.sides[*s].is_some()).max_by(|a, b| loud(a).partial_cmp(&loud(b)).unwrap().then(b.cmp(a)))
    }

    /// How fast the louder deck is going.
    pub(super) fn booth_tempo(&self) -> Option<f64> {
        let side = self.front()?;
        let beats = self.booth.as_ref()?.sides[side].as_ref()?.song.beats.as_ref()?;
        Some(beats.bpm * self.controls.side(side).speed)
    }

    /// The song on the louder deck, and where it has got to.
    pub(super) fn booth_place(&self) -> Option<Place> {
        let side = self.front()?;
        let id = self.booth.as_ref()?.sides[side].as_ref()?.id;
        Some(Place { id: Some(id), seconds: (self.controls.side(side).at / RATE).max(0.0) })
    }

    /// Answers what works differently in the booth, and gives back the rest.
    pub(super) fn answer_in_booth(&mut self, ask: Ask) -> Option<Ask> {
        let playing: [bool; 2] = std::array::from_fn(|i| self.controls.side(i).playing);
        let any = playing.contains(&true);
        match ask {
            Ask::Play(song) => self.press(Press::Load { side: None, song }),
            Ask::Toggle if any => return self.answer_in_booth(Ask::Pause),
            Ask::Resume | Ask::Toggle if any => {}
            Ask::Resume | Ask::Toggle => {
                let front = self.front();
                let Some(booth) = &mut self.booth else { return None };
                let stopped = std::mem::take(&mut booth.stopped);
                for side in (0..2).filter(|i| if stopped == [false; 2] { front == Some(*i) } else { stopped[*i] }) {
                    self.act(Act::Play { side, on: true });
                }
            }
            Ask::Pause => {
                if any {
                    self.stop_decks(playing);
                }
                self.save_place(true);
            }
            Ask::SoundFailed(reason) => (self.tell)(News::Notice(reason)), // the decks have stopped already
            Ask::Skip | Ask::MixNow | Ask::Fade { .. } | Ask::AutoFade | Ask::Seek { .. } => {}
            Ask::Refresh(id) => self.refresh_decks(id),
            other => return Some(other),
        }
        None
    }

    fn stop_decks(&mut self, playing: [bool; 2]) {
        for side in 0..2 {
            self.act(Act::Play { side, on: false });
        }
        if let Some(booth) = &mut self.booth {
            booth.stopped = playing;
        }
    }

    fn on_side(&self, side: usize) -> Option<&Held> {
        self.booth.as_ref()?.sides[side].as_ref()
    }

    fn press_hot(&mut self, side: usize, slot: usize, down: bool) {
        if !down {
            return self.act(Act::Hot { side, to: None });
        }
        let Some((id, beats)) = self.on_side(side).map(|h| (h.id, h.song.beats.as_ref())) else { return };
        let Ok(cues) = self.library.cues(id) else { return };
        if cues[slot].is_some() {
            return self.act(Act::Hot { side, to: cues[slot] });
        }
        let now = self.controls.side(side);
        let at = now.at / RATE;
        // It's put on the beat if it's pressed in time to the music, and exactly here if the song is stopped.
        let at = beats.filter(|_| now.playing && self.rules.hot_snap).map_or(at, |b| b.at(b.position(at).round())).max(0.0);
        let _ = self.library.set_cue(id, slot, Some(at));
        self.changed = true;
    }

    pub(super) fn press(&mut self, press: Press) {
        if let Press::Rules { rules } = press {
            self.rules = rules;
            return self.act(Act::Rules(rules));
        }
        if self.booth.is_none() {
            match press {
                Press::Open { mixer } => self.opening = Some(mixer),
                Press::Close => self.opening = None,
                _ => {}
            }
            return;
        }
        match press {
            Press::Open { .. } | Press::Rules { .. } => {}
            Press::Close => self.close_booth(),
            Press::Load { side, song } => {
                let playing = |i: &usize| self.controls.side(*i).playing;
                let Some(booth) = &self.booth else { return };
                // An empty one is best, and then one that's stopped.
                let free = || (0..2).filter(|i| !playing(i)).min_by_key(|i| booth.sides[*i].is_some() || booth.loading[*i].is_some());
                match side.map(|s| s.min(1)).or_else(free) {
                    Some(side) => {
                        if let Some(booth) = &mut self.booth {
                            booth.eager[side] = self.rules.play_loaded;
                        }
                        self.load_deck(side, song);
                    }
                    None => (self.tell)(News::Notice("Both decks are playing. Drag the song on to the one you want to change.".into())),
                }
            }
            Press::Play { side } => {
                let side = side.min(1);
                let on = !self.controls.side(side).playing;
                if let Some(booth) = &mut self.booth {
                    booth.stopped = [false; 2];
                }
                self.act(Act::Play { side, on });
            }
            Press::Cue { side, down } => self.act(Act::Cue { side: side.min(1), down }),
            Press::Hot { side, slot, down } => self.press_hot(side.min(1), slot.min(CUES - 1), down),
            Press::ClearHot { side, slot } => {
                let Some(id) = self.on_side(side.min(1)).map(|h| h.id) else { return };
                let _ = self.library.set_cue(id, slot.min(CUES - 1), None);
                self.changed = true;
            }
            Press::Loop { side, beats } => self.act(Act::Loop { side: side.min(1), beats: beats.map(|b| b.clamp(0.125, 64.0)) }),
            Press::LoopIn { side } => self.act(Act::LoopIn { side: side.min(1) }),
            Press::LoopOut { side } => self.act(Act::LoopOut { side: side.min(1) }),
            Press::Seek { side, at } => self.act(Act::Seek { side: side.min(1), at }),
            Press::Hold { side, to } => self.act(Act::Hold { side: side.min(1), to }),
            Press::Nudge { side, by } => self.act(Act::Nudge { side: side.min(1), by }),
            Press::Speed { side, speed } => self.act(Act::Speed { side: side.min(1), speed }),
            Press::Lock { side, on } => self.act(Act::Lock { side: side.min(1), on }),
            Press::Sync { side } => self.act(Act::Sync(side.map(|s| s.min(1)))),
            Press::Mix { mixer } => {
                self.act(Act::Mix(mixer));
                if let Some(booth) = &mut self.booth {
                    booth.mixer = mixer;
                }
            }
        }
    }

    /// Opens it once the deck has settled, taking the song that's playing along.
    pub(super) fn open_booth(&mut self, mixer: Mixer) {
        let ended = self.controls.ended.load(Relaxed);
        let taken = self.at().filter(|_| !ended).and_then(|(playing, at)| {
            let timeline = &playing.timeline;
            let alone = timeline.b_alone_from();
            // Part way through a mix, it's whichever song is louder.
            if playing.mixes && at >= (timeline.join_from() + alone) / 2 {
                let next = self.next.as_ref()?;
                Some((next.id, next.song.clone()?, timeline.b_position(alone) as i64 - alone as i64))
            } else {
                let current = self.current.as_ref()?;
                Some((current.id, current.song.clone(), 0))
            }
        });
        let waiting = self.current.as_ref().map(|c| c.id).or(self.resuming.and_then(|p| p.id));
        let (arrive, arrivals) = channel();
        let mut booth = Booth {
            sides: [None, None],
            loading: [None; 2],
            eager: [false; 2],
            mixer,
            number: 0,
            lent: Vec::new(),
            arrive,
            arrivals,
            stopped: [false; 2],
            told: (0, [false; 2]),
            resuming: self.resuming,
        };
        self.act(Act::Rules(self.rules));
        (0..2).for_each(|side| self.act(Act::Lock { side, on: self.rules.lock }));
        self.act(Act::Mix(mixer));
        let side = mixer.front();
        if let Some((id, song, shift)) = taken {
            booth.number = 1;
            booth.lent.push(song.clone());
            booth.sides[side] = Some(Held { number: 1, id, song: song.clone() });
            self.played.insert(id);
            self.act(Act::Open(Some(Taken { number: 1, song, shift })));
        } else {
            self.act(Act::Open(None));
        }
        let empty = booth.sides[side].is_none();
        self.booth = Some(booth);
        // Letting go of everything else frees its memory.
        self.wanted.lock().unwrap().clear();
        (self.current, self.next, self.playing, self.planning, self.resuming) = (None, None, None, None, None);
        (self.hurry, self.by_hand, self.jump) = (Hurry::No, None, None);
        if let Some(id) = waiting.filter(|_| empty) {
            self.load_deck(side, id);
        }
        self.changed = true;
    }

    fn close_booth(&mut self) {
        let front = self.front();
        let Some(mut booth) = self.booth.take() else { return };
        self.wants_play = false;
        self.unplanned = true;
        self.out_of_songs = false;
        self.changed = true;
        self.lent.append(&mut booth.lent);
        let Some((side, held)) = front.and_then(|side| Some((side, booth.sides[side].take()?))) else {
            return self.act(Act::Close(None));
        };
        self.wants_play = self.controls.side(side).playing;
        let since = self.controls.side(side).at.max(0.0) / RATE;
        self.became_current(held.id, None, held.song.clone(), since);
        self.send(Timeline::solo(held.song), false, |number, timeline| Command::Booth(Act::Close(Some((side, number, timeline)))));
    }

    fn load_deck(&mut self, side: usize, id: i64) {
        self.changed = true;
        let Some(booth) = &mut self.booth else { return };
        // The same song on both needn't be loaded twice.
        if let Some(song) = booth.sides.iter().flatten().find(|h| h.id == id).map(|h| h.song.clone()) {
            booth.loading[side] = None;
            return self.put_on(side, id, song);
        }
        booth.loading[side] = Some(id);
        let (library, arrive) = (self.library.clone(), booth.arrive.clone());
        thread::spawn(move || arrive.send((side, id, open_safely(&library, id))));
    }

    fn put_on(&mut self, side: usize, id: i64, song: Arc<Song>) {
        self.changed = true;
        self.played.insert(id);
        let Some(booth) = &mut self.booth else { return };
        booth.number = booth.number % 0xff_ffff + 1;
        booth.stopped[side] = false;
        booth.lent.push(song.clone());
        booth.sides[side] = Some(Held { number: booth.number, id, song: song.clone() });
        let act = Act::Load { side, number: booth.number, song };
        let eager = std::mem::take(&mut booth.eager[side]);
        self.act(act);
        if eager {
            self.act(Act::Play { side, on: true });
        }
        // Its beats may have been found while it was loading.
        self.refresh_decks(id);
    }

    fn refresh_decks(&mut self, id: i64) {
        let (Some(booth), Ok(known)) = (&mut self.booth, self.library.known(id)) else { return };
        let beats = known.beats();
        let mut acts = Vec::new();
        for (side, held) in booth.sides.iter_mut().enumerate() {
            let Some(held) = held.as_mut().filter(|h| h.id == id && h.song.beats != beats) else { continue };
            held.song = Arc::new(Song { beats: beats.clone(), ..(*held.song).clone() });
            booth.lent.push(held.song.clone());
            acts.push(Act::Renew { side, song: held.song.clone() });
        }
        self.changed |= !acts.is_empty();
        acts.into_iter().for_each(|act| self.act(act));
    }

    pub(super) fn tick_in_booth(&mut self) {
        while self.loaded.try_recv().is_ok() {} // Auto mix asked for these, before
        let Some(booth) = &mut self.booth else { return };
        booth.lent.retain(|song| Arc::strong_count(song) > 1);
        let arrived: Vec<Arrival> = booth.arrivals.try_iter().collect();
        for (side, id, song) in arrived {
            let Some(booth) = &mut self.booth else { return };
            if booth.loading[side] != Some(id) {
                continue; // another was put there since
            }
            booth.loading[side] = None;
            match song {
                Ok(song) => {
                    let place = booth.resuming.take().filter(|p| p.id == Some(id) && p.seconds < song.seconds() - 5.0);
                    self.put_on(side, id, Arc::new(song));
                    if let Some(place) = place {
                        self.act(Act::Seek { side, at: place.seconds });
                    }
                }
                Err(problem) => self.cannot_play(id, &problem),
            }
        }
        let now = (self.front().unwrap_or(0), std::array::from_fn(|i| self.controls.side(i).playing));
        if let Some(booth) = self.booth.as_mut().filter(|b| b.told != now) {
            booth.told = now;
            self.changed = true;
        }
        self.save_place(false);
        if self.changed {
            self.changed = false;
            self.publish();
        }
    }

    /// What's on the decks, and which of them is the louder.
    pub(super) fn hands(&self, on_deck: impl Fn(i64, Option<&Arc<Song>>) -> OnDeck) -> Option<(Hands, usize)> {
        let booth = self.booth.as_ref()?;
        let decks = booth.sides.each_ref().map(|held| {
            held.as_ref().map(|Held { number, id, song }| {
                let (beats, bars) = song.beats.as_ref().map(|b| (b.times.clone(), b.is_bar.clone())).unwrap_or_default();
                InHand { song: on_deck(*id, Some(song)), number: *number, beats, bars, cues: self.library.cues(*id).unwrap_or_default() }
            })
        });
        Some((Hands { decks, loading: booth.loading }, booth.told.0))
    }

    pub(super) fn songs_in_hand(&self) -> impl Iterator<Item = (i64, &Arc<Song>)> {
        self.booth.iter().flat_map(|b| b.sides.iter().flatten().map(|h| (h.id, &h.song)))
    }

    pub(super) fn decks_playing(&self) -> bool {
        self.booth.as_ref().is_some_and(|b| b.told.1.contains(&true))
    }
}
