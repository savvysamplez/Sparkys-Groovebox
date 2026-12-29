//! Reads the types of file that Symphonia doesn't: Opus, WavPack and Monkey's Audio.

use std::{
    fs::{self, File},
    io::{BufReader, Read},
    panic::{catch_unwind, AssertUnwindSafe},
    path::Path,
};

use anyhow::{anyhow, bail, ensure, Result};
use ape_decoder::ApeDecoder;
use opus_decoder::OpusDecoder;
use wavicle::{decode_stream, StreamInfo};

use crate::{
    decode::{not_too_long, About},
    Frame,
};

/// What's really in a file, whatever it's called.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Ape,
    WavPack,
    /// WMA. Only Windows can read it.
    Wma,
    /// One that Symphonia should be asked about.
    Other,
}

pub fn kind(path: &Path) -> Kind {
    let mut start = [0; 8];
    if File::open(path).and_then(|mut f| f.read_exact(&mut start)).is_err() {
        return Kind::Other;
    }
    match &start {
        b"\x30\x26\xb2\x75\x8e\x66\xcf\x11" => Kind::Wma,
        [b'M', b'A', b'C', b' ', ..] => Kind::Ape,
        [b'w', b'v', b'p', b'k', ..] => Kind::WavPack,
        _ => Kind::Other,
    }
}

/// The first two channels, from sounds that are one after another.
pub fn sides(sound: &[f32], channels: usize) -> impl Iterator<Item = Frame> + '_ {
    sound.chunks_exact(channels.max(1)).map(|c| [c[0], *c.get(1).unwrap_or(&c[0])])
}

/// A spoiled file mustn't take the player down with it.
fn guarded<T>(read: impl FnOnce() -> Result<T>) -> Result<T> {
    catch_unwind(AssertUnwindSafe(read)).unwrap_or_else(|_| Err(anyhow!("This file is damaged")))
}

// ---- Opus ----

/// Opus always plays at this rate, whatever it was made from.
pub const OPUS_RATE: u32 = 48_000;

pub struct Opus {
    decoder: OpusDecoder,
    channels: usize,
    /// There are more parts to each packet, for the speakers that aren't at the front.
    shared: bool,
    gain: f32,
    /// How much of the start isn't meant to be heard.
    skip: usize,
    sound: Vec<f32>,
}

impl Opus {
    /// `head` is what's kept at the start of the file, or nothing if there isn't any.
    pub fn new(head: Option<&[u8]>, channels: usize) -> Result<Self> {
        let (mut channels, mut shared, mut skip, mut gain) = (channels.clamp(1, 2), false, 0, 1.0);
        if let Some(head) = head.filter(|h| h.len() >= 19 && h.starts_with(b"OpusHead")) {
            // An MP4 file has its numbers the other way round, and calls itself version 0.
            let number = |at: usize| if head[8] == 0 { [head[at + 1], head[at]] } else { [head[at], head[at + 1]] };
            skip = u16::from_le_bytes(number(10)) as usize;
            gain = 10f32.powf(i16::from_le_bytes(number(16)) as f32 / 256.0 / 20.0);
            channels = head[9].clamp(1, 2) as usize;
            if head[18] != 0 {
                ensure!(head.len() >= 21, "This file is damaged");
                // Front left and right come first, and share a part if there are any pairs.
                (shared, channels) = (head[19] > 1, if head[20] > 0 { 2 } else { 1 });
            }
        }
        let decoder = OpusDecoder::new(OPUS_RATE, channels).map_err(|_| anyhow!("This file is damaged"))?;
        Ok(Self { decoder, channels, shared, gain, skip, sound: vec![0.0; OpusDecoder::MAX_FRAME_SIZE_48K * channels] })
    }

    /// Adds what's in a packet, but for so much of its end. A damaged one is left out.
    pub fn decode(&mut self, packet: &[u8], spare: usize, frames: &mut Vec<Frame>) {
        let Self { decoder, sound, .. } = self;
        let first = if self.shared { first_part(packet) } else { None };
        if self.shared && first.is_none() {
            return;
        }
        let packet = first.as_deref().unwrap_or(packet);
        let Ok(Ok(len)) = catch_unwind(AssertUnwindSafe(|| decoder.decode_float(packet, sound, false))) else { return };
        let skip = self.skip.min(len);
        self.skip -= skip;
        let heard = skip..len.saturating_sub(spare).max(skip);
        let gain = self.gain;
        frames.extend(sides(&sound[..len * self.channels], self.channels).take(heard.end).skip(heard.start).map(|f| f.map(|s| s * gain)));
    }
}

