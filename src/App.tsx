import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open, save } from "@tauri-apps/plugin-dialog";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { engine, type BigGap, type Mix, type Options, type SongInfo } from "./engine";

const AUDIO_FILES = ["mp3", "m4a", "aac", "flac", "wav", "ogg", "aif", "aiff"];
/** How long before the mix "Play the mix" starts. */
const RUN_UP = 12;

type Slot = { state: "empty" } | { state: "loading"; name: string } | { state: "ready"; song: SongInfo };

const START_OPTIONS: Options = {
  mixBeats: 16,
  maxChange: 8,
  bigGap: "echoOut",
  nudgeMs: 0,
  barShiftA: 0,
  barShiftB: 0,
};

const clock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const isAudio = (path: string) => AUDIO_FILES.includes(path.split(".").pop()?.toLowerCase() ?? "");

export function App() {
  const [slots, setSlots] = useState<[Slot, Slot]>([{ state: "empty" }, { state: "empty" }]);
  const [options, setOptions] = useState(START_OPTIONS);
  const [mix, setMix] = useState<Mix | null>(null);
  const [now, setNow] = useState({ position: 0, playing: false });
  const [volume, setVolume] = useState(0.8);
  const [message, setMessage] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const slotsNow = useRef(slots);
  slotsNow.current = slots;

  const attempt = useCallback(async (job: () => Promise<unknown>) => {
    try {
      setMessage(null);
      await job();
    } catch (error) {
      setMessage(String(error));
    }
  }, []);

  const loadInto = useCallback(async (slot: 0 | 1, path: string) => {
    const put = (value: Slot) =>
      setSlots((old) => (slot === 0 ? [value, old[1]] : [old[0], value]));
    setMix(null);
    setMessage(null);
    put({ state: "loading", name: fileName(path) });
    try {
      const song = await engine.loadSong(slot, path);
      // Corrections belong to the song they were made for.
      setOptions((o) => (slot === 0 ? { ...o, barShiftA: 0 } : { ...o, barShiftB: 0, nudgeMs: 0 }));
      put({ state: "ready", song });
    } catch (error) {
      put({ state: "empty" });
      setMessage(`${fileName(path)}: ${error}`);
    }
  }, []);

  const browse = (slot: 0 | 1) =>
    attempt(async () => {
      const path = await open({ filters: [{ name: "Music", extensions: AUDIO_FILES }] });
      if (path) await loadInto(slot, path);
    });

  // Dropped files fill the empty slots first.
  useEffect(() => {
    const listening = getCurrentWebview().onDragDropEvent(async ({ payload }) => {
      setDropping(payload.type === "enter" || payload.type === "over");
      if (payload.type !== "drop") return;
      if (slotsNow.current.some((s) => s.state === "loading")) return;
      const songs = payload.paths.filter(isAudio);
      if (songs.length === 0) {
        setMessage("Drop music files here, such as MP3, M4A, FLAC or WAV. WMA files won't work.");
        return;
      }
      if (songs.length >= 2) {
        await loadInto(0, songs[0]);
        await loadInto(1, songs[1]);
      } else {
        await loadInto(slotsNow.current[0].state === "empty" ? 0 : 1, songs[0]);
      }
    });
    return () => void listening.then((stop) => stop());
  }, [loadInto]);

  const [a, b] = slots;
  const ready = a.state === "ready" && b.state === "ready";

  useEffect(() => {
    if (!ready) return;
    let current = true;
    engine
      .makeMix(options)
      .then((made) => current && setMix(made))
      .catch((error) => current && setMessage(String(error)));
    return () => {
      current = false;
    };
  }, [ready, a, b, options]);

  useEffect(() => {
    const timer = setInterval(() => void engine.status().then(setNow, () => {}), 100);
    return () => clearInterval(timer);
  }, []);

  const playFrom = (seconds: number) => attempt(() => engine.play(Math.max(0, seconds)));
  const togglePlay = () =>
    attempt(() =>
      now.playing ? engine.pause() : engine.play(mix && now.position >= mix.total - 0.1 ? 0 : null),
    );
  const saveClip = () =>
    attempt(async () => {
      const path = await save({ defaultPath: "groovebox-mix.wav", filters: [{ name: "WAV audio", extensions: ["wav"] }] });
      if (path) await engine.saveClip(path);
    });

  const loading = a.state === "loading" || b.state === "loading";
  const change = <K extends keyof Options>(key: K, value: Options[K]) =>
    setOptions((o) => ({ ...o, [key]: value }));

  return (
    <main className={`flex min-h-screen flex-col gap-3 p-3 ${dropping ? "ring-4 ring-inset ring-a" : ""}`}>
      <header className="flex items-baseline justify-between px-1">
        <h1 className="text-lg font-semibold">Sparky's Groovebox</h1>
        <p className="text-quiet">Mix test: pick two songs, or drop them here</p>
      </header>

      <div className="grid grid-cols-2 gap-3">
        <SongCard label="FIRST SONG" tone="a" slot={a} busy={loading} onBrowse={() => browse(0)} />
        <SongCard label="NEXT SONG" tone="b" slot={b} busy={loading} onBrowse={() => browse(1)} />
      </div>

      {message && (
        <p role="alert" className="rounded-lg bg-[#4a2024] px-4 py-3 text-[#ffd9dc]">
          {message}
        </p>
      )}

      {ready && mix ? (
        <>
          <section className="flex flex-col gap-4 rounded-xl bg-panel p-4">
            <div>
              <h2 className="text-xl font-semibold">{headline(mix)}</h2>
              <p className="text-quiet">{detail(mix, options)}</p>
            </div>
            <Timeline mix={mix} position={now.position} onSeek={(s) => void engine.seek(s)} />
            <div className="flex flex-wrap items-center gap-2">
              <button className="min-h-11 rounded-lg bg-ink px-6 font-bold text-ground" onClick={() => playFrom(mix.mixStart - RUN_UP)}>
                Play the mix
              </button>
              <Button onClick={togglePlay}>{now.playing ? "Pause" : "Play"}</Button>
              <Button onClick={() => playFrom(0)}>From the start</Button>
              <Button onClick={saveClip}>Save this mix</Button>
              <label className="ml-auto flex items-center gap-2 text-quiet">
                Volume
                <input
                  type="range" min={0} max={1} step={0.01} value={volume} className="w-32 accent-a"
                  onChange={(e) => {
                    setVolume(+e.target.value);
                    void engine.setVolume(+e.target.value);
                  }}
                />
              </label>
            </div>
          </section>

          <div className="grid grid-cols-2 gap-3">
            <section className="flex flex-col gap-3 rounded-xl bg-panel p-4">
              <h2 className="font-semibold">Mix settings</h2>
              <Choice label="Mix length" value={options.mixBeats} onChange={(v) => change("mixBeats", +v)}
                choices={[[8, "8 beats"], [16, "16 beats"], [32, "32 beats"], [64, "64 beats"]]} />
              <Choice label="Max speed change" value={options.maxChange} onChange={(v) => change("maxChange", +v)}
                choices={[[4, "4%"], [8, "8%"], [12, "12%"]]} />
              <Choice label="If tempos are too far apart" value={options.bigGap} onChange={(v) => change("bigGap", v as BigGap)}
                choices={[["echoOut", "Echo out"], ["shortFade", "Short fade"], ["cut", "Straight cut"]]} />
            </section>
            <section className="flex flex-col gap-3 rounded-xl bg-panel p-4">
              <h2 className="font-semibold">Beat fix</h2>
              {mix.kind === "beatMatch" ? (
                <>
                  <Row label={`Next song's drums${options.nudgeMs ? `: ${Math.abs(options.nudgeMs)} ms ${options.nudgeMs > 0 ? "earlier" : "later"}` : ""}`}>
                    <Button onClick={() => change("nudgeMs", options.nudgeMs + 5)}>Earlier</Button>
                    <Button onClick={() => change("nudgeMs", options.nudgeMs - 5)}>Later</Button>
                  </Row>
                  <Row label="Bar starts on the wrong beat">
                    <Button onClick={() => change("barShiftA", (options.barShiftA + 1) % 4)}>Shift first</Button>
                    <Button onClick={() => change("barShiftB", (options.barShiftB + 1) % 4)}>Shift next</Button>
                  </Row>
                  <Row label="Undo these fixes">
                    <Button onClick={() => setOptions((o) => ({ ...o, nudgeMs: 0, barShiftA: 0, barShiftB: 0 }))}>Reset</Button>
                  </Row>
                </>
              ) : (
                <p className="text-quiet">Only needed when two songs are beat matched.</p>
              )}
            </section>
          </div>
        </>
      ) : (
        <section className="flex flex-1 items-center justify-center rounded-xl border-2 border-dashed border-line p-8 text-center text-quiet">
          {loading
            ? "Listening for the beats. Each song only takes a moment."
            : ready
              ? "Making the mix"
              : "Choose two songs to hear how they mix. Two dance tracks with similar tempos are a good first try."}
        </section>
      )}
    </main>
  );
}

