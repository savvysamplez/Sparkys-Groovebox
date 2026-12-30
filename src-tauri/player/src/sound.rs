//! Sends the deck's sound to the speakers.

use std::{
    sync::{
        atomic::{AtomicBool, Ordering::Relaxed},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

use anyhow::{anyhow, Context, Result};
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    ErrorKind, FromSample, SampleFormat, SizedSample, Stream, StreamConfig,
};
use groovebox_engine::{
    deck::{Controls, Deck},
    Frame, SAMPLE_RATE,
};
use serde::{Deserialize, Serialize};

/// An open sound device stops Windows sleeping, so it's closed after this many seconds paused.
const LINGER: u64 = 10;
/// Longer while the sampler or the DJ decks are showing, so the first press isn't late.
const READY: Duration = Duration::from_secs(5 * 60);

/// How the user wants the sound to come out.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Output {
    /// Which speakers to use, or the ones Windows is set to.
    pub speakers: Option<String>,
    /// Both sides play the same.
    pub mono: bool,
    /// The PC stays awake for as long as the app is open, and not only while it plays.
    pub awake: bool,
    /// The screen stays on while music plays.
    pub screen: bool,
    /// How many seconds the sound device stays open once everything is paused.
    pub linger: u64,
}

impl Default for Output {
    fn default() -> Self {
        Self { speakers: None, mono: false, awake: false, screen: false, linger: LINGER }
    }
}

/// Something to play through. Its `id` stays the same when it's unplugged and put back.
#[derive(Clone, Debug, Serialize)]
pub struct Speakers {
    pub id: String,
    pub name: String,
}

/// Every pair of speakers or headphones that's here now.
pub fn speakers() -> Vec<Speakers> {
    let all = cpal::default_host().output_devices().into_iter().flatten();
    let mut all: Vec<_> = all.filter_map(|d| Some(Speakers { id: d.id().ok()?.to_string(), name: d.description().ok()?.name().to_string() })).collect();
    all.sort_by_key(|s| s.name.to_lowercase());
    all
}

/// Runs the sound on a thread of its own, opening and closing the device as needed.
/// `failed` hears about it when there's nothing to play through.
pub fn start(deck: Deck, controls: Arc<Controls>, output: Arc<Mutex<Output>>, failed: impl Fn(String) + Send + 'static) {
    let deck = Arc::new(Mutex::new(deck));
    let (lost, mono) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
    // A sound stream has to stay on the thread that made it.
    thread::spawn(move || {
        let mut stream: Option<Stream> = None;
        let mut last_played = Instant::now();
        let (mut awake, mut was_ready) = ((false, false), false);
        let mut using = None;
        loop {
            let Output { speakers, mono: one, awake: always, screen, linger } = output.lock().unwrap().clone();
            mono.store(one, Relaxed);
            if using != speakers {
                // It opens on the new ones straight away if anything is playing.
                (using, stream) = (speakers, None);
            }
            let playing = controls.playing.load(Relaxed) || controls.sampling.load(Relaxed);
            let ready = controls.ready.load(Relaxed) || controls.booth.load(Relaxed);
            let now_ready = ready && !std::mem::replace(&mut was_ready, ready);
            let wanted = (playing || always, playing && screen);
            if wanted != awake {
                keep_awake(wanted.0, wanted.1);
                awake = wanted;
            }
            // Other apps keep the PC awake themselves while they play.
            let playing = playing || controls.piping();
            if playing || now_ready {
                last_played = Instant::now();
            }
            if lost.swap(false, Relaxed) || (stream.is_some() && last_played.elapsed() > Duration::from_secs(linger).max(if ready { READY } else { Duration::ZERO })) {
                stream = None;
                deck.lock().unwrap_or_else(|e| e.into_inner()).hush();
            }
            if (playing || now_ready) && stream.is_none() {
                match open_stream(using.as_deref(), &deck, &lost, &mono) {
                    Ok(opened) => stream = Some(opened),
                    Err(_) if !playing => {}
                    Err(e) => {
                        deck.lock().unwrap_or_else(|e| e.into_inner()).stop_samples();
                        controls.sampling.store(false, Relaxed);
                        controls.playing.store(false, Relaxed);
                        controls.pipes.iter().for_each(|p| p.open.store(false, Relaxed));
                        failed(format!("{e:#}."));
                    }
                }
            }
            if stream.is_none() {
                // Nothing is asking for sound, so let the deck take its instructions.
                deck.lock().unwrap_or_else(|e| e.into_inner()).render(&mut []);
            }
            thread::sleep(Duration::from_millis(20));
        }
    });
}

/// Stops the PC going to sleep in the middle of a song. The screen can still turn off, unless that's to stay on too.
fn keep_awake(on: bool, screen: bool) {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED};
        SetThreadExecutionState(ES_CONTINUOUS | if on { ES_SYSTEM_REQUIRED } else { 0 } | if screen { ES_DISPLAY_REQUIRED } else { 0 });
    }
    #[cfg(not(windows))]
    let _ = (on, screen);
}

/// With speakers that aren't plugged in, it plays through the ones Windows is set to.
fn open_stream(speakers: Option<&str>, deck: &Arc<Mutex<Deck>>, lost: &Arc<AtomicBool>, mono: &Arc<AtomicBool>) -> Result<Stream> {
    let host = cpal::default_host();
    let chosen = speakers.and_then(|id| host.device_by_id(&id.parse().ok()?));
    if let Some(stream) = chosen.and_then(|device| open_on(&device, deck, lost, mono).ok()) {
        return Ok(stream);
    }
    open_on(&host.default_output_device().context("No speakers or headphones were found")?, deck, lost, mono)
}

