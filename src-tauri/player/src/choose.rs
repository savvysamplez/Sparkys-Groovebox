//! Decides which song comes next once the queue is empty.

use std::collections::HashSet;

use groovebox_engine::{ears::keys_match, mix::Style};
use serde::{Deserialize, Serialize};

/// What to play once the queue is empty.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum After {
    /// Songs from the list being played.
    #[default]
    Same,
    /// Nothing.
    Stop,
    /// Songs from another list, which is `after_list`.
    List,
}

/// What the user has chosen for Auto mix.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Switches {
    pub shuffle: bool,
    pub no_replay: bool,
    pub repeat: bool,
    /// Shuffle picks songs in keys that go together.
    pub match_keys: bool,
    pub after: After,
    /// `None` is All songs.
    pub after_list: Option<i64>,

    /// Largest speed change, in percent.
    pub max_change: f64,
    pub style: Style,
    /// How long a beat-matched mix is, in bars, or 0 for the usual.
    pub bars: usize,
    /// How long a plain fade is, in seconds, or 0 for the usual.
    pub fade: f64,
    /// Bars that a song takes to go back to its own speed after a mix.
    pub glide: usize,
    /// Play all of each file, with any silence at its ends.
    pub whole: bool,
    /// The most of a song to play, in seconds, or 0 for all of it.
    pub longest: f64,
    /// Keep two songs from singing at once.
    pub part_voices: bool,
    /// Make every song about as loud as the next.
    pub level: bool,
}

impl Default for Switches {
    fn default() -> Self {
        Self {
            shuffle: false,
            no_replay: true,
            repeat: false,
            match_keys: false,
            after: After::Same,
            after_list: None,
            max_change: 8.0,
            style: Style::Auto,
            bars: 0,
            fade: 0.0,
            glide: 4,
            whole: false,
            longest: 0.0,
            part_voices: false,
            level: true,
        }
    }
}

impl Switches {
    /// Only what decides which song is next.
    pub fn choosing(&self) -> Switches {
        let Switches { shuffle, no_replay, repeat, match_keys, after, after_list, .. } = *self;
        Switches { shuffle, no_replay, repeat, match_keys, after, after_list, ..Switches::default() }
    }

