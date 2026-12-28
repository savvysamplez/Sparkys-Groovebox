// Music from outside the player: the sites to choose from, and what's playing.

import type { Now, Outside, Site } from "./engine";

export const SITES: Site[] = [
  { name: "Spotify", address: "https://open.spotify.com/" },
  { name: "TuneIn", address: "https://tunein.com/" },
  { name: "YouTube", address: "https://www.youtube.com/" },
  { name: "YouTube Music", address: "https://music.youtube.com/" },
  { name: "SoundCloud", address: "https://soundcloud.com/" },
  { name: "Mixcloud", address: "https://www.mixcloud.com/" },
  { name: "BBC Sounds", address: "https://www.bbc.co.uk/sounds" },
  { name: "Apple Music", address: "https://music.apple.com/" },
  { name: "Amazon Music", address: "https://music.amazon.co.uk/" },
  { name: "Deezer", address: "https://www.deezer.com/" },
  { name: "Tidal", address: "https://listen.tidal.com/" },
];

/** Tidies up what was typed, such as "www.example.com". Gives back `null` if it isn't a web address. */
export function siteFrom(typed: string): Site | null {
  const text = typed.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) && !/^[^/:]+:\d/.test(text) ? text : `https://${text}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".") || /\s/.test(text)) return null;
    return { name: url.hostname.replace(/^www\./, ""), address: url.href };
  } catch {
    return null;
  }
}

/** The player as it looks to the visuals, which move to whichever music is on. */
export function whatsOn(now: Now, outside: Outside): Now {
  if (!outside.on) return now;
  const { title, artist, playing } = outside;
  // Each song needs a number of its own, so the visual changes with it.
  const id = -1 - [...`${title}\n${artist}`].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 1e9, 7);
  return { ...now, playing, current: title ? { id, title, artist, bpm: null, seconds: 0, outline: [], loading: false } : null };
}
