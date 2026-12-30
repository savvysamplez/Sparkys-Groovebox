//! The computer's keys, for playing a synth while its own window is in front. Windows gives them all to that window,
//! so these are looked at here instead. It's only while playing with the keys is switched on and one of the plugins'
//! windows is in front, and only the keys that are notes or go up or down an octave.

use std::{
    sync::{
        atomic::{AtomicU32, Ordering::Relaxed},
        Arc,
    },
    thread,
    time::Duration,
};

/// Where each key is on the keyboard, whatever is written on it, by the name that the screen has for it.
const KEYS: [(&str, u32); 40] = [
    ("KeyZ", 0x2C), ("KeyS", 0x1F), ("KeyX", 0x2D), ("KeyD", 0x20), ("KeyC", 0x2E), ("KeyV", 0x2F), ("KeyG", 0x22), ("KeyB", 0x30), ("KeyH", 0x23), ("KeyN", 0x31),
    ("KeyJ", 0x24), ("KeyM", 0x32), ("Comma", 0x33), ("KeyL", 0x26), ("Period", 0x34), ("Semicolon", 0x27), ("Slash", 0x35),
    ("KeyQ", 0x10), ("Digit2", 0x03), ("KeyW", 0x11), ("Digit3", 0x04), ("KeyE", 0x12), ("KeyR", 0x13), ("Digit5", 0x06), ("KeyT", 0x14), ("Digit6", 0x07),
    ("KeyY", 0x15), ("Digit7", 0x08), ("KeyU", 0x16), ("KeyI", 0x17), ("Digit9", 0x0A), ("KeyO", 0x18), ("Digit0", 0x0B), ("KeyP", 0x19), ("BracketLeft", 0x1A), ("BracketRight", 0x1B),
    ("Minus", 0x0C), ("Equal", 0x0D), ("NumpadSubtract", 0x4A), ("NumpadAdd", 0x4E),
];
/// How often to look while they're being played, and otherwise.
const PLAYING: Duration = Duration::from_millis(2);
const WAITING: Duration = Duration::from_millis(40);

/// Which of `KEYS` are down, and what has changed since it was last asked.
#[derive(Default)]
struct Down(u64);

impl Down {
    /// With `held`, Ctrl, Alt or the Windows key is down, so whatever is pressed now is a shortcut.
    fn look(&mut self, held: bool, is_down: impl Fn(usize) -> bool, mut tell: impl FnMut(&'static str, bool)) {
        for (i, (name, _)) in KEYS.iter().enumerate() {
            let (was, now) = (self.0 & 1 << i != 0, is_down(i));
            if now != was && !(now && held) {
                self.0 ^= 1 << i;
                tell(name, now);
            }
        }
    }
}

/// Watches the keys for as long as it's switched on.
#[derive(Clone, Default)]
pub struct Fingers(Arc<AtomicU32>);

impl Fingers {
    /// `in_front` says whether the keys go to a plugin now. `tell` hears each one go down and up.
    pub fn watch(&self, in_front: impl Fn() -> bool + Send + 'static, tell: impl Fn(&'static str, bool) + Send + 'static) {
        let turn = self.0.fetch_add(1, Relaxed) + 1;
        let latest = self.0.clone();
        thread::spawn(move || {
            let mut down = Down::default();
            let codes = codes();
            let mut before = false;
            while latest.load(Relaxed) == turn {
                let front = in_front();
                if front && !before {
                    // What was down already isn't being played, such as a shortcut that opened the window.
                    KEYS.iter().enumerate().for_each(|(i, _)| down.0 |= u64::from(is_down(codes[i])) << i);
                } else if front {
                    down.look(shortcut(), |i| is_down(codes[i]), &tell);
                } else {
                    down.look(false, |_| false, &tell);
                }
                before = front;
                thread::sleep(if front { PLAYING } else { WAITING });
            }
            down.look(false, |_| false, &tell);
        });
    }

    pub fn stop(&self) {
        self.0.fetch_add(1, Relaxed);
    }
}

#[cfg(windows)]
fn codes() -> [u32; KEYS.len()] {
    use windows::Win32::UI::Input::KeyboardAndMouse::{MapVirtualKeyW, MAPVK_VSC_TO_VK_EX, VK_ADD, VK_SUBTRACT};
    KEYS.map(|(name, place)| match name {
        // Those two share their places with other keys.
        "NumpadAdd" => VK_ADD.0.into(),
        "NumpadSubtract" => VK_SUBTRACT.0.into(),
        _ => unsafe { MapVirtualKeyW(place, MAPVK_VSC_TO_VK_EX) },
    })
}
#[cfg(windows)]
fn is_down(code: u32) -> bool {
    code != 0 && unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(code as i32) } < 0
}
#[cfg(windows)]
fn shortcut() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN};
    [VK_CONTROL, VK_MENU, VK_LWIN, VK_RWIN].iter().any(|key| is_down(key.0.into()))
}

#[cfg(not(windows))]
fn codes() -> [u32; KEYS.len()] {
    [0; KEYS.len()]
}
#[cfg(not(windows))]
fn is_down(_: u32) -> bool {
    false
}
#[cfg(not(windows))]
fn shortcut() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_go_down_and_up_once() {
        let (mut down, mut said) = (Down::default(), Vec::new());
        down.look(false, |i| i < 2, |name, on| said.push((name, on)));
        down.look(false, |i| i < 2, |name, on| said.push((name, on)));
        down.look(false, |i| i == 1, |name, on| said.push((name, on)));
        // With Ctrl nothing starts, but what's down can still end.
        down.look(true, |i| i == 5, |name, on| said.push((name, on)));
        assert_eq!(said, [("KeyZ", true), ("KeyS", true), ("KeyZ", false), ("KeyS", false)]);
    }

    #[test]
    #[cfg(windows)]
    fn every_key_is_a_different_one() {
        let mut codes = codes().to_vec();
        codes.sort();
        codes.dedup();
        assert!(codes.len() == KEYS.len() && codes[0] != 0, "{codes:?}");
    }
}