fn open_on(device: &cpal::Device, deck: &Arc<Mutex<Deck>>, lost: &Arc<AtomicBool>, mono: &Arc<AtomicBool>) -> Result<Stream> {
    let default = device.default_output_config().context("The sound device couldn't be opened")?;
    let mut config: StreamConfig = default.config();
    config.sample_rate = SAMPLE_RATE;
    let build = |config: StreamConfig| match default.sample_format() {
        SampleFormat::F32 => build::<f32>(device, config, deck, lost, mono),
        SampleFormat::I16 => build::<i16>(device, config, deck, lost, mono),
        SampleFormat::I32 => build::<i32>(device, config, deck, lost, mono),
        SampleFormat::U8 => build::<u8>(device, config, deck, lost, mono),
        other => Err(anyhow!("This sound device uses a format that isn't supported ({other})")),
    };
    // Windows converts the rate itself. If a device refuses, use its own rate instead.
    let stream = build(config).or_else(|_| build(default.config()))?;
    stream.play().context("The sound device couldn't be started")?;
    Ok(stream)
}

fn build<T: SizedSample + FromSample<f32>>(
    device: &cpal::Device,
    config: StreamConfig,
    deck: &Arc<Mutex<Deck>>,
    lost: &Arc<AtomicBool>,
    mono: &Arc<AtomicBool>,
) -> Result<Stream> {
    let channels = config.channels as usize;
    let mut rate = RateChange::new(SAMPLE_RATE as f64 / config.sample_rate as f64);
    let (deck, lost, mono) = (deck.clone(), lost.clone(), mono.clone());
    let mut sound: Vec<Frame> = Vec::with_capacity(16_384);
    let stream = device.build_output_stream(
        config,
        move |out: &mut [T], _: &cpal::OutputCallbackInfo| {
            let silence = T::from_sample(0.0f32);
            // Only this thread uses the deck while a stream is open, so it's never kept waiting.
            let Ok(mut deck) = deck.try_lock() else {
                out.fill(silence);
                return;
            };
            sound.resize(rate.needs(out.len() / channels), [0.0; 2]);
            deck.render(&mut sound);
            let mono = mono.load(Relaxed);
            for frame in out.chunks_mut(channels) {
                let [l, r] = rate.next(&sound);
                let [l, r] = if mono { [(l + r) * 0.5; 2] } else { [l, r] };
                match frame {
                    [only] => *only = T::from_sample((l + r) * 0.5),
                    [left, right, rest @ ..] => {
                        *left = T::from_sample(l);
                        *right = T::from_sample(r);
                        rest.fill(silence);
                    }
                    [] => {}
                }
            }
            rate.finish(&sound);
        },
        move |error| {
            if !matches!(error.kind(), ErrorKind::Xrun | ErrorKind::RealtimeDenied | ErrorKind::DeviceChanged) {
                lost.store(true, Relaxed);
            }
        },
        None,
    )?;
    Ok(stream)
}

/// Fits the sound to a device that insists on its own sample rate, by drawing a straight
/// line between samples. At the usual rate the sound passes through unchanged.
struct RateChange {
    step: f64,
    /// Position in the sound, where 0 and 1 are `last` and 2 is the first new sample.
    at: f64,
    last: [Frame; 2],
}

impl RateChange {
    fn new(step: f64) -> Self {
        Self { step, at: 2.0, last: [[0.0; 2]; 2] }
    }

    /// How many new samples it takes to make `frames` of output.
    fn needs(&self, frames: usize) -> usize {
        if frames == 0 {
            return 0;
        }
        (self.at + self.step * (frames - 1) as f64).ceil() as usize - 1
    }

    fn next(&mut self, sound: &[Frame]) -> Frame {
        let before = self.at.floor();
        let part = (self.at - before) as f32;
        let get = |i: usize| if i < 2 { self.last[i] } else { sound.get(i - 2).copied().unwrap_or_default() };
        let a = get(before as usize);
        self.at += self.step;
        if part == 0.0 {
            return a;
        }
        let b = get(before as usize + 1);
        [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part]
    }

    fn finish(&mut self, sound: &[Frame]) {
        self.at -= sound.len() as f64;
        match sound {
            [.., a, b] => self.last = [*a, *b],
            [only] => self.last = [self.last[1], *only],
            [] => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn play(step: f64, blocks: &[usize]) -> Vec<f32> {
        let (mut rate, mut n, mut out) = (RateChange::new(step), 0, Vec::new());
        for frames in blocks {
            let sound: Vec<Frame> = (0..rate.needs(*frames)).map(|i| [(n + i) as f32, 0.0]).collect();
            n += sound.len();
            out.extend((0..*frames).map(|_| rate.next(&sound)[0]));
            rate.finish(&sound);
        }
        out
    }

    #[test]
    fn the_usual_rate_is_untouched() {
        let out = play(1.0, &[100, 7, 480]);
        assert!(out.iter().enumerate().all(|(i, s)| *s == i as f32));
    }

    #[test]
    fn other_rates_carry_on_smoothly_between_blocks() {
        for step in [44_100.0 / 48_000.0, 44_100.0 / 96_000.0, 44_100.0 / 192_000.0, 44_100.0 / 32_000.0] {
            let out = play(step, &[100, 1, 7, 480, 333]);
            for (i, s) in out.iter().enumerate() {
                assert!((*s as f64 - i as f64 * step).abs() < 0.01, "{i}: {s}");
            }
        }
    }
}
