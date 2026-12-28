//! The play, pause and skip keys on keyboards and headphones, which work even when
//! another window is in front. Windows also shows the song by its volume control.

use anyhow::Result;
use groovebox_player::dj::{Ask, Desk, Now};

#[cfg(windows)]
mod keys {
    use super::*;
    use windows::{
        core::{factory, Ref, HSTRING},
        Foundation::TypedEventHandler,
        Media::{
            MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls as Controls,
            SystemMediaTransportControlsButton as Button,
            SystemMediaTransportControlsButtonPressedEventArgs as Pressed,
        },
        Win32::{Foundation::HWND, System::WinRT::ISystemMediaTransportControlsInterop},
    };

    pub struct MediaKeys(Controls);

    impl MediaKeys {
        pub fn new(window: HWND, desk: Desk) -> Result<Self> {
            let maker = factory::<Controls, ISystemMediaTransportControlsInterop>()?;
            // The window outlives these controls, as both last until the app closes.
            let controls: Controls = unsafe { maker.GetForWindow(window)? };
            controls.SetIsPlayEnabled(true)?;
            controls.SetIsPauseEnabled(true)?;
            controls.SetIsNextEnabled(true)?;
            controls.ButtonPressed(&TypedEventHandler::new(move |_: Ref<Controls>, pressed: Ref<Pressed>| {
                match pressed.ok()?.Button()? {
                    Button::Play => desk.ask(Ask::Resume),
                    Button::Pause | Button::Stop => desk.ask(Ask::Pause),
                    Button::Next => desk.ask(Ask::Skip),
                    _ => {}
                }
                Ok(())
            }))?;
            Ok(Self(controls))
        }

        /// Leaves the keys to whatever else is playing.
        pub fn hide(&self) {
            let _ = self.0.SetIsEnabled(false);
        }

        pub fn show(&self, now: &Now) -> Result<()> {
            let Some(song) = &now.current else {
                return Ok(self.0.SetIsEnabled(false)?);
            };
            self.0.SetIsEnabled(true)?;
            self.0.SetPlaybackStatus(if now.playing { MediaPlaybackStatus::Playing } else { MediaPlaybackStatus::Paused })?;
            let display = self.0.DisplayUpdater()?;
            display.SetType(MediaPlaybackType::Music)?;
            let music = display.MusicProperties()?;
            music.SetTitle(&HSTRING::from(&song.title))?;
            music.SetArtist(&HSTRING::from(&song.artist))?;
            Ok(display.Update()?)
        }
    }
}

#[cfg(windows)]
pub use keys::MediaKeys;