function headline(mix: Mix) {
  switch (mix.kind) {
    case "beatMatch":
      return "Beat matched";
    case "echoOut":
      return "Echo out, then the next song drops in";
    case "shortFade":
      return "Short fade";
    case "cut":
      return "Straight cut";
  }
}

function detail(mix: Mix, options: Options) {
  if (mix.bpmA === null || mix.bpmB === null || mix.change === null) {
    return "One of these songs has no steady beat, so they fade instead.";
  }
  const tempos = `${mix.bpmA.toFixed(1)} BPM into ${mix.bpmB.toFixed(1)} BPM.`;
  const amount = `${Math.abs(mix.change).toFixed(1)}%`;
  if (mix.kind === "beatMatch") {
    if (Math.abs(mix.change) < 0.05) return `${tempos} No speed change is needed.`;
    return `${tempos} The next song plays ${amount} ${mix.change > 0 ? "faster" : "slower"} during the mix, then eases back.`;
  }
  if (Math.abs(mix.change) <= options.maxChange) {
    return `${tempos} The next song is too short to beat match with a mix this long.`;
  }
  return `${tempos} Matching them would need a ${amount} speed change, which is over your ${options.maxChange}% limit.`;
}

function SongCard(props: { label: string; tone: "a" | "b"; slot: Slot; busy: boolean; onBrowse: () => void }) {
  const { slot, tone } = props;
  const colour = tone === "a" ? "text-a" : "text-b";
  const song = slot.state === "ready" ? slot.song : null;
  const title = song ? song.title : slot.state === "loading" ? slot.name : "No song yet";
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl bg-panel p-4">
      <div className="flex justify-between gap-3">
        <div className="min-w-0">
          <p className={`text-xs font-bold ${colour}`}>{props.label}</p>
          <h2 className="truncate text-xl font-semibold" title={title}>{title}</h2>
          <p className="text-quiet">
            {song
              ? `${clock(song.seconds)} long, analysed in ${song.took.toFixed(1)} seconds`
              : slot.state === "loading" ? "Finding the beats…" : "MP3, M4A, FLAC, WAV or OGG"}
          </p>
        </div>
        {song && (
          <div className="shrink-0 text-right">
            <p className="text-2xl font-bold">{song.bpm ? song.bpm.toFixed(1) : "None"}</p>
            <p className="text-quiet">BPM</p>
          </div>
        )}
      </div>
      <div aria-hidden className={`flex h-16 items-center gap-px ${colour}`}>
        {(song?.waveform ?? Array<number>(160).fill(0.03)).map((height, i) => (
          <div key={i} className={`min-w-0 flex-1 bg-current ${song ? "" : "opacity-40"} ${slot.state === "loading" ? "motion-safe:animate-pulse" : ""}`}
            style={{ height: `${Math.max(3, height * 100)}%` }} />
        ))}
      </div>
      <Button onClick={props.onBrowse} disabled={props.busy}>{song ? "Change song" : "Choose a song"}</Button>
    </section>
  );
}

