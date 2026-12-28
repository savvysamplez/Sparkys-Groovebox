//! Mixes two files from the command line: mix-cli MODELS_DIR A B OUT.wav
//! Writes from 10 seconds before the join to 10 seconds after B settles.

use std::{path::Path, sync::Arc, time::Instant};

use groovebox_engine::{analyse::Analyser, mix, song::Song, SAMPLE_RATE};

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [models, a, b, out] = &args[..] else {
        anyhow::bail!("usage: mix-cli MODELS_DIR A B OUT.wav");
    };
    let mut analyser = Analyser::new(Path::new(models))?;
    let mut load = |path: &str| -> anyhow::Result<Arc<Song>> {
        let clock = Instant::now();
        let song = Song::load(Path::new(path), &mut analyser)?;
        println!(
            "{}: {:.1}s long, {:?} bpm, playing {:.1}-{:.1}, loaded in {:.1}s",
            song.title, song.seconds(), song.beats.as_ref().map(|b| (b.bpm * 100.0).round() / 100.0),
            song.starts, song.ends, clock.elapsed().as_secs_f64()
        );
        Ok(Arc::new(song))
    };
    let (a, b) = (load(a)?, load(b)?);
    let clock = Instant::now();
    let timeline = mix::mix(a, b, &mix::Options::default());
    println!("mixed in {:.2}s\n{:#?}", clock.elapsed().as_secs_f64(), timeline.summary);
    write_clip(&timeline, Path::new(out))
}

fn write_clip(timeline: &mix::Timeline, path: &Path) -> anyhow::Result<()> {
    let at = |seconds: f64| ((seconds.max(0.0)) * SAMPLE_RATE as f64) as usize;
    let to = at(timeline.summary.settled + 10.0).min(timeline.len());
    let spec = hound::WavSpec { channels: 2, sample_rate: SAMPLE_RATE, bits_per_sample: 16, sample_format: hound::SampleFormat::Int };
    let mut writer = hound::WavWriter::create(path, spec)?;
    for i in at(timeline.summary.mix_start - 10.0)..to {
        for s in timeline.frame(i) {
            writer.write_sample((s.clamp(-1.0, 1.0) * 32767.0) as i16)?;
        }
    }
    Ok(writer.finalize()?)
}
