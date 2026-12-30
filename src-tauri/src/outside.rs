//! Music from outside the player: a web browser, Spotify, or a site in the player's own
//! online window. The visuals listen to it, and Windows says what it is and can pause it.

use std::{
    sync::{
        atomic::{AtomicU64, Ordering::Relaxed},
        mpsc::{channel, RecvTimeoutError, Sender},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};

use groovebox_engine::deck::Controls;
use groovebox_player::listen::Listener;
use serde::Serialize;

/// Listening stops by itself after this many minutes with nothing to hear, as it keeps the PC awake.
const GIVE_UP: u64 = 15;
/// How often to look at what's playing.
const LOOK: Duration = Duration::from_millis(700);

/// What the screen shows about it.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Playing {
    /// Whether the player is listening.
    pub on: bool,
    pub playing: bool,
    /// Empty if whatever is playing doesn't say.
    pub title: String,
    pub artist: String,
    pub can_toggle: bool,
    pub can_skip: bool,
}

enum Do {
    /// Listening was turned on or off.
    Look,
    Pause,
    Toggle,
    Skip,
}

#[derive(Clone)]
pub struct Outside {
    listener: Arc<Listener>,
    playing: Arc<Mutex<Playing>>,
    /// How many quiet minutes to wait before it stops, or 0 to go on for ever.
    patience: Arc<AtomicU64>,
    send: Sender<Do>,
}

impl Outside {
    /// How many quiet minutes to wait before it stops listening, or 0 to go on for ever.
    pub fn wait_for(&self, minutes: u64) {
        self.patience.store(minutes, Relaxed);
    }

    /// `changed` is told what to show, and `say` is told what the user should know.
    pub fn start(controls: Arc<Controls>, changed: impl Fn(&Playing) + Send + 'static, say: impl Fn(String) + Clone + Send + 'static) -> Self {
        let (send, asked) = channel();
        let trouble = say.clone();
        let listener = Listener::start(controls, move |problem| trouble(problem));
        let outside = Self { listener, playing: Arc::default(), patience: Arc::new(AtomicU64::new(GIVE_UP)), send };
        let this = outside.clone();
        thread::spawn(move || {
            let mut player = players::Players::default();
            loop {
                let on = this.listener.is_on();
                // With nothing to watch there's nothing to do until it's asked for.
                let ask = if on { asked.recv_timeout(LOOK) } else { asked.recv().map_err(|_| RecvTimeoutError::Disconnected) };
                match ask {
                    Ok(Do::Look) | Err(RecvTimeoutError::Timeout) => {}
                    Ok(Do::Pause) => player.pause(),
                    Ok(Do::Toggle) => player.toggle(),
                    Ok(Do::Skip) => player.skip(),
                    Err(RecvTimeoutError::Disconnected) => return,
                }
                let minutes = this.patience.load(Relaxed);
                if this.listener.is_on() && minutes > 0 && this.listener.quiet_for() > Duration::from_secs(minutes * 60) {
                    this.listener.listen(false);
                    let long = if minutes == 60 { "an hour".into() } else { format!("{minutes} minutes") };
                    say(format!("Nothing has played for {long}, so the Groovebox stopped listening."));
                }
                let mut new = Playing::default();
                if this.listener.is_on() {
                    // Not everything tells Windows that it's playing, but it can still be heard.
                    let hearing = this.listener.hears();
                    new = player.look(hearing);
                    new.on = true;
                    new.playing |= hearing && !new.can_toggle;
                }
                let mut old = this.playing.lock().unwrap();
                if *old != new {
                    *old = new.clone();
                    drop(old);
                    changed(&new);
                }
            }
        });
        outside
    }

    pub fn listen(&self) {
        self.listener.listen(true);
        self.ask(Do::Look);
    }

    /// Stops listening, and pauses what was playing if the player is starting a song of its own.
    pub fn stop(&self, pause: bool) {
        let was_on = self.is_on();
        self.listener.listen(false);
        self.ask(if pause && was_on { Do::Pause } else { Do::Look });
    }

    pub fn toggle(&self) {
        self.ask(Do::Toggle);
    }

