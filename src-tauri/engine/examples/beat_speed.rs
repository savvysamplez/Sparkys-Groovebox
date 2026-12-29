//! Times finding beats, and compares the quick way with beats that were found by listening to whole songs.
//! It's given the models' folder, a list of songs with their known beats, and how to do it.
use std::{path::Path, time::Instant};
use groovebox_engine::{analyse::{Analyser, Beats}, song::Song};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mut analyser = Analyser::new(Path::new(&args[1])).unwrap();
    let (mut open, mut heard, mut seconds, mut n) = (0.0, 0.0, 0.0, 0);
    let (mut same, mut fell, mut wrong) = (0, 0, 0);
    for line in std::fs::read_to_string(&args[2]).unwrap().lines() {
        let (path, hex) = line.split_once('\t').unwrap();
        let bytes: Vec<u8> = (0..hex.len() / 2).map(|i| u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).unwrap()).collect();
        let known = Beats::from_bytes(&bytes);
        let clock = Instant::now();
        let Ok(song) = Song::open(Path::new(path)) else { continue };
        open += clock.elapsed().as_secs_f64();
        (seconds, n) = (seconds + song.seconds(), n + 1);
        let clock = Instant::now();
        let found = analyser.quick(&song.frames, song.starts, song.ends).unwrap();
        heard += clock.elapsed().as_secs_f64();
        let name: String = Path::new(path).file_name().unwrap().to_string_lossy().chars().take(40).collect();
        match (found, known) {
            (None, known) => { fell += 1; println!("  whole needed, {:?}: {name}", known.map(|k| (k.bpm * 100.0).round() / 100.0)); }
            (Some(q), None) => { wrong += 1; println!("  known to have no beat, quick says {:.2}: {name}", q.bpm); }
            (Some(q), Some(k)) => {
                // How far each quick beat is from the nearest known one, and whether the bars agree.
                let mut off: Vec<f64> = Vec::new();
                let mut bars = 0;
                for (t, bar) in q.times.iter().zip(&q.is_bar) {
                    if *t < k.times[0] - 0.1 || *t > k.times[k.times.len() - 1] + 0.1 { continue; }
                    let i = (k.position(*t).round().max(0.0) as usize).min(k.times.len() - 1);
                    off.push((t - k.times[i]).abs());
                    bars += (*bar == k.is_bar[i]) as usize;
                }
                off.sort_by(f64::total_cmp);
                let (mid, late, bars) = (off[off.len() / 2], off[off.len() * 95 / 100], bars as f64 / off.len() as f64);
                if (q.bpm / k.bpm - 1.0).abs() < 0.001 && mid < 0.008 && bars > 0.9 {
                    same += 1;
                } else {
                    wrong += 1;
                    println!("  WRONG {:.2} not {:.2}, off by {:.0} ms and {:.0} ms at worst, bars {:.0}%: {name}", q.bpm, k.bpm, mid * 1e3, late * 1e3, bars * 100.0);
                }
            }
        }
    }
    let each = |t: f64| t / n as f64;
    println!("{n} songs of {:.0} s. Each: open {:.2} s, quick {:.2} s. Same {same}, whole needed {fell}, different {wrong}", each(seconds), each(open), each(heard));
}
