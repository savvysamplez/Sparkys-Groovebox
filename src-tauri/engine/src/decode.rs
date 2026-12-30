//! Turns an audio file into stereo samples at the engine's sample rate.

use std::{fs::File, path::Path};

use anyhow::{anyhow, bail, ensure, Context, Result};
use rubato::audioadapter_buffers::direct::InterleavedSlice;
use rubato::{
    Async, FixedAsync, Resampler, SincInterpolationParameters, SincInterpolationType,
    WindowFunction,
};
use symphonia::core::{
    codecs::audio::{well_known::CODEC_ID_OPUS, AudioDecoder, AudioDecoderOptions},
    errors::Error,
    formats::{probe::Hint, FormatOptions, FormatReader, TrackType},
    io::MediaSourceStream,
    meta::{MetadataOptions, MetadataRevision, StandardTag},
};

#[cfg(windows)]
use crate::windows_media;
use crate::{
    rarer::{self, Kind, Opus, OPUS_RATE},
    Frame, SAMPLE_RATE,
};

/// Whole songs are held in memory, so very long recordings would fill it.
const MAX_MINUTES: usize = 20;

/// Refuses a sound with too many frames.
pub(crate) fn not_too_long(frames: usize, rate: u32) -> Result<()> {
    ensure!(frames <= MAX_MINUTES * 60 * rate.max(1) as usize, TooLong);
    Ok(())
}

#[derive(Debug)]
struct TooLong;

impl std::error::Error for TooLong {}

impl std::fmt::Display for TooLong {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "This is longer than {MAX_MINUTES} minutes, which is too long to load")
    }
}

pub fn load(path: &Path) -> Result<Vec<Frame>> {
    let (frames, rate) = decode(path)?;
    resample(frames, rate, SAMPLE_RATE)
}

/// What a file says about itself. Reading this is quick, as no sound is decoded.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct About {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub seconds: Option<f64>,
}

pub fn about(path: &Path) -> Result<About> {
    match rarer::kind(path) {
        Kind::Other => about_most(path).or_else(|e| about_windows(path).map_err(|_| e)),
        Kind::Wma => about_windows(path),
        kind => rarer::about(path, kind),
    }
}

#[cfg(windows)]
use windows_media::{about as about_windows, decode as decode_windows};
#[cfg(not(windows))]
fn about_windows(_: &Path) -> Result<About> {
    bail!("This type of audio file isn't supported")
}
#[cfg(not(windows))]
fn decode_windows(_: &Path) -> Result<(Vec<Frame>, u32)> {
    bail!("This type of audio file isn't supported")
}

fn about_most(path: &Path) -> Result<About> {
    let mut format = open(path)?;
    let mut about = About::default();
    if let Some(track) = format.first_track_known_codec(TrackType::Audio) {
        let length = track.time_base.zip(track.duration).and_then(|(base, length)| base.calc_duration(length));
        about.seconds = length.map(|t| t.as_secs_f64()).filter(|s| *s > 0.0);
    }
    let mut metadata = format.metadata();
    // A file can have several sets of tags. Later ones fill in what earlier ones left out.
    loop {
        if let Some(tags) = metadata.current() {
            about.read(tags);
        }
        if metadata.pop().is_none() {
            break;
        }
    }
    Ok(about)
}

impl About {
    fn read(&mut self, tags: &MetadataRevision) {
        let mut album_artist = None;
        let per_track = tags.per_track.iter().flat_map(|t| &t.metadata.tags);
        for tag in tags.media.tags.iter().chain(per_track).filter_map(|t| t.std.as_ref()) {
            let (place, text) = match tag {
                StandardTag::TrackTitle(text) => (&mut self.title, text),
                StandardTag::Artist(text) => (&mut self.artist, text),
                StandardTag::AlbumArtist(text) => (&mut album_artist, text),
                _ => continue,
            };
            let text = text.trim_matches(|c: char| c.is_whitespace() || c == '\0');
            if place.is_none() && !text.is_empty() {
                *place = Some(mend(text));
            }
        }
        if self.artist.is_none() {
            self.artist = album_artist;
        }
    }
}

/// Some programs store accents in a way that reads back as "BeyoncÃ©". This puts them right.
fn mend(text: &str) -> String {
    let bytes: Option<Vec<u8>> = text.chars().map(|c| u8::try_from(c).ok()).collect();
    bytes.and_then(|b| String::from_utf8(b).ok()).unwrap_or_else(|| text.to_string())
}

fn open(path: &Path) -> Result<Box<dyn FormatReader>> {
    let file = File::open(path).context("The file couldn't be opened")?;
    let stream = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    symphonia::default::get_probe()
        .probe(&hint, stream, FormatOptions::default(), MetadataOptions::default())
        .map_err(|_| anyhow!("This type of audio file isn't supported"))
}

fn decode(path: &Path) -> Result<(Vec<Frame>, u32)> {
    match rarer::kind(path) {
        // Windows may know a type that nothing else here does. If not, the first answer was the better one.
        Kind::Other => decode_most(path).or_else(|e| if e.is::<TooLong>() { Err(e) } else { decode_windows(path).map_err(|_| e) }),
        Kind::Wma => decode_windows(path),
        Kind::Ape => rarer::ape(path),
        Kind::WavPack => rarer::wavpack(path),
    }
}

enum Reader {
    Most(Box<dyn AudioDecoder>),
    Opus(Opus),
}

fn decode_most(path: &Path) -> Result<(Vec<Frame>, u32)> {
    let mut format = open(path)?;
    let track = format
        .first_track_known_codec(TrackType::Audio)
        .ok_or_else(|| anyhow!("No playable audio was found in this file"))?;
    let track_id = track.id;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or_else(|| anyhow!("No playable audio was found in this file"))?;
    let mut reader = if params.codec == CODEC_ID_OPUS {
        Reader::Opus(Opus::new(params.extra_data.as_deref(), params.channels.as_ref().map_or(2, |c| c.count()))?)
    } else {
        Reader::Most(symphonia::default::get_codecs().make_audio_decoder(params, &AudioDecoderOptions::default())?)
    };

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
        let decoder = match &mut reader {
            Reader::Most(decoder) => decoder,
            Reader::Opus(opus) => {
                rate = OPUS_RATE;
                opus.decode(&packet.data, packet.trim_end.get() as usize, &mut frames);
                not_too_long(frames.len(), rate)?;
                continue;
            }
        };
        match decoder.decode(&packet) {
            Ok(audio) => {
                rate = audio.spec().rate();
                let channels = audio.spec().channels().count().max(1);
                audio.copy_to_vec_interleaved(&mut scratch);
                frames.extend(scratch.chunks_exact(channels).map(|c| {
                    if channels == 1 { [c[0], c[0]] } else { [c[0], c[1]] }
                }));
                not_too_long(frames.len(), rate)?;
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

pub(crate) fn resample(frames: Vec<Frame>, rate: u32, to: u32) -> Result<Vec<Frame>> {
    if rate == to {
        return Ok(frames);
    }
    let params = SincInterpolationParameters {
        sinc_len: 128,
        f_cutoff: 0.94,
        interpolation: SincInterpolationType::Linear,
        oversampling_factor: 256,
        window: WindowFunction::BlackmanHarris2,
    };
    let ratio = to as f64 / rate as f64;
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

#[cfg(test)]
mod tests {
    use super::mend;

    #[test]
    fn accents_are_mended() {
        assert_eq!(mend("BeyoncÃ©"), "Beyoncé");
        for fine in ["Beyoncé", "Björk", "Plain", "东京", "Ã"] {
            assert_eq!(mend(fine), fine);
        }
    }
}