    pub fn skip(&self) {
        self.ask(Do::Skip);
    }

    pub fn is_on(&self) -> bool {
        self.listener.is_on()
    }

    fn ask(&self, what: Do) {
        let _ = self.send.send(what);
    }

    pub fn heard(&self) -> Vec<u8> {
        self.listener.heard()
    }

    pub fn playing(&self) -> Playing {
        self.playing.lock().unwrap().clone()
    }
}

#[cfg(windows)]
mod players {
    use windows::{
        core::Result,
        Media::Control::{
            GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
        },
    };

    use super::Playing;

    /// The things on this PC that tell Windows what they're playing. The player itself is
    /// taken off Windows' list while it's listening.
    #[derive(Default)]
    pub struct Players {
        manager: Option<Manager>,
        /// The one that was playing last, so it can be started again.
        last: Option<Session>,
        /// How many looks in a row there's been sound that nothing says it's making.
        unexplained: u32,
    }

    fn is_playing(session: &Session) -> bool {
        session.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).is_ok_and(|s| s == Status::Playing)
    }

    impl Players {
        fn find(&mut self, hearing: bool) -> Result<Option<Session>> {
            if self.manager.is_none() {
                self.manager = Some(Manager::RequestAsync()?.join()?);
            }
            let Some(manager) = &self.manager else { return Ok(None) };
            // The one Windows thinks matters most goes first.
            let mut all: Vec<Session> = manager.GetCurrentSession().into_iter().collect();
            all.extend(manager.GetSessions()?);
            let app = |s: &Session| s.SourceAppUserModelId().unwrap_or_default();
            let last = self.last.take().and_then(|l| all.iter().find(|s| app(s) == app(&l)).cloned());
            // Some say they're playing when there's nothing to hear, so without any sound it
            // stays with the last one. That's also how one that was paused can be started again.
            let playing = || all.iter().find(|s| is_playing(s)).cloned();
            let found = if hearing { playing() } else { last.clone().or_else(playing) };
            self.unexplained = if hearing && found.is_none() { self.unexplained + 1 } else { 0 };
            // Something that doesn't tell Windows is playing. Straight after a pause it's only the end of the sound.
            if self.unexplained > 4 {
                return Ok(None);
            }
            Ok(found.or(last).or_else(|| all.first().cloned()))
        }

        pub fn look(&mut self, hearing: bool) -> Playing {
            self.last = self.find(hearing).unwrap_or_else(|_| {
                self.manager = None; // ask Windows afresh next time
                None
            });
            self.last.as_ref().and_then(|s| describe(s).ok()).unwrap_or_default()
        }

        pub fn toggle(&self) {
            let _ = self.last.as_ref().map(|s| s.TryTogglePlayPauseAsync().and_then(|a| a.join()));
        }

        pub fn skip(&self) {
            let _ = self.last.as_ref().map(|s| s.TrySkipNextAsync().and_then(|a| a.join()));
        }

        pub fn pause(&self) {
            let _ = self.last.as_ref().filter(|s| is_playing(s)).map(|s| s.TryPauseAsync().and_then(|a| a.join()));
        }
    }

    fn describe(session: &Session) -> Result<Playing> {
        let about = session.TryGetMediaPropertiesAsync()?.join()?;
        let can = session.GetPlaybackInfo()?.Controls()?;
        let playing = is_playing(session);
        Ok(Playing {
            on: true,
            playing,
            title: about.Title()?.to_string(),
            artist: about.Artist()?.to_string(),
            can_toggle: can.IsPlayPauseToggleEnabled()? || if playing { can.IsPauseEnabled()? } else { can.IsPlayEnabled()? },
            can_skip: can.IsNextEnabled()?,
        })
    }
}

#[cfg(not(windows))]
mod players {
    #[derive(Default)]
    pub struct Players;
    impl Players {
        pub fn look(&mut self, _hearing: bool) -> super::Playing {
            Default::default()
        }
        pub fn toggle(&self) {}
        pub fn skip(&self) {}
        pub fn pause(&self) {}
    }
}