    /// Only what decides how it's mixed in.
    pub fn mixing(&self) -> Switches {
        let Switches { shuffle, no_replay, repeat, match_keys, after, after_list, .. } = Switches::default();
        Switches { shuffle, no_replay, repeat, match_keys, after, after_list, ..*self }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Choice {
    pub id: i64,
    pub bpm: Option<f64>,
    pub key: Option<u8>,
}

/// A small random number generator, so tests can repeat the same choices.
pub struct Random(pub u64);

impl Random {
    /// From 0 up to 1.
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// How far apart two tempos are, in percent, counting half and double time as close.
pub fn tempo_gap(a: f64, b: f64) -> f64 {
    [0.5, 1.0, 2.0].iter().map(|step| (a * step / b - 1.0).abs() * 100.0).fold(f64::MAX, f64::min)
}

/// `songs` is the list being played, in the order shown. `played` is every song since the
/// app opened, and `recent` is the same in order, latest last.
pub fn choose(
    songs: &[Choice],
    current: Option<Choice>,
    played: &mut HashSet<i64>,
    recent: &[i64],
    switches: &Switches,
    random: &mut Random,
) -> Option<i64> {
    let now = current.map(|c| c.id);
    let others = || songs.iter().filter(|s| Some(s.id) != now);
    if switches.no_replay && others().all(|s| played.contains(&s.id)) {
        if !switches.repeat {
            return None;
        }
        // Everything has had its turn, so start another round.
        songs.iter().for_each(|s| {
            played.remove(&s.id);
        });
    }
    let fresh = |s: &Choice| !(switches.no_replay && played.contains(&s.id));
    if others().next().is_none() {
        // The only song in the list can still go round again.
        return (switches.repeat && !songs.is_empty()).then(|| songs[0].id);
    }

    if !switches.shuffle {
        let here = now.and_then(|id| songs.iter().position(|s| s.id == id));
        let (before, after) = songs.split_at(here.map_or(0, |i| i + 1));
        let mut rest = after.iter().chain(before.iter().filter(|_| switches.repeat));
        return rest.find(|s| fresh(s) && Some(s.id) != now).map(|s| s.id);
    }

    // Leave out what played lately, even when songs may repeat.
    let lately = &recent[recent.len() - recent.len().min(songs.len() / 2)..];
    let choices: Vec<&Choice> = others().filter(|s| fresh(s)).collect();
    let rested: Vec<&Choice> = choices.iter().copied().filter(|s| !lately.contains(&s.id)).collect();
    let choices = if rested.is_empty() { choices } else { rested };
    let key = current.and_then(|c| c.key).filter(|_| switches.match_keys);
    // Songs in keys that go with this one, or all of them if there aren't any.
    fn matching_or_all(songs: Vec<&Choice>, key: Option<u8>) -> Vec<&Choice> {
        let matching: Vec<&Choice> = songs.iter().copied().filter(|s| key.zip(s.key).is_some_and(|(a, b)| keys_match(a, b))).collect();
        if matching.is_empty() { songs } else { matching }
    }
    let Some(tempo) = current.and_then(|c| c.bpm) else {
        return pick(&matching_or_all(choices, key), random);
    };
    let gap = |s: &Choice| s.bpm.map_or(f64::MAX, |bpm| tempo_gap(tempo, bpm));
    let close: Vec<&Choice> = choices.iter().copied().filter(|s| gap(s) <= switches.max_change).collect();
    if !close.is_empty() {
        return pick(&matching_or_all(close, key), random);
    }
    // Nothing can be beat matched, so choose from the few nearest.
    let mut nearest = choices;
    nearest.sort_by(|a, b| gap(a).total_cmp(&gap(b)));
    nearest.truncate(5);
    pick(&nearest, random)
}

fn pick(songs: &[&Choice], random: &mut Random) -> Option<i64> {
    songs.get((random.next() * songs.len() as f64) as usize).map(|s| s.id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn songs(tempos: &[f64]) -> Vec<Choice> {
        tempos.iter().enumerate().map(|(i, bpm)| Choice { id: i as i64, bpm: (*bpm > 0.0).then_some(*bpm), key: None }).collect()
    }

    /// Plays on from song 0 until it stops, or 100 songs have played.
    fn play(songs: &[Choice], switches: Switches) -> Vec<i64> {
        let (mut played, mut order, mut random) = (HashSet::from([0]), vec![0], Random(7));
        while order.len() < 100 {
            let current = songs.iter().find(|s| s.id == order[order.len() - 1]).copied();
            let Some(id) = choose(songs, current, &mut played, &order, &switches, &mut random) else { break };
            played.insert(id);
            order.push(id);
        }
        order
    }

    #[test]
    fn plays_in_order_then_stops() {
        for no_replay in [true, false] {
            let order = play(&songs(&[100.0; 5]), Switches { no_replay, ..Switches::default() });
            assert_eq!(order, [0, 1, 2, 3, 4]);
        }
    }

    #[test]
    fn repeat_goes_round() {
        for no_replay in [true, false] {
            let order = play(&songs(&[100.0; 3]), Switches { no_replay, repeat: true, ..Switches::default() });
            assert_eq!(order[..7], [0, 1, 2, 0, 1, 2, 0]);
        }
        let alone = play(&songs(&[100.0]), Switches { repeat: true, ..Switches::default() });
        assert_eq!(alone.len(), 100);
    }

    #[test]
    fn shuffle_plays_each_song_once() {
        let mut order = play(&songs(&[100.0, 0.0, 140.0, 90.0, 0.0, 121.0]), Switches { shuffle: true, ..Switches::default() });
        order.sort();
        assert_eq!(order, [0, 1, 2, 3, 4, 5]);
    }

    #[test]
    fn shuffle_with_repeat_never_plays_a_song_twice_running() {
        for no_replay in [true, false] {
            let order = play(&songs(&[100.0, 104.0, 96.0]), Switches { shuffle: true, repeat: true, no_replay, ..Switches::default() });
            assert_eq!(order.len(), 100);
            assert!(order.windows(2).all(|w| w[0] != w[1]));
        }
    }

    #[test]
    fn shuffle_favours_close_tempos() {
        let tempos: Vec<f64> = (0..200).map(|i| 70.0 + i as f64 * 0.5).collect();
        let list = songs(&tempos);
        let order = play(&list, Switches { shuffle: true, ..Switches::default() });
        let close = order.windows(2).filter(|w| tempo_gap(tempos[w[0] as usize], tempos[w[1] as usize]) <= 8.0).count();
        assert!(close >= 95, "only {close} of 99 were close");
        // It isn't just walking down the list.
        assert!(order.windows(2).filter(|w| (w[0] - w[1]).abs() > 3).count() > 50);
    }

    #[test]
    fn matching_keys_come_first_among_close_tempos() {
        // Every key, four times over, and some songs whose key isn't known.
        let mut list: Vec<Choice> = (0..120).map(|i| Choice { id: i, bpm: Some(118.0 + (i % 5) as f64), key: u8::try_from(i % 30).ok().filter(|k| *k < 24) }).collect();
        let clash = |order: &[i64]| order.windows(2).filter(|w| match (list[w[0] as usize].key, list[w[1] as usize].key) {
            (Some(a), Some(b)) => !keys_match(a, b),
            _ => false,
        }).count();
        let with = |match_keys| play(&list, Switches { shuffle: true, match_keys, ..Switches::default() });
        let (kept, not) = (clash(&with(true)[..40]), clash(&with(false)[..40]));
        assert!(kept <= 2 && not >= 15, "{kept} clashed, and {not} without it");
        // A song that's in key but far too fast isn't chosen over one that can be beat matched.
        list = vec![Choice { id: 0, bpm: Some(120.0), key: Some(0) }, Choice { id: 1, bpm: Some(121.0), key: Some(6) }, Choice { id: 2, bpm: Some(160.0), key: Some(0) }];
        assert_eq!(play(&list, Switches { shuffle: true, match_keys: true, ..Switches::default() })[..2], [0, 1]);
    }

    #[test]
    fn older_settings_are_still_read() {
        let old: Switches = serde_json::from_str(r#"{"shuffle":true,"noReplay":false,"repeat":true,"maxChange":4.0}"#).unwrap();
        assert_eq!(old, Switches { shuffle: true, no_replay: false, repeat: true, max_change: 4.0, ..Switches::default() });
        assert_eq!(serde_json::from_str::<Switches>(&serde_json::to_string(&old).unwrap()).unwrap(), old);
        let new = Switches { style: Style::BackToBack, after: After::Stop, ..old };
        assert!(new.choosing() != old.choosing() && new.mixing() != old.mixing());
        assert_eq!(Switches { after: After::Stop, ..old }.mixing(), old.mixing());
        assert_eq!(Switches { fade: 2.0, ..old }.choosing(), old.choosing());
    }

    #[test]
    fn half_time_counts_as_close() {
        assert!(tempo_gap(64.0, 128.0) < 0.01);
        assert!(tempo_gap(128.0, 64.0) < 0.01);
        assert!((tempo_gap(120.0, 100.0) - 20.0).abs() < 0.01);
    }
}
