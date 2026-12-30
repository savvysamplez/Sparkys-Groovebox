//! The Groovebox mixing engine: load a song, find its beats, and mix songs together.
//! It knows nothing about the window or the sound card, so it can be tested alone.

pub mod analyse;
pub mod booth;
pub mod cable;
pub mod chop;
pub mod deck;
pub mod console;
pub mod decode;
pub mod dsp;
pub mod ears;
pub mod eq;
pub mod grab;
pub mod heard;
pub mod mix;
pub mod pads;
pub mod rack;
mod rarer;
pub mod score;
pub mod snippet;
pub mod song;
pub mod wires;
#[cfg(windows)]
mod windows_media;

/// Every song is converted to this rate when it loads.
pub const SAMPLE_RATE: u32 = 44_100;

/// One stereo frame (left, right).
pub type Frame = [f32; 2];