/// Takes the first part out of a packet that has several. It says how long its last piece is, which
/// one by itself doesn't, so that's left out. (RFC 6716, appendix B.)
fn first_part(packet: &[u8]) -> Option<Vec<u8>> {
    /// A length, and where what's after it starts.
    fn length(packet: &[u8], at: usize) -> Option<(usize, usize)> {
        let first = *packet.get(at)? as usize;
        if first < 252 { Some((first, at + 1)) } else { Some((first + 4 * *packet.get(at + 1)? as usize, at + 2)) }
    }
    let kind = packet.first()? & 3;
    // How many pieces there are, whether each has its own length, and how much there is to spare.
    let (mut at, mut pieces, mut own, mut spare) = (1, [1, 2, 2, 0][kind as usize], kind == 2, 0);
    if kind == 3 {
        let about = *packet.get(1)?;
        (at, pieces, own) = (2, (about & 63) as usize, about & 128 != 0);
        while about & 64 != 0 {
            let more = *packet.get(at)? as usize;
            at += 1;
            spare += more.min(254);
            if more < 255 {
                break;
            }
        }
    }
    let mut total = spare;
    for _ in 1..if own { pieces } else { 1 } {
        let (long, next) = length(packet, at)?;
        (at, total) = (next, total + long);
    }
    let (last, start) = length(packet, at)?;
    total += if own { last } else { last * pieces };
    Some([&packet[..at], packet.get(start..start + total)?].concat())
}

// ---- WavPack ----

/// Only the sound, as there can be a title and so on after it, which the reader would trip over.
fn wavpack_sound(file: &[u8]) -> &[u8] {
    let mut end = 0;
    while let Some(b"wvpk") = file.get(end..end + 4) {
        let Some(size) = file.get(end + 4..end + 8) else { break };
        let next = end + 8 + u32::from_le_bytes(size.try_into().unwrap()) as usize;
        if next > file.len() {
            break; // a cut-off file still has a playable part
        }
        end = next;
    }
    &file[..end]
}

fn wavpack_info(sound: &[u8]) -> Result<StreamInfo> {
    StreamInfo::scan(sound).map_err(|_| anyhow!("This type of WavPack file isn't supported"))
}

pub fn wavpack(path: &Path) -> Result<(Vec<Frame>, u32)> {
    let file = fs::read(path)?;
    guarded(|| {
        let sound = wavpack_sound(&file);
        let info = wavpack_info(sound)?;
        not_too_long(info.total_samples.unwrap_or(0) as usize, info.sample_rate)?;
        let all = decode_stream(sound).map_err(|_| anyhow!("This type of WavPack file isn't supported"))?;
        let full = (1u64 << (all.bits_per_sample.clamp(8, 32) - 1)) as f32;
        let level = |s: &i32| if all.is_float { f32::from_bits(*s as u32) } else { *s as f32 / full };
        let sound: Vec<f32> = all.samples.iter().map(level).collect();
        Ok((sides(&sound, all.channels as usize).collect(), all.sample_rate))
    })
}

// ---- Monkey's Audio ----

pub fn ape(path: &Path) -> Result<(Vec<Frame>, u32)> {
    let file = BufReader::new(File::open(path)?);
    guarded(|| {
        let wrong = |_| anyhow!("This type of Monkey's Audio file isn't supported");
        let mut decoder = ApeDecoder::new(file).map_err(wrong)?;
        let info = decoder.info().clone();
        not_too_long(info.total_samples as usize, info.sample_rate)?;
        let mut bytes = Vec::new();
        for i in 0..decoder.total_frames() {
            match decoder.decode_frame(i) {
                Ok(more) => bytes.extend(more),
                Err(_) if i > 0 => break, // a cut-off file still has a playable part
                Err(e) => return Err(wrong(e)),
            }
        }
        let size = info.bits_per_sample as usize / 8;
        ensure!((1..=4).contains(&size), "This type of Monkey's Audio file isn't supported");
        let level = |sample: &[u8]| {
            // At the top of 32 bits, so that every size of number has the same loudest one.
            let mut top = [0; 4];
            top[4 - size..].copy_from_slice(sample);
            if info.is_big_endian {
                top[4 - size..].reverse();
            }
            if size == 4 && info.is_floating_point {
                return f32::from_le_bytes(top);
            }
            if size == 1 && !info.is_signed_8bit {
                top[3] ^= 0x80;
            }
            (i32::from_le_bytes(top) as f64 / 2f64.powi(31)) as f32
        };
        let sound: Vec<f32> = bytes.chunks_exact(size).map(level).collect();
        Ok((sides(&sound, info.channels as usize).collect(), info.sample_rate))
    })
}

/// These two keep their titles in the same way.
pub fn about(path: &Path, kind: Kind) -> Result<About> {
    guarded(|| {
        let mut file = BufReader::new(File::open(path)?);
        let seconds = match kind {
            Kind::Ape => ApeDecoder::new(&mut file).ok().map(|d| d.info().duration_ms as f64 / 1000.0),
            Kind::WavPack => {
                let info = wavpack_info(wavpack_sound(&fs::read(path)?))?;
                info.total_samples.map(|n| n as f64 / info.sample_rate.max(1) as f64)
            }
            _ => bail!("This type of audio file isn't supported"),
        };
        let tag = ape_decoder::read_tag(&mut file).ok().flatten();
        let text = |text: Option<&str>| text.map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned);
        Ok(About { title: text(tag.as_ref().and_then(|t| t.title())), artist: text(tag.as_ref().and_then(|t| t.artist())), seconds: seconds.filter(|s| *s > 0.0) })
    })
}
