//! Sends the finished timeline to the speakers.

use std::sync::{
    atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::Relaxed},
    mpsc, Arc, Mutex,
};

use anyhow::{anyhow, Context, Result};
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    ErrorKind, FromSample, SampleFormat, SizedSample, Stream, StreamConfig,
};
use groovebox_engine::{mix::Timeline, SAMPLE_RATE};

/// Shared with the sound card's thread, which must never be kept waiting.
#[derive(Default)]
struct Shared {
    timeline: Mutex<Option<Arc<Timeline>>>,
    /// Position in frames.
    position: AtomicU64,
    playing: AtomicBool,
    /// Volume from 0 to 1, stored as the bits of an f32.
    volume: AtomicU32,
    /// The sound device went away, so a new stream is needed.
    lost: AtomicBool,
}

pub struct Player {
    shared: Arc<Shared>,
    /// Asks the sound thread for a working stream, and gets back the outcome.
    open: Mutex<mpsc::Sender<mpsc::Sender<Result<()>>>>,
}

impl Player {
    pub fn new() -> Self {
        let shared = Arc::new(Shared::default());
        shared.volume.store(0.8f32.to_bits(), Relaxed);
        let (open, requests) = mpsc::channel::<mpsc::Sender<Result<()>>>();
        let for_thread = shared.clone();
        // A sound stream has to stay on the thread that made it.
        std::thread::spawn(move || {
            let mut stream: Option<Stream> = None;
            for reply in requests {
                if for_thread.lost.swap(false, Relaxed) {
                    stream = None;
                }
                let result = if stream.is_some() {
                    Ok(())
                } else {
                    open_stream(&for_thread).map(|s| stream = Some(s))
                };
                let _ = reply.send(result);
            }
        });
        Self { shared, open: Mutex::new(open) }
    }

    pub fn load(&self, timeline: Arc<Timeline>) {
        self.shared.position.fetch_min(timeline.len() as u64, Relaxed);
        *self.shared.timeline.lock().unwrap() = Some(timeline);
    }

    pub fn clear(&self) {
        self.shared.playing.store(false, Relaxed);
        self.shared.position.store(0, Relaxed);
        *self.shared.timeline.lock().unwrap() = None;
    }

    pub fn play(&self) -> Result<()> {
        let (reply, outcome) = mpsc::channel();
        self.open.lock().unwrap().send(reply).map_err(|_| anyhow!("Sound isn't available"))?;
        outcome.recv().map_err(|_| anyhow!("Sound isn't available"))??;
        self.shared.playing.store(true, Relaxed);
        Ok(())
    }

    pub fn pause(&self) {
        self.shared.playing.store(false, Relaxed);
    }

    pub fn seek(&self, seconds: f64) {
        self.shared.position.store((seconds.max(0.0) * SAMPLE_RATE as f64) as u64, Relaxed);
    }

    pub fn set_volume(&self, volume: f32) {
        self.shared.volume.store(volume.clamp(0.0, 1.0).to_bits(), Relaxed);
    }

    pub fn position(&self) -> f64 {
        self.shared.position.load(Relaxed) as f64 / SAMPLE_RATE as f64
    }

    pub fn playing(&self) -> bool {
        if self.shared.lost.load(Relaxed) {
            self.pause();
        }
        self.shared.playing.load(Relaxed)
    }
}

fn open_stream(shared: &Arc<Shared>) -> Result<Stream> {
    let device = cpal::default_host()
        .default_output_device()
        .context("No speakers or headphones were found")?;
    let default = device.default_output_config().context("The sound device couldn't be opened")?;
    let mut config: StreamConfig = default.config();
    config.sample_rate = SAMPLE_RATE;
    let build = |config: StreamConfig| match default.sample_format() {
        SampleFormat::F32 => build::<f32>(&device, config, shared),
        SampleFormat::I16 => build::<i16>(&device, config, shared),
        SampleFormat::I32 => build::<i32>(&device, config, shared),
        SampleFormat::U8 => build::<u8>(&device, config, shared),
        other => Err(anyhow!("This sound device uses a format that isn't supported ({other})")),
    };
    // Windows converts the rate itself. If a device refuses, use its own rate instead.
    let stream = build(config).or_else(|_| build(default.config()))?;
    stream.play()?;
    Ok(stream)
}

fn build<T: SizedSample + FromSample<f32>>(
    device: &cpal::Device,
    config: StreamConfig,
    shared: &Arc<Shared>,
) -> Result<Stream> {
    let channels = config.channels as usize;
    let step = SAMPLE_RATE as f64 / config.sample_rate as f64;
    let (s, on_error) = (shared.clone(), shared.clone());
    let mut fraction = 0.0f64;
    // Follows play, pause and volume over about 5 ms, so none of them click.
    let mut gain = 0.0f32;
    let follow = 1.0 - (-1.0 / (0.005 * config.sample_rate as f32)).exp();
    let mut last_seen = u64::MAX;
    let stream = device.build_output_stream(
        config,
        move |out: &mut [T], _: &cpal::OutputCallbackInfo| {
            let silence = T::from_sample(0.0f32);
            let timeline = s.timeline.try_lock().ok().and_then(|t| t.clone());
            let Some(timeline) = timeline else {
                out.fill(silence);
                return;
            };
            let target = if s.playing.load(Relaxed) { f32::from_bits(s.volume.load(Relaxed)) } else { 0.0 };
            let started_at = s.position.load(Relaxed);
            if started_at != last_seen {
                gain = 0.0; // jumped somewhere else, so fade in
                fraction = 0.0;
            }
            let mut position = started_at;
            for frame in out.chunks_mut(channels) {
                gain += (target - gain) * follow;
                if target == 0.0 && gain < 1e-4 {
                    frame.fill(silence);
                    continue;
                }
                let at = position as usize;
                if at >= timeline.len() {
                    s.playing.store(false, Relaxed);
                    frame.fill(silence);
                    continue;
                }
                let mut sound = timeline.frame(at);
                if fraction > 0.0 && at + 1 < timeline.len() {
                    let next = timeline.frame(at + 1);
                    for c in 0..2 {
                        sound[c] += (next[c] - sound[c]) * fraction as f32;
                    }
                }
                match frame {
                    [only] => *only = T::from_sample((sound[0] + sound[1]) * 0.5 * gain),
                    [left, right, rest @ ..] => {
                        *left = T::from_sample(sound[0] * gain);
                        *right = T::from_sample(sound[1] * gain);
                        rest.fill(silence);
                    }
                    [] => {}
                }
                fraction += step;
                position += fraction as u64;
                fraction = fraction.fract();
            }
            // Leave the position alone if the user jumped while this ran.
            let _ = s.position.compare_exchange(started_at, position, Relaxed, Relaxed);
            last_seen = position;
        },
        move |error| {
            if !matches!(error.kind(), ErrorKind::Xrun | ErrorKind::RealtimeDenied | ErrorKind::DeviceChanged) {
                on_error.lost.store(true, Relaxed);
            }
        },
        None,
    )?;
    Ok(stream)
}
