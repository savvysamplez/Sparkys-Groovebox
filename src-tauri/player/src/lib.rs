//! Everything the player does apart from the window: the library, finding beats in the
//! background, choosing what comes next, and mixing it in.

pub mod cable;
pub mod choose;
pub mod copies;
pub mod dj;
pub mod files;
pub mod finder;
pub mod library;
pub mod listen;
pub mod rack;
pub mod sampler;
pub mod sound;
pub mod studio;
pub mod visuals;

use finder::State;

/// News for the screen.
#[derive(Clone, Debug)]
pub enum News {
    /// What's playing, what's next or the queue changed.
    Now,
    /// These songs' details changed.
    Songs(Vec<i64>),
    /// Songs or lists were added or taken away.
    Library,
    /// How far the beat finder has got, and the song it's on.
    Beats { progress: State, finding: Option<i64> },
    /// Something the user should know.
    Notice(String),
}

/// Passes news on. Called from several threads.
pub type Tell = std::sync::Arc<dyn Fn(News) + Send + Sync>;
