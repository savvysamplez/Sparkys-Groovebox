//! Loads a real file of each type. Each holds two seconds of a 440 Hz tone on the left
//! and 660 Hz on the right, with a title and an artist.

use std::path::PathBuf;

use groovebox_engine::{decode, SAMPLE_RATE};

fn sound(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/sounds").join(name)
}

#[test]
fn every_type_of_file_plays() {
    for name in [
        "tone.mp3", "tone.flac", "tone-24bit.flac", "tone.ogg", "tone-48k.ogg", "tone.m4a", "tone.wav", "tone.aiff",
    ] {
        let frames = decode::load(&sound(name)).unwrap_or_else(|e| panic!("{name}: {e:#}"));
        let seconds = frames.len() as f64 / SAMPLE_RATE as f64;
        assert!((1.95..2.15).contains(&seconds), "{name} is {seconds} seconds long");
        // Each side's pitch, from how often the wave crosses zero in the middle second.
        let middle = &frames[SAMPLE_RATE as usize / 2..SAMPLE_RATE as usize * 3 / 2];
        for (side, hz) in [(0, 440), (1, 660)] {
            let found = middle.windows(2).filter(|w| w[0][side] < 0.0 && w[1][side] >= 0.0).count();
            assert!((hz - 2..=hz + 2).contains(&found), "{name} side {side} plays {found} Hz");
        }
    }
}

#[test]
fn every_type_of_file_gives_its_title() {
    for name in ["tone.mp3", "tone.flac", "tone-24bit.flac", "tone.ogg", "tone.m4a", "tone.aiff"] {
        let about = decode::about(&sound(name)).unwrap_or_else(|e| panic!("{name}: {e:#}"));
        println!("{name}: {about:?}");
        assert_eq!(about.title.as_deref(), Some("Test Töne"), "{name}");
        assert_eq!(about.artist.as_deref(), Some("The Testers"), "{name}");
        assert!((1.9..2.2).contains(&about.seconds.unwrap_or(0.0)), "{name}: {:?}", about.seconds);
    }
}

/// Symphonia 0.6.1 reads the names inside a WAV file, then drops them. The player shows the
/// file's name instead. If this starts failing, WAV can join the list above.
#[test]
fn wav_gives_only_its_length() {
    let about = decode::about(&sound("tone.wav")).unwrap();
    assert_eq!((about.title, about.artist), (None, None));
    assert_eq!(about.seconds, Some(2.0));
}

#[test]
fn opus_is_turned_down_politely() {
    assert!(decode::load(&sound("opus.ogg")).is_err());
}
