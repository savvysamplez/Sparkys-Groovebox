//! Says what key each song is in and where someone is singing. It's given the models' folder and the songs.

use std::{path::Path, time::Instant};

use groovebox_engine::{decode, ears};

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut heard = ears::Ears::new(Path::new(&args[0]))?;
    for (i, path) in args[1..].iter().enumerate() {
        let frames = decode::load(Path::new(path))?;
        let clock = Instant::now();
        let key = ears::key(&frames);
        let (for_key, clock) = (clock.elapsed(), Instant::now());
        let voices = heard.voices(&frames)?;
        println!("{i}: key {key:?} in {for_key:.1?}, voices in {:.1?}", clock.elapsed());
        println!("  {}", voices.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(" "));
    }
    Ok(())
}
