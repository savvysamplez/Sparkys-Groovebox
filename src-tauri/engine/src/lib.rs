//! The Groovebox mixing engine: load a song, find its beats, and mix songs together.
//! It knows nothing about the window or the sound card, so it can be tested alone.

pub mod analyse;
pub mod deck;
pub mod decode;
pub mod dsp;
pub mod eq;
pub mod mix;
pub mod song;

/// Every song is converted to this rate when it loads.
pub const SAMPLE_RATE: u32 = 44_100;

/// One stereo frame (left, right).
pub type Frame = [f32; 2];
