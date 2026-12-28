//! Listens to whatever Windows is playing, such as a radio station in a web browser, so the
//! visuals can move to it. Windows hands over a copy of the sound on its way to the
//! speakers. The last two minutes are kept in memory for the sampler, and nothing is saved
//! unless the user does it.

use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering::Relaxed},
        Arc,
    },
    thread,
    time::{Duration, Instant},
};

use anyhow::{anyhow, Context, Result};
use cpal::{
    traits::{DeviceTrait, HostTrait, StreamTrait},
    ErrorKind, FromSample, Sample, SampleFormat, SizedSample, Stream, StreamConfig,
};
use groovebox_engine::{deck::Controls, heard::Heard, Frame, SAMPLE_RATE};

/// Windows says nothing at all when nothing is playing, so sound older than this has stopped.
const STALE: Duration = Duration::from_millis(150);
/// How long to keep trying when there's nothing to listen to, as unplugging headphones
/// leaves Windows with no speakers for a moment.
const PATIENCE: Duration = Duration::from_secs(5);
/// Quieter than this is silence.
const SILENCE: f32 = 0.001;

pub struct Listener {
    controls: Arc<Controls>,
    heard: Heard,
    began: Instant,
    /// When it was asked to listen, when any sound last came, and when it was last loud
    /// enough to hear, in milliseconds.
    asked: AtomicU64,
    came: AtomicU64,
    loud: AtomicU64,
}

impl Listener {
    /// `failed` hears about it when there's nothing to listen to.
    pub fn start(controls: Arc<Controls>, failed: impl Fn(String) + Send + 'static) -> Arc<Self> {
        let listener = Arc::new(Self {
            controls,
            heard: Heard::default(),
            began: Instant::now(),
            asked: AtomicU64::new(0),
            came: AtomicU64::new(0),
            loud: AtomicU64::new(0),
        });
        let (ear, lost) = (listener.clone(), Arc::new(AtomicBool::new(false)));
        // A sound stream has to stay on the thread that made it.
        thread::spawn(move || {
            let mut stream: Option<Stream> = None;
            let mut trying: Option<Instant> = None;
            loop {
                // The speakers may have changed, so it opens whatever is in use now.
                if lost.swap(false, Relaxed) || !ear.is_on() {
                    (stream, trying) = (None, None);
                }
                if stream.is_none() && ear.is_on() {
                    match open(&ear, &lost) {
                        Ok(opened) => stream = Some(opened),
                        Err(_) if trying.get_or_insert_with(Instant::now).elapsed() < PATIENCE => {}
                        Err(e) => {
                            ear.controls.outside.store(false, Relaxed);
                            failed(format!("Windows’ sound couldn’t be listened to. {e:#}."));
                        }
                    }
                }
                thread::sleep(Duration::from_millis(100));
            }
        });
        listener
    }

    pub fn listen(&self, on: bool) {
        self.asked.store(self.now(), Relaxed);
        self.controls.outside.store(on, Relaxed);
    }

    pub fn is_on(&self) -> bool {
        self.controls.outside.load(Relaxed)
    }

    /// The sound that's playing now, in the same form as the player's own.
    pub fn heard(&self) -> Vec<u8> {
        if self.since(&self.came) > STALE { Heard::silence() } else { self.heard.bytes() }
    }

    /// Whether there's something to hear, allowing for the gaps in music.
    pub fn hears(&self) -> bool {
        self.is_on() && self.since(&self.loud) < Duration::from_millis(1500)
    }

    /// How long it's been listening without anything to hear.
    pub fn quiet_for(&self) -> Duration {
        self.since(&self.loud).min(self.since(&self.asked))
    }

    fn now(&self) -> u64 {
        self.began.elapsed().as_millis() as u64
    }

    fn since(&self, then: &AtomicU64) -> Duration {
        Duration::from_millis(self.now().saturating_sub(then.load(Relaxed)))
    }
}

fn open(ear: &Arc<Listener>, lost: &Arc<AtomicBool>) -> Result<Stream> {
    let device = cpal::default_host().default_output_device().context("No speakers or headphones were found")?;
    let default = device.default_output_config().context("The sound device couldn't be opened")?;
    let mut config: StreamConfig = default.config();
    (config.sample_rate, config.channels) = (SAMPLE_RATE, 2);
    let build = |config: StreamConfig| match default.sample_format() {
        SampleFormat::F32 => build::<f32>(&device, config, ear, lost),
        SampleFormat::I16 => build::<i16>(&device, config, ear, lost),
        SampleFormat::I32 => build::<i32>(&device, config, ear, lost),
        SampleFormat::U8 => build::<u8>(&device, config, ear, lost),
        other => Err(anyhow!("This sound device uses a format that isn't supported ({other})")),
    };
    // Windows converts it to this itself. If a device refuses, its own way is near enough for drawing.
    let stream = build(config).or_else(|_| build(default.config()))?;
    stream.play().context("The sound device couldn't be started")?;
    Ok(stream)
}