function Timeline({ mix, position, onSeek }: { mix: Mix; position: number; onSeek: (seconds: number) => void }) {
  const percent = (seconds: number) => `${(Math.min(seconds, mix.total) / mix.total) * 100}%`;
  const place =
    position < mix.mixStart ? `First song, mix starts in ${clock(mix.mixStart - position + 0.99)}`
    : position < mix.mixEnd ? "Mixing now"
    : position < mix.settled ? "Next song, easing back to its own speed"
    : "Next song";
  return (
    <div className="flex flex-col gap-2">
      <div className="relative h-8">
        <div aria-hidden className="absolute inset-x-0 inset-y-1.5 overflow-hidden rounded bg-b/50">
          <div className="absolute inset-y-0 left-0 bg-a/60" style={{ width: percent(mix.mixStart) }} />
          <div className="absolute inset-y-0 bg-ink" style={{ left: percent(mix.mixStart), width: `max(4px, calc(${percent(mix.mixEnd)} - ${percent(mix.mixStart)}))` }} />
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-y-0 w-1 -translate-x-1/2 rounded bg-ink ring-2 ring-ground" style={{ left: percent(position) }} />
        <input type="range" aria-label="Position" aria-valuetext={`${clock(position)} of ${clock(mix.total)}`} min={0} max={mix.total} step={0.1} value={Math.min(position, mix.total)}
          onChange={(e) => onSeek(+e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 focus-visible:opacity-30" />
      </div>
      <div className="flex justify-between text-quiet tabular-nums">
        <span>{clock(position)}</span>
        <span>{place}</span>
        <span>{clock(mix.total)}</span>
      </div>
    </div>
  );
}

function Button(props: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button {...props} className="min-h-11 rounded-lg border border-line px-4 enabled:hover:bg-white/5 disabled:opacity-50" />
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <div className="flex shrink-0 gap-2">{children}</div>
    </div>
  );
}

function Choice(props: { label: string; value: string | number; choices: [string | number, string][]; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center justify-between gap-3">
      {props.label}
      <span className="relative shrink-0">
      <select value={props.value} onChange={(e) => props.onChange(e.target.value)} className="min-h-11 w-36 appearance-none rounded-lg border border-line bg-ground px-3">
        {props.choices.map(([value, text]) => (
          <option key={value} value={value}>{text}</option>
        ))}
      </select>
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-quiet">▾</span>
      </span>
    </label>
  );
}
