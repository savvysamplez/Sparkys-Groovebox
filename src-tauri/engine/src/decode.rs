//! Turns an audio file into stereo samples at the engine's sample rate.

use std::{fs::File, path::Path};

use anyhow::{anyhow, bail, Context, Result};
use rubato::audioadapter_buffers::direct::InterleavedSlice;
use rubato::{
    Async, FixedAsync, Resampler, SincInterpolationParameters, SincInterpolationType,
    WindowFunction,
};
use symphonia::core::{
    codecs::audio::AudioDecoderOptions,
    errors::Error,
    formats::{probe::Hint, FormatOptions, TrackType},
    io::MediaSourceStream,
    meta::MetadataOptions,
};

use crate::{Frame, SAMPLE_RATE};

/// Longer files would need streaming from disk, which this version doesn't do.
const MAX_MINUTES: usize = 20;

pub fn load(path: &Path) -> Result<Vec<Frame>> {
    let (frames, rate) = decode(path)?;
    resample(frames, rate)
}

fn decode(path: &Path) -> Result<(Vec<Frame>, u32)> {
    let file = File::open(path).context("The file couldn't be opened")?;
    let stream = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let mut format = symphonia::default::get_probe()
        .probe(&hint, stream, FormatOptions::default(), MetadataOptions::default())
        .map_err(|_| anyhow!("This type of audio file isn't supported"))?;
    let track = format
        .first_track_known_codec(TrackType::Audio)
        .ok_or_else(|| anyhow!("No playable audio was found in this file"))?;
    let track_id = track.id;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or_else(|| anyhow!("No playable audio was found in this file"))?;
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(params, &AudioDecoderOptions::default())?;

    let mut frames: Vec<Frame> = Vec::new();
    let mut scratch: Vec<f32> = Vec::new();
    let mut rate = 0;
    loop {
        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => break,
            // A cut-off file still has a playable part.
            Err(_) if !frames.is_empty() => break,
            Err(e) => return Err(e.into()),
        };
        if packet.track_id != track_id {
            continue;
        }
        match decoder.decode(&packet) {
            Ok(audio) => {
                rate = audio.spec().rate();
                let channels = audio.spec().channels().count().max(1);
                audio.copy_to_vec_interleaved(&mut scratch);
                frames.extend(scratch.chunks_exact(channels).map(|c| {
                    if channels == 1 { [c[0], c[0]] } else { [c[0], c[1]] }
                }));
                if frames.len() > MAX_MINUTES * 60 * rate.max(1) as usize {
                    bail!("This file is longer than {MAX_MINUTES} minutes, which this test version can't load");
                }
            }
            Err(Error::DecodeError(_)) => {} // skip a damaged packet
            Err(e) => return Err(e.into()),
        }
    }
    if rate == 0 || frames.is_empty() {
        bail!("No playable audio was found in this file");
    }
    Ok((frames, rate))
}

fn resample(frames: Vec<Frame>, rate: u32) -> Result<Vec<Frame>> {
    if rate == SAMPLE_RATE {
        return Ok(frames);
    }
    let params = SincInterpolationParameters {
        sinc_len: 128,
        f_cutoff: 0.94,
        interpolation: SincInterpolationType::Linear,
        oversampling_factor: 256,
        window: WindowFunction::BlackmanHarris2,
    };
    let ratio = SAMPLE_RATE as f64 / rate as f64;
    let mut resampler = Async::<f32>::new_sinc(ratio, 1.1, &params, 4096, 2, FixedAsync::Input)?;
    let input = InterleavedSlice::new(frames.as_flattened(), 2, frames.len())
        .map_err(|e| anyhow!("{e:?}"))?;
    let capacity = resampler.process_all_needed_output_len(frames.len());
    let mut out = vec![[0.0f32; 2]; capacity];
    let mut output = InterleavedSlice::new_mut(out.as_flattened_mut(), 2, capacity)
        .map_err(|e| anyhow!("{e:?}"))?;
    let (_, written) =
        resampler.process_all_into_buffer(&input, &mut output, frames.len(), None)?;
    out.truncate(written);
    Ok(out)
}
