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

/// An open sound device stops Windows sleeping, so it's closed after this long paused.
const LINGER: Duration = Duration::from_secs(10);

/// Runs the sound on a thread of its own, opening and closing the device as needed.
/// `failed` hears about it when there's nothing to play through.
pub fn start(deck: Deck, controls: Arc<Controls>, failed: impl Fn(String) + Send + 'static) {
    let deck = Arc::new(Mutex::new(deck));
    let lost = Arc::new(AtomicBool::new(false));
    // A sound stream has to stay on the thread that made it.
    thread::spawn(move || {
        let mut stream: Option<Stream> = None;
        let mut last_played = Instant::now();
        let mut awake = false;
        loop {
            let playing = controls.playing.load(Relaxed);
            if playing != awake {
                keep_awake(playing);
                awake = playing;
            }
            if playing {
                last_played = Instant::now();
            }
            if lost.swap(false, Relaxed) || (stream.is_some() && last_played.elapsed() > LINGER) {
                stream = None;
                deck.lock().unwrap_or_else(|e| e.into_inner()).hush();
            }
            if playing && stream.is_none() {
                match open_stream(&deck, &lost) {
                    Ok(opened) => stream = Some(opened),
                    Err(e) => {
                        controls.playing.store(false, Relaxed);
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

/// Stops the PC going to sleep in the middle of a song. The screen can still turn off.
fn keep_awake(on: bool) {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED};
        SetThreadExecutionState(if on { ES_CONTINUOUS | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS });
    }
    #[cfg(not(windows))]
    let _ = on;
}

fn open_stream(deck: &Arc<Mutex<Deck>>, lost: &Arc<AtomicBool>) -> Result<Stream> {
    let device = cpal::default_host()
        .default_output_device()
        .context("No speakers or headphones were found")?;
    let default = device.default_output_config().context("The sound device couldn't be opened")?;
    let mut config: StreamConfig = default.config();
    config.sample_rate = SAMPLE_RATE;
    let build = |config: StreamConfig| match default.sample_format() {
        SampleFormat::F32 => build::<f32>(&device, config, deck, lost),
        SampleFormat::I16 => build::<i16>(&device, config, deck, lost),
        SampleFormat::I32 => build::<i32>(&device, config, deck, lost),
        SampleFormat::U8 => build::<u8>(&device, config, deck, lost),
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
) -> Result<Stream> {
    let channels = config.channels as usize;
    let mut rate = RateChange::new(SAMPLE_RATE as f64 / config.sample_rate as f64);
    let (deck, lost) = (deck.clone(), lost.clone());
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
            for frame in out.chunks_mut(channels) {
                let [l, r] = rate.next(&sound);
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
    /// Position in the sound, where 0 is `last` and 1 is the first new sample.
    at: f64,
    last: Frame,
}

impl RateChange {
    fn new(step: f64) -> Self {
        Self { step, at: 1.0, last: [0.0; 2] }
    }

    /// How many new samples it takes to make `frames` of output.
    fn needs(&self, frames: usize) -> usize {
        if frames == 0 {
            return 0;
        }
        (self.at + self.step * (frames - 1) as f64).ceil() as usize
    }

    fn next(&mut self, sound: &[Frame]) -> Frame {
        let before = self.at.floor();
        let part = (self.at - before) as f32;
        let get = |i: usize| if i == 0 { self.last } else { sound.get(i - 1).copied().unwrap_or_default() };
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
        if let Some(last) = sound.last() {
            self.last = *last;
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
        for step in [44_100.0 / 48_000.0, 44_100.0 / 32_000.0] {
            let out = play(step, &[100, 1, 7, 480, 333]);
            for (i, s) in out.iter().enumerate() {
                assert!((*s as f64 - i as f64 * step).abs() < 0.01, "{i}: {s}");
            }
        }
    }
}