/// Asking to record from something that plays is how Windows is told to hand over a copy.
fn build<T>(device: &cpal::Device, config: StreamConfig, ear: &Arc<Listener>, lost: &Arc<AtomicBool>) -> Result<Stream>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let channels = config.channels as usize;
    let mut level = Level::new(config.sample_rate as f32);
    let mut even = Evenly::new(config.sample_rate);
    let (ear, lost) = (ear.clone(), lost.clone());
    let stream = device.build_input_stream(
        config,
        move |sound: &[T], _: &cpal::InputCallbackInfo| {
            let mut loudest = 0.0f32;
            // A sample that's being listened to comes back here too, and isn't worth keeping.
            let keep = ear.is_on() && ear.controls.pads()[0] == 0;
            for frame in sound.chunks_exact(channels) {
                let left = f32::from_sample(frame[0]);
                let sound = [left, frame.get(1).map_or(left, |s| f32::from_sample(*s))];
                loudest = loudest.max(sound[0].abs()).max(sound[1].abs());
                ear.heard.hear(level.even(sound));
                if keep {
                    even.give(sound, |sound| ear.controls.grabber.hear(sound));
                }
            }
            let now = ear.now();
            ear.came.store(now, Relaxed);
            if loudest > SILENCE {
                ear.loud.store(now, Relaxed);
            }
        },
        move |error| {
            if !matches!(error.kind(), ErrorKind::Xrun | ErrorKind::RealtimeDenied) {
                lost.store(true, Relaxed);
            }
        },
        None,
    )?;
    Ok(stream)
}

/// Turns a device's own sample rate into ours, by drawing a straight line between samples.
struct Evenly {
    step: f64,
    /// How far the next sample is past the last one.
    at: f64,
    last: Frame,
}

impl Evenly {
    fn new(rate: u32) -> Self {
        Self { step: rate as f64 / SAMPLE_RATE as f64, at: 1.0, last: [0.0; 2] }
    }

    fn give(&mut self, sound: Frame, mut take: impl FnMut(Frame)) {
        while self.at <= 1.0 {
            let part = self.at as f32;
            take(std::array::from_fn(|i| self.last[i] + (sound[i] - self.last[i]) * part));
            self.at += self.step;
        }
        self.at -= 1.0;
        self.last = sound;
    }
}

/// Brings quiet sound up, as a web page's own volume may be turned down and the visuals
/// would hardly move. It changes slowly, so quiet parts of a song are still quieter.
struct Level {
    peak: f32,
    fade: f32,
}

impl Level {
    /// Nothing is made more than 20 times louder than it was, so faint hiss stays faint.
    const LEAST: f32 = 0.045;

    fn new(rate: f32) -> Self {
        Self { peak: Self::LEAST, fade: 0.5f32.powf(1.0 / (4.0 * rate)) } // halves every 4 seconds
    }

    fn even(&mut self, sound: Frame) -> Frame {
        self.peak = (self.peak * self.fade).max(sound[0].abs()).max(sound[1].abs()).max(Self::LEAST);
        sound.map(|s| s * 0.9 / self.peak)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The loudest it gets in the last second of a tone this loud.
    fn after(level: &mut Level, loud: f32, seconds: usize) -> f32 {
        let mut most = 0.0f32;
        for i in 0..seconds * 44_100 {
            let s = (i as f32 * 0.06).sin() * loud;
            let [l, r] = level.even([s, -s]);
            assert!(l.abs() <= 0.9001 && l == -r);
            if i >= (seconds - 1) * 44_100 {
                most = most.max(l.abs());
            }
        }
        most
    }

    #[test]
    fn quiet_sound_is_brought_up_and_hiss_is_not() {
        let mut level = Level::new(44_100.0);
        assert!(after(&mut level, 0.8, 2) > 0.85);
        assert!(after(&mut level, 0.1, 1) < 0.25, "a quiet part straight after is still quiet");
        assert!(after(&mut level, 0.1, 20) > 0.85, "but not for ever");
        assert!(after(&mut level, 0.0005, 30) < 0.02);
        assert!(after(&mut level, 1.0, 1) > 0.85, "loud again at once, and never too loud");
    }

    #[test]
    fn any_sample_rate_becomes_ours() {
        for (rate, count) in [(44_100, 44_100), (48_000, 48_000), (96_000, 96_000), (22_050, 22_050)] {
            let (mut even, mut out) = (Evenly::new(rate), Vec::new());
            for i in 0..count {
                let s = i as f32 / count as f32;
                even.give([s, -s], |f| out.push(f));
            }
            assert!(out.len().abs_diff(44_100) <= 2, "{} at {rate}", out.len());
            assert!(out.windows(2).all(|w| w[1][0] >= w[0][0] && w[1][0] - w[0][0] < 3.0 / 44_100.0));
            if rate == 44_100 {
                assert!(out.iter().enumerate().all(|(i, f)| f[0] == i as f32 / count as f32), "the same rate isn't touched");
            }
        }
    }

    #[test]
    fn old_sound_is_forgotten() {
        let listener = Listener::start(Arc::default(), |_| {});
        listener.heard.hear([0.5, 0.5]);
        listener.came.store(listener.now(), Relaxed);
        assert!(listener.heard().iter().any(|s| *s != 128));
        thread::sleep(STALE * 2);
        assert!(listener.heard().iter().all(|s| *s == 128));
    }
}
