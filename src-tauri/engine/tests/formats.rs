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
        "tone.aifc", "tone.mp2", "tone.caf", "tone.mka", "tone.opus", "opus.ogg", "opus.m4a", "surround.opus", "tone.weba", "tone.wv", "tone-24bit.wv",
        "tone-float.wv", #[cfg(windows)] "tone.wma",
    ] {
        let frames = decode::load(&sound(name)).unwrap_or_else(|e| panic!("{name}: {e:#}"));
        let seconds = frames.len() as f64 / SAMPLE_RATE as f64;
        assert!((1.95..2.15).contains(&seconds), "{name} is {seconds} seconds long");
        // Each side's pitch, from how often the wave crosses zero in the middle second.
        let middle = &frames[SAMPLE_RATE as usize / 2..SAMPLE_RATE as usize * 3 / 2];
        for (side, hz) in [(0, 440), (1, 660)] {
            let found = middle.windows(2).filter(|w| w[0][side] < 0.0 && w[1][side] >= 0.0).count();
            assert!((hz - 2..=hz + 2).contains(&found), "{name} side {side} plays {found} Hz");
            let loudest = middle.iter().map(|f| f[side].abs()).fold(0.0, f32::max);
            assert!((0.22..0.28).contains(&loudest), "{name} side {side} is as loud as {loudest}");
        }
    }
}

#[test]
fn every_type_of_file_gives_its_title() {
    for name in ["tone.mp3", "tone.flac", "tone-24bit.flac", "tone.ogg", "tone.m4a", "tone.aiff", "tone.opus", "tone.wv", #[cfg(windows)] "tone.wma"] {
        let about = decode::about(&sound(name)).unwrap_or_else(|e| panic!("{name}: {e:#}"));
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
fn what_cannot_be_read_is_turned_down_politely() {
    let folder = std::env::temp_dir().join(format!("groovebox-formats-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    for start in [&b"wvpk"[..], b"MAC ", b"\x30\x26\xb2\x75\x8e\x66\xcf\x11", b"OggS", b"RIFF", b""] {
        for ending in ["wv", "ape", "wma", "opus", "mp3"] {
            let path = folder.join(format!("spoiled.{ending}"));
            std::fs::write(&path, [start, &[7; 5_000]].concat()).unwrap();
            assert!(decode::load(&path).is_err(), "{start:?} as {ending}");
            let _ = decode::about(&path);
        }
    }
    // One that stops half way still has a playable part, and none of them brings the player down.
    for name in ["tone.opus", "tone.wv", "tone.mp3"] {
        let whole = std::fs::read(sound(name)).unwrap();
        let path = folder.join(name);
        std::fs::write(&path, &whole[..whole.len() / 2]).unwrap();
        let _ = decode::about(&path);
        assert!(decode::load(&path).is_ok_and(|f| f.len() > 20_000), "half of {name}");
    }
    std::fs::remove_dir_all(&folder).unwrap();
}

/// What a file is called doesn't matter, only what's in it.
#[test]
fn a_wrong_name_does_not_matter() {
    let path = std::env::temp_dir().join(format!("groovebox-misnamed-{}.mp3", std::process::id()));
    std::fs::copy(sound("tone.wv"), &path).unwrap();
    assert!(decode::load(&path).is_ok());
    std::fs::remove_file(&path).unwrap();
}
