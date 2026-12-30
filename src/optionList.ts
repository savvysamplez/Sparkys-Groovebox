// Every option there is, in the order the Options page shows them. A new one gets a line here, in the
// section of whatever it belongs to. If it's only a choice, settings.ts says what it can be.

import { ACTIONS, inGroup, nameOf, putBack, setOf, SETS, zoomsMusic, type ActionId, type Keys } from "./actions.ts";
import { SIZES, WRITING } from "./bigness.ts";
import type { Cable, List, Pads, Progress, Sample, Speakers, Switches, View, Watch } from "./engine.ts";
import { STEPS } from "./groove.ts";
import { COLOURS, controlsOf, LOOK, PLANS, withControls } from "./look.ts";
import { IDS, keep, SETTINGS, settingsFrom, type SettingId } from "./settings.ts";
import { SHORTEST, SHORTESTS } from "./sift.ts";

type Control =
  | { kind: "flip"; on: boolean; set: (on: boolean) => void }
  /** `at` is which of them it's set to. */
  | { kind: "pick"; at: number; all: string[]; set: (at: number) => void }
  | { kind: "slide"; value: number; min: number; max: number; step: number; plain: number; set: (value: number) => void }
  | { kind: "press"; text: string; act: (from: HTMLElement) => void; danger?: boolean }
  | { kind: "key"; action: ActionId }
  /** Only says something. */
  | { kind: "says"; text: string };
export type Row = {
  name: string;
  hint: string;
  /** What else someone might look for it by. */
  also?: string;
  /** Puts it back to how it starts, if it has been changed. */
  back?: () => void;
  /** Why it can't be changed at the moment. */
  off?: string;
} & Control;
/** `panel` is something bigger that takes the place of the rows once its section is open. */
export type Group = { name: string; rows: Row[]; note?: string; panel?: "theme" };
export type Section = { name: string; groups: Group[] };
export type Tab = { name: TabName; sections: Section[] };

export const TABS = ["Groovebox", "DJ", "Sampler", "Studio", "Visuals"] as const;
export type TabName = (typeof TABS)[number];

export type Now = {
  view: View;
  change: (part: Partial<View>) => void;
  switches: Switches;
  onSwitches: (switches: Switches) => void;
  keys: Keys;
  lists: List[];
  /** The equaliser is on its eighteen bands, and not the five. */
  many: boolean;
  /** The user's saved grooves, once they're known. */
  grooves: Sample[];
  /** What goes for all the pads, once it's known. */
  pads: Pads | null;
  /** How many songs have mix points of the user's own. */
  marked: number;
  progress: Progress;
  cable: Cable;
  watch: Watch;
  watches: { value: Watch; name: string }[];
  /** What there is to play through, once it's known. */
  speakers: Speakers[];
  /** What the buttons do, and what isn't kept in the view. */
  does: {
    go: (tab: TabName, section: string) => void;
    copies: () => void;
    pauseBeats: (paused: boolean) => void;
    cable: (on: boolean) => void;
    many: (on: boolean) => void;
    pads: (part: Partial<Pads>) => void;
    app: (id: string, on: boolean) => void;
    myKeys: (from: HTMLElement) => void;
    saveKeys: () => void;
    putKeysBack: () => void;
    visuals: () => void;
    folder: (of: "samples" | "grooves" | "visuals" | "themes" | "racks") => void;
    saveOptions: () => void;
    openOptions: () => void;
    allBack: () => void;
  };
};

/** As `Switches` is before anything is changed, in choose.rs. */
export const PLAIN_SWITCHES: Switches = { shuffle: false, noReplay: true, repeat: false, matchKeys: false, after: "same", afterList: null, maxChange: 8, style: "auto", bars: 0, fade: 0, glide: 4, longest: 0, whole: false, partVoices: false, level: true };

const GRIDS = [["off", "Off"], ["bars", "Bars"], ["beats", "Beats"], ["halves", "Half beats"], ["quarters", "Quarter beats"]] as const;
const LENGTHS = [[30, "30 seconds"], [45, "45 seconds"], [60, "1 minute"], [90, "1½ minutes"], [120, "2 minutes"]] as const;
const STAYS = [[30, "30 seconds"], [60, "1 minute"], [90, "1½ minutes"], [120, "2 minutes"], [180, "3 minutes"], [300, "5 minutes"], [0, "The whole song"]] as const;
const AUTO = [[0, "Automatic"]] as const;

/** Written the same way each time: what it's called, what it does, what it is, and what it is at first. */
const flip = (name: string, hint: string, on: boolean, plain: boolean, set: (on: boolean) => void, more?: Pick<Row, "also" | "off">): Row => ({ kind: "flip", name, hint, on, set, ...more, ...(on !== plain && { back: () => set(plain) }) });
function pick<T>(name: string, hint: string, value: T, plain: NoInfer<T>, all: readonly (readonly [NoInfer<T>, string])[], set: (to: NoInfer<T>) => void, more?: Pick<Row, "also" | "off">): Row {
  const at = Math.max(0, all.findIndex(([v]) => v === value));
  return { kind: "pick", name, hint, at, all: all.map(([, text]) => text), set: (i) => set(all[i][0]), ...more, ...(value !== plain && { back: () => set(plain) }) };
}
const press = (name: string, hint: string, text: string, act: (from: HTMLElement) => void, more?: Pick<Row, "also" | "off"> & { danger?: boolean }): Row => ({ kind: "press", name, hint, text, act, ...more });

export function optionList(now: Now): Tab[] {
  const { view, change, switches, onSwitches, keys, progress, does } = now;

  // ---- Settings that are only choices ----

  const settings = settingsFrom(view.set);
  const own = (id: SettingId, more?: Pick<Row, "also" | "off">): Row => {
    const { name, hint, plain, ...one } = SETTINGS[id];
    const set = (value: unknown) => change({ set: keep(view.set, id, value as never) });
    return one.kind === "flip" ? flip(name, hint, settings[id] as boolean, plain as boolean, set, more) : pick<unknown>(name, hint, settings[id], plain, one.all, set, more);
  };

  // ---- What new grooves start from, and where finished songs go ----

  const { base = null, songList = null } = view;
  // One that has gone still shows, or it would look as though they started empty.
  const bases = [...now.grooves, ...(base && !now.grooves.some((g) => g.path === base.path) ? [base] : [])];
  const startsFrom = pick("Start from", "An empty one, or one of your own grooves to build on. That one’s own file is left alone.", base?.path ?? "", "", [["", "Empty"], ...bases.map((g) => [g.path, g.name] as const)], (path) => change({ base: bases.find((g) => g.path === path) ?? null }), { also: "template default" });
  const goesTo = now.lists.some((l) => l.id === songList) ? songList : null;
  const addTo = pick("Add it to", "The library always gets it. It can go in one of your lists as well.", goesTo, null, [[null, "Only the library"], ...now.lists.map((l) => [l.id, l.name] as const)], (songList) => change({ songList }), { also: "playlist" });

  // ---- What it all comes out of ----

  const wantedSpeakers = view.speakers ?? null;
  const there = !wantedSpeakers || now.speakers.some((s) => s.id === wantedSpeakers.id);
  const speakers = [...now.speakers, ...(there ? [] : [wantedSpeakers])];
  const playsOn = pick("Play through", there ? "Speakers, headphones or a TV. The first follows whatever you choose in Windows." : "It isn’t plugged in, so it’s playing through the ones Windows uses until it is.", wantedSpeakers?.id ?? "", "", [["", "The ones Windows uses"], ...speakers.map((s) => [s.id, s.name] as const)], (id) => change({ speakers: speakers.find((s) => s.id === id) ?? null }), { also: "speakers headphones output device soundcard hdmi" });

  // ---- Auto mix ----

  const mix = (part: Partial<Switches>) => onSwitches({ ...switches, ...part });
  const { style, shuffle } = switches;
  const mixFlip = (id: "shuffle" | "noReplay" | "repeat" | "matchKeys" | "partVoices" | "level" | "whole", name: string, hint: string, off?: string | false) =>
    flip(name, hint, switches[id], PLAIN_SWITCHES[id], (on) => mix({ [id]: on }), { also: "auto mix automix", ...(off && { off }) });
  const mixPick = (id: "bars" | "fade" | "maxChange" | "glide" | "longest", name: string, hint: string, all: readonly (readonly [number, string])[], off?: string | false) =>
    pick(name, hint, switches[id], PLAIN_SWITCHES[id], all, (to) => mix({ [id]: to }), { also: "auto mix automix", ...(off && { off }) });
  const notMatching = style !== "auto" && "This is for the Automatic mix style.";
  const backToBack = style === "backToBack" && "Songs don’t overlap in the Back to back mix style.";
  // A list that has been deleted leaves it carrying on from the one that's playing.
  const list = now.lists.find((l) => l.id === switches.afterList);
  const after = switches.after !== "list" ? switches.after : switches.afterList === null ? "all" : list ? String(list.id) : "same";
  const afters: [string, string][] = [["same", "Carry on"], ["stop", "Stop"], ["all", "Go to all songs"], ...now.lists.map((l): [string, string] => [String(l.id), `Go to ${l.name}`])];
  const setAfter = (to: string) => mix(to === "same" || to === "stop" ? { after: to, afterList: null } : { after: "list", afterList: to === "all" ? null : Number(to) });
  const songs = (count: number) => `${count} ${count === 1 ? "song" : "songs"}`;

  // ---- What's kept elsewhere in the view ----

  const writing = view.writing ?? WRITING;
  const layout = view.layout ?? { sizes: {}, folded: [] };
  const fold = (panel: "left" | "right", name: string, hint: string) =>
    flip(name, hint, !layout.folded.includes(panel), true, (on) => change({ layout: { ...layout, folded: on ? layout.folded.filter((p) => p !== panel) : [...layout.folded, panel] } }));
  const look = view.sampler ?? LOOK;
  const order = view.plugins ?? { by: "type" as const, flipped: false };

  // ---- Shortcuts ----

  const key = (id: ActionId): Row => ({ kind: "key", action: id, name: nameOf(id), hint: "Click its keys to change them, or + to add more.", also: "keyboard shortcut key", ...(keys.mine[id] !== undefined && { back: () => change({ keys: putBack(keys, id) }) }) });
  const keysIn = (...ids: ActionId[]) => ids.map(key);
  const mixing: ActionId[] = ["mixNow", "skip"];
  const forDeck = (n: string) => ACTIONS.filter((a) => a.in[0] === "decks" && a.name.includes(`deck ${n}`)).map((a) => key(a.id));
  const shared = (other: string): Group => ({ name: `Shared with the ${other}`, rows: inGroup(["studio", "sampler"]).map((a) => key(a.id)), note: `Changing one of these changes it in the ${other} too.` });
  const set = setOf(keys.set);
  const changes = Object.keys(keys.mine).length + (keys.music === undefined ? 0 : 1);
  const mine = changes === 0 && "You haven’t changed any keys yet.";

  return [
    {
      name: "Groovebox",
      sections: [
        {
          name: "Starting and closing",
          groups: [
            { name: "When it opens", rows: [own("opensOn", { also: "startup start launch page first" }), own("lastList", { also: "startup" }), own("carryOn", { also: "startup resume" }), own("opensWindows", { also: "startup" }), own("opensVisuals", { also: "startup milkdrop" })] },
            { name: "When it closes", rows: [own("closeAsk", { also: "exit quit confirm" }), own("closeFade", { also: "exit quit" })] },
            { name: "While it’s open", rows: [own("awake", { also: "sleep power" }), own("screenOn", { also: "display sleep power" }), own("inFront", { also: "on top" })] },
          ],
        },
        {
          name: "Themes",
          groups: [
            {
              name: "Theme",
              panel: "theme",
              rows: [
                press("Theme", "Choose one, or make your own.", "Choose…", () => does.go("Groovebox", "Themes"), { also: "dark light colours skin" }),
                press("Contrast, colour and corners", "How strong it all looks, and from square to round.", "Change…", () => does.go("Groovebox", "Themes")),
                press("Every colour", "Including the sixteen for samples and pads.", "Change…", () => does.go("Groovebox", "Themes"), { also: "sixteen sample pad" }),
              ],
            },
          ],
        },
        {
          name: "Size and layout",
          groups: [
            {
              name: "Writing and buttons",
              rows: [
                pick("Size", writing.own ? "It’s the same in every window, unless you zoom one or it’s too small." : "They get bigger as you make a window bigger, so they’re easy to read on a TV.", writing.own, false, [[false, "Automatic"], [true, "My own size"]], (to) => change({ writing: { ...writing, own: to } }), { also: "writing text bigger zoom tv" }),
                writing.own
                  ? slide("How big", "100% is the usual size. It changes when you let go. To zoom one window, hold Ctrl and turn the mouse wheel.", writing.size, SIZES.least, SIZES.most, WRITING.size, (size) => change({ writing: { ...writing, size } }))
                  : slide("How much they grow", "At 0% they stay the usual size. At 100% they grow as much as the window does. It changes when you let go.", writing.grow, 0, 1, WRITING.grow, (grow) => change({ writing: { ...writing, grow } })),
              ],
            },
            {
              name: "What’s showing",
              rows: [fold("left", "Library", "Your lists, down the left."), fold("right", "Queue", "The songs coming up, down the right.")],
              note: "Whole layouts are in the Menu at the top.",
            },
            { name: "Windows of their own", rows: [own("windowPlaces", { also: "position screen monitor" }), own("mainPlace", { also: "position screen monitor size" }), own("comesBack", { also: "queue equaliser dock" }), own("shareScreens", { also: "monitors layout" })] },
            { name: "Movement", rows: [own("smooth", { also: "animation" }), own("frames", { also: "fps frame rate slow" }), own("slimDecks", { also: "fold waves" })] },
          ],
        },
        {
          name: "Mouse and messages",
          groups: [
            { name: "Knobs and sliders", rows: [own("knobDrag", { also: "circular" }), own("knobTravel", { also: "sensitivity" }), own("wheelTurns", { also: "scroll" }), own("wheelSize", { also: "scroll sensitivity" }), own("doubleBack", { also: "reset" }), own("shiftPace", { also: "fine" }), own("ctrlPace", { also: "fine" })] },
            { name: "Names of buttons", rows: [own("tips", { also: "tooltips hover" }), own("tipWait", { also: "tooltips delay" }), own("tipKeys", { also: "tooltips keyboard" })] },
            { name: "Messages", rows: [own("noteStays", { also: "notifications" }), own("askRemove", { also: "delete confirm" })] },
          ],
        },
        {
          name: "Song list",
          groups: [
            {
              name: "Columns",
              rows: [own("colArtist"), own("colStatus"), own("colBpm", { also: "tempo" }), own("colKey", { also: "harmonic" }), own("colLength", { also: "time" }), own("colAdded"), own("colType", { also: "format" }), own("colFolder", { also: "path" })],
              note: "Click a column’s name above the songs to sort by it.",
            },
            { name: "Rows", rows: [own("rowHeight", { also: "size compact" }), own("stripes", { also: "zebra" }), own("markPlayed"), own("hideMissing"), own("listBpm", { also: "decimal places tempo" }), own("keysAs", { also: "harmonic camelot" })] },
            { name: "Using it", rows: [own("doubleSong"), own("enterSong"), own("searchIn", { also: "find" }), own("searchClears", { also: "find" })] },
          ],
        },
        {
          name: "Adding songs",
          groups: [
            {
              name: "From folders",
              rows: [
                pick("Leave out short files", "When you add a folder, files this short stay out, such as samples. Your files aren’t touched, and one you add by itself is always kept.", view.shortest ?? SHORTEST, SHORTEST, SHORTESTS, (shortest) => change({ shortest }), { also: "length folder seconds" }),
                own("deep", { also: "subfolders" }),
                own("findNew", { also: "watch scan" }),
              ],
            },
            {
              name: "Names and copies",
              rows: [
                own("namesFrom", { also: "tags id3 title artist" }),
                press("Songs you have more than once", "Takes out the extra ones, all in one go. Your files stay where they are.", "Remove…", does.copies, { also: "duplicates copies twice" }),
              ],
            },
          ],
        },
        {
          name: "Sound",
          groups: [
            { name: "Speakers", rows: [playsOn, own("mono"), own("linger", { also: "sleep release" })] },
            { name: "Volume", rows: [own("loudest", { also: "limit maximum" }), own("opensVolume", { also: "startup" })] },
          ],
        },
        {
          name: "Other apps",
          groups: [
            {
              name: "Sound from other apps",
              rows: [
                flip("Play other apps through the Groovebox", "Your browser, TV and films get the equaliser and volume here. Nothing else needs installing.", now.cable.on, false, does.cable, { also: "cable browser tv films" }),
                ...(now.cable.on ? now.cable.apps.map((app) => flip(app.name, !app.on ? "Plays as usual." : app.trouble || (app.playing ? "Playing through the Groovebox." : "Ready."), app.on, app.on, (on) => does.app(app.id, on), { also: "other apps" })) : []),
                own("cableOpens", { also: "startup cable" }),
                own("meter", { also: "level" }),
              ],
              ...(now.cable.on && {
                note: `${now.cable.apps.length ? "" : "Play something in another app, and it’ll show here. "}The sound comes out a moment later than usual. If lips look out of step, or a game feels slow, switch that app off here. Each app’s own volume goes back to how it was when you turn this off or close the Groovebox.`,
              }),
            },
            { name: "Sound from Windows", rows: [own("quietFor", { also: "capture spotify" })] },
            { name: "Online", rows: [own("sitesIn", { also: "spotify youtube web" }), own("staySigned", { also: "cookies log in password" })] },
          ],
        },
        {
          name: "Files",
          groups: [
            {
              name: "Your folders",
              rows: [
                press("My Samples", "Everything you’ve grabbed or recorded.", "Open…", () => does.folder("samples"), { also: "folder where" }),
                press("My Grooves", "What you’ve made in the studio.", "Open…", () => does.folder("grooves"), { also: "folder where" }),
                press("My Visuals", "The ones you’ve added or made.", "Open…", () => does.folder("visuals"), { also: "folder where milkdrop" }),
                press("My Themes", "The ones you’ve saved.", "Open…", () => does.folder("themes"), { also: "folder where" }),
                press("My Racks", "The ones you’ve saved in the studio.", "Open…", () => does.folder("racks"), { also: "folder where plugins effects" }),
              ],
              note: "Copy these five somewhere safe, and you’ve kept everything you’ve made.",
            },
            {
              name: "All of your options",
              rows: [
                press("Save them to a file", "Every option, your keys, layouts, sites and theme. Keep it safe, or take it to another PC.", "Save…", does.saveOptions, { also: "backup export settings" }),
                press("Open them from a file", "They take the place of the ones you have now.", "Open…", does.openOptions, { also: "restore import settings" }),
                press("Put every option back", "In every tab, to how it all started. Your theme and anything you’ve saved are kept.", "Put back…", does.allBack, { also: "reset defaults factory", danger: true }),
              ],
            },
          ],
        },
        {
          name: "Shortcuts",
          groups: [
            {
              name: "Your set of keys",
              rows: [
                pick("Start from", `The keys you know from another program. Yours stay on top.${keys.set === "groovebox" ? "" : ` It isn’t made by or connected with the people who make ${set.name}.`}`, keys.set, "groovebox", SETS.map((s) => [s.id, s.name] as const), (to) => change({ keys: { ...keys, set: to, music: undefined } }), { also: "bitwig ableton reaper cubase keyboard shortcuts" }),
                press("My keys", "Any sets that you’ve saved.", "Choose…", does.myKeys, { also: "keyboard shortcuts saved" }),
                press("Save as my own", "Keeps the set you started from and all of your changes.", "Save…", does.saveKeys, { also: "keyboard shortcuts", ...(mine && { off: mine }) }),
                press("Put all the keys back", `Just as ${set.name} has them. Any sets you’ve saved are kept.`, "Put back…", does.putKeysBack, { also: "keyboard shortcuts reset", ...(mine && { off: mine }) }),
                pick("Ctrl and the wheel zooms", "The music means a waveform or the studio’s tracks, when the mouse is over one. The window is made bigger anywhere else.", zoomsMusic(keys), zoomsMusic({ ...keys, music: undefined }), [[false, "The window"], [true, "The music"]], (music) => change({ keys: { ...keys, music } }), { also: "mouse" }),
              ],
              note: "Esc, Tab and Enter always do the same thing, so you can always get back. 1 to 8 play the sampler’s pads. The other tabs have their own shortcuts.",
            },
            { name: "Everywhere", rows: inGroup(["all"]).filter((a) => a.id !== "bands" && !mixing.includes(a.id)).map((a) => key(a.id)) },
          ],
        },
      ],
    },
    {
      name: "DJ",
      sections: [
        {
          name: "What plays next",
          groups: [
            {
              name: "In Auto mix",
              rows: [
                mixFlip("shuffle", "Shuffle", "Favours songs close in tempo."),
                mixFlip("matchKeys", "Matching keys", `Shuffle picks songs whose notes go well together.${switches.matchKeys && progress.keys < progress.total ? ` Keys found in ${progress.keys} of ${songs(progress.total)}.` : ""}`, !shuffle && "Turn on Shuffle to use this."),
                mixFlip("noReplay", "Don’t replay played songs", "Until everything has played."),
                mixFlip("repeat", "Repeat", "Starts again once everything has played."),
                pick("When the queue runs out", "Songs in the queue always play first. Carry on means from the list you’re playing.", after, "same", afters, setAfter, { also: "auto mix automix" }),
              ],
            },
          ],
        },
        {
          name: "How songs mix",
          groups: [
            {
              name: "The mix",
              rows: [
                pick("Mix style", { auto: "The beats are lined up where they can be, and songs that are too far apart echo out.", plain: "One fades into the other. Nothing changes speed, and there are no effects.", backToBack: "One song ends and the next one starts, with no overlap." }[style], style, "auto", [["auto", "Automatic"], ["plain", "Plain fade"], ["backToBack", "Back to back"]], (to) => mix({ style: to }), { also: "auto mix automix" }),
                mixPick("bars", "Length of beat matched mixes", "Automatic is 4 bars, or less if there isn’t room. A bar is 4 beats in most songs.", [...AUTO, [1, "1 bar"], [2, "2 bars"], [4, "4 bars"], [8, "8 bars"]], notMatching),
                mixPick("fade", "Length of plain fades", style === "auto" ? "For songs with no beat to match." : "How long one song takes to fade into the next.", [...AUTO, [1, "1 second"], [2, "2 seconds"], [4, "4 seconds"], [8, "8 seconds"], [12, "12 seconds"]], backToBack),
                mixFlip("partVoices", "No clashing singers", "Moves a mix so two people aren’t singing at once, where it can. It listens to each song just before it’s mixed.", backToBack),
              ],
            },
            {
              name: "Speed",
              rows: [
                mixPick("maxChange", "Speed change limit", "The most a song is sped up or slowed down to match. Bigger gaps echo out.", [2, 4, 6, 8, 10, 12, 16].map((n) => [n, `${n}%`] as const), notMatching),
                mixPick("glide", "Back to normal speed", "How soon a song goes back to its own speed after a mix.", [[1, "In 4 beats"], [4, "In 16 beats"], [8, "In 32 beats"], [16, "In 64 beats"]], notMatching),
              ],
            },
            {
              name: "Each song",
              rows: [
                mixFlip("level", "Match loudness", "Quiet songs are turned up and loud ones down. A change starts with the next song."),
                pick("Song ends", switches.whole ? "Quiet bits at the start and end are played too." : "Silence at the start and end is skipped.", switches.whole, false, [[false, "Skip silence"], [true, "Play it all"]], (whole) => mix({ whole }), { also: "auto mix automix" }),
                mixPick("longest", "Most time for each song", "It mixes into the next one after this long.", [[0, "No limit"], [60, "1 minute"], [90, "1½ minutes"], [120, "2 minutes"], [180, "3 minutes"]]),
                { kind: "says", name: "Your own mix points", hint: "Right-click the small wave on a deck to mark where that song comes in or goes out. It’s remembered for every mix.", text: now.marked ? songs(now.marked) : "None yet" },
              ],
            },
          ],
        },
        {
          name: "Decks",
          groups: [
            { name: "Playing", rows: [own("loadOver"), own("playLoaded"), own("cueAt"), own("atEnd"), own("wholeGoes")] },
            { name: "Cue and play buttons", rows: [own("cueHolds"), own("brake", { also: "vinyl turntable pause" })] },
            { name: "Time and names", rows: [own("timeShown", { also: "clock remaining elapsed" }), own("tenths"), own("warn"), own("artist")] },
          ],
        },
        {
          name: "BPMs",
          groups: [
            { name: "Finding them", rows: [flip("Find BPMs by itself", "Checks every song you add, which can take a while. When this is off, songs are done as you play them, or when you press BPM above the songs.", !progress.paused, false, (on) => does.pauseBeats(!on), { also: "tempo beats analyse" })] },
            { name: "On the decks", rows: [own("bpmTo", { also: "decimal places" })] },
          ],
        },
        {
          name: "Tempo and sync",
          groups: [
            { name: "Tempo slider", rows: [own("range", { also: "pitch" }), own("upIs", { also: "pitch" }), own("wheelStep"), own("catchZero"), own("freshSpeed")] },
            { name: "Sync", rows: [own("syncTo"), own("syncBars", settings.syncTo === "tempo" ? { off: "Sync is only matching the tempo." } : undefined), own("syncHalf")] },
            { name: "Key lock and nudge", rows: [own("lockOpens", { also: "pitch notes" }), own("nudgeBy", { also: "pitch bend" })] },
          ],
        },
        {
          name: "Hot cues and loops",
          groups: [
            { name: "Hot cues", rows: [own("hotCount"), own("hotStopped"), own("hotSnap"), own("hotClear"), own("hotAsk"), own("hotColours")] },
            { name: "Loops", rows: [own("loopSize"), own("loopSnap"), own("endsSnap"), own("loopLeast"), own("loopMost")] },
          ],
        },
        {
          name: "Mixer",
          groups: [
            { name: "High, Mid and Low knobs", rows: [own("low", { also: "eq bass crossover" }), own("high", { also: "eq treble crossover" }), own("boost", { also: "eq" }), own("cuts", { also: "eq kill" }), own("freshKnobs")] },
            { name: "Sliders", rows: [own("curve", { also: "cross fader" }), own("crossFlip", { also: "hamster reverse" }), own("crossOn"), own("faders", { also: "faders curve" })] },
            { name: "Meters", rows: [own("meters", { also: "loudness level" }), own("holdPeaks", { also: "peak" }), own("falls")] },
          ],
        },
        {
          name: "Equaliser",
          groups: [
            {
              name: "Bands",
              rows: [
                pick("Bands in use", "Five beside your songs, or eighteen for finer changes.", now.many, false, [[false, "5"], [true, "18"]], does.many, { also: "eq bass treble" }),
                pick("Neighbours move too", "How many sliders come along with the one you drag.", view.reach ?? "near", "near", [["one", "Just that one"], ["near", "The nearest few"], ["wide", "A wide curve"]], (reach) => change({ reach }), { also: "eq bands" }),
              ],
              note: "The equaliser is only for the music. The sampler, the studio and what you grab go without it.",
            },
          ],
        },
        {
          name: "Effects",
          groups: [
            { name: "Effects window", rows: [own("fxFront", { also: "plugins vst clap on top" })] },
            {
              name: "List of effects",
              rows: [
                pick("In order of", "How your plugins are listed.", order.by, "type", [["type", "Type"], ["maker", "Maker"], ["newest", "Date added"]], (by) => change({ plugins: { ...order, by } }), { also: "plugins vst clap sort" }),
                flip("Upside down", "Goes from the bottom to the top.", order.flipped, false, (flipped) => change({ plugins: { ...order, flipped } }), { also: "plugins vst clap sort" }),
              ],
            },
          ],
        },
        {
          name: "Waves",
          groups: [
            { name: "Close-up waves", rows: [own("zoom"), own("wheelZooms"), own("waveColours"), own("beatLines", { also: "grid" }), own("heardAt", { also: "playhead line" }), own("dragWaves")] },
            { name: "Small waves", rows: [own("marksShown"), own("pointsShown")] },
          ],
        },
        {
          name: "Turntables",
          groups: [
            {
              name: "Records",
              rows: [
                flip("Show the turntables", "Two big records in Auto mix. It’s in the Menu at the top too.", !!view.turntables, false, (turntables) => change({ turntables })),
                flip("Moving arm", "It works its way in from the outside edge as a song plays.", view.arm ?? true, true, (arm) => change({ arm }), { also: "needle" }),
                own("turns", { also: "rpm speed 33 45" }),
                own("handTurns", { also: "platter scratch jog" }),
              ],
            },
          ],
        },
        {
          name: "Shortcuts",
          groups: [
            { name: "Auto mix", rows: keysIn(...mixing) },
            { name: "Equaliser", rows: keysIn("bands") },
            { name: "Deck 1", rows: forDeck("1") },
            { name: "Deck 2", rows: forDeck("2") },
          ],
        },
      ],
    },
    {
      name: "Sampler",
      sections: [
        {
          name: "Grabbing",
          groups: [
            {
              name: "Grab",
              rows: [
                pick("How much a grab takes", "The last 2 minutes are always kept in memory, and go when you close the Groovebox.", view.grab ?? 60, 60, LENGTHS, (grab) => change({ grab }), { also: "record" }),
                own("partBars", { also: "beats mark" }),
                own("partSnap", { also: "beats" }),
              ],
            },
            { name: "Once it’s grabbed", rows: [own("grabPlays", { also: "hear listen" }), own("grabGoes", { also: "open switch" }), own("grabPauses", { also: "stop" })] },
          ],
        },
        {
          name: "The wave",
          groups: [
            {
              name: "Lines and snapping",
              rows: [
                pick("Grid on samples", "The upright lines over a sample. The ends can snap to them.", view.grid ?? "beats", "beats", GRIDS, (grid) => change({ grid }), { also: "lines snap" }),
                own("waveSnap", { also: "grid" }),
                own("waveCatch", { also: "snap pixels" }),
                own("cutLead", { also: "snap grid early" }),
              ],
            },
            { name: "Clicking and looping", rows: [own("clickPlays", { also: "mouse" }), own("openLoops", { also: "repeat round" })] },
            {
              name: "Look",
              rows: [
                pick("Layout", "Where the wave, the pads and your samples go.", look.plan, LOOK.plan, PLANS.map((p) => [p.plan, p.name] as const), (plan) => change({ sampler: { ...look, plan } }), { also: "panels top" }),
                pick("Colours", "For the pieces of a sample, and the pads they’re on.", look.colours, LOOK.colours, COLOURS, (colours) => change({ sampler: { ...look, colours } })),
                pick("Knobs or sliders", "For the sampler’s settings. Each of its layouts remembers its own.", controlsOf(look), look.plan === "hardware" ? "knobs" : "sliders", [["knobs", "Knobs"], ["sliders", "Sliders"]], (to) => change({ sampler: withControls(look, to) }), { also: "dials" }),
              ],
            },
          ],
        },
        {
          name: "Chopping",
          groups: [
            { name: "Cutting up", rows: [own("cutWay", { also: "slice even parts" }), own("hitLeast", { also: "slice sensitivity quiet transient" }), own("hitApart", { also: "slice gap" }), own("hitLead", { also: "slice early" }), own("hitMost", { also: "slices" })] },
            { name: "Filling pads", rows: [own("fillOn", { also: "keep bank empty" }), own("fillAsk", { also: "warn overwrite full" })] },
          ],
        },
        {
          name: "Pads",
          groups: [
            {
              name: "Playing",
              rows: [
                flip("Letters play the pads", "Q to I, and A to K. Hold Shift with a letter for its shortcut while this is on.", !!view.padKeys, false, (padKeys) => change({ padKeys }), { also: "keyboard" }),
                ...(now.pads ? [
                  flip("On the beat", "Pads wait for the next beat of the music.", now.pads.onBeat, true, (onBeat) => does.pads({ onBeat }), { also: "quantise quantize sync" }),
                  flip("One at a time", "Each pad cuts off the one before, as chopped drums need.", now.pads.alone, false, (alone) => does.pads({ alone }), { also: "choke mono" }),
                  flip("Match tempo", "Fits each sample to the speed of the song that’s playing, and leaves its notes alone.", now.pads.matchTempo, false, (matchTempo) => does.pads({ matchTempo }), { also: "bpm stretch sync" }),
                  { kind: "slide", name: "Pads volume", hint: "All of them together.", also: "loudness", value: now.pads.volume, min: 0, max: 1.5, step: 0.05, plain: 1, set: (volume: number) => does.pads({ volume }), ...(now.pads.volume !== 1 && { back: () => does.pads({ volume: 1 }) }) } satisfies Row,
                ] : []),
                own("padBank", { also: "keys 1 to 8" }),
              ],
            },
            {
              name: "New pads start with",
              rows: [own("padHold", { also: "gate" }), own("padRepeat", { also: "loop" }), own("padFadeIn", { also: "attack" }), own("padFadeOut", { also: "release" }), own("padVolume", { also: "loudness" })],
              note: "The pads you have already stay as they are. Each pad’s own settings are under the pads.",
            },
            { name: "Look", rows: [own("padWaves", { also: "picture" }), own("padNames", { also: "text" }), own("padLights", { also: "flash" })] },
          ],
        },
        {
          name: "Saving samples",
          groups: [
            { name: "Name and place", rows: [own("saveName", { also: "title" }), own("saveBpm", { also: "tempo" }), own("saveShelf", { also: "folder drums loops voices" })] },
            { name: "Sound", rows: [own("saveEase", { also: "click" })] },
          ],
        },
        { name: "Shortcuts", groups: [{ name: "Only in the sampler", rows: inGroup(["sampler"]).map((a) => key(a.id)) }, shared("studio")] },
      ],
    },
    {
      name: "Studio",
      sections: [
        {
          name: "Grid and snapping",
          groups: [
            {
              name: "Grid",
              rows: [
                pick("Snap to", "Where samples land on the tracks. Hold Shift to put one anywhere.", view.snap ?? "beats", "beats", STEPS.map(([step, , name]) => [step, name] as const), (snap) => change({ snap }), { also: "lines beats bars" }),
                flip("Sample edges too", "Samples also catch on each other’s ends.", view.edges ?? true, true, (edges) => change({ edges }), { also: "snap" }),
                own("stNear", { also: "snap pixels distance magnet" }),
                own("stFiner", { also: "zoom" }),
                own("stShift", { also: "snap slow ctrl" }),
              ],
            },
            { name: "Beats", rows: [own("stBar", { also: "time signature 3/4 4/4" }), own("stRuler", { also: "ruler clock" })] },
          ],
        },
        {
          name: "Editing",
          groups: [
            {
              name: "Samples on tracks",
              rows: [own("stFit", { also: "bpm stretch" }), own("stLeads", { also: "bpm" }), own("stOver", { also: "layer hide" }), own("stPast", { also: "trim loop" }), own("stEase", { also: "click crossfade" }), own("stPaste", { also: "copy" })],
            },
            { name: "Undo", rows: [own("stUndos", { also: "history redo" }), own("stUndoLevels", { also: "mute volume solo pan" })] },
            { name: "Clicking", rows: [own("stEmpty", { also: "cursor" }), own("stDouble"), own("stWheel", { also: "scroll zoom" })] },
          ],
        },
        {
          name: "Playing",
          groups: [
            { name: "Play and loop", rows: [own("stLoop", { also: "repeat" }), own("stFrom", { also: "cursor start" }), own("stSpace", { also: "pause key" }), own("stStop", { also: "rewind" }), own("stFollow", { also: "scroll playhead" })] },
            { name: "Metronome", rows: [own("stClick", { also: "click beat" }), own("stClickLevel", { also: "metronome volume" }), own("stCount", { also: "metronome bars" })] },
            { name: "Playing a synth with the computer’s keys", rows: [own("stKeyOctave", { also: "keyboard notes pitch piano midi" }), own("stKeyLoud", { also: "keyboard notes velocity piano midi" })] },
          ],
        },
        {
          name: "Tracks",
          groups: [
            { name: "New grooves", rows: [own("stBpm", { also: "bpm speed" }), own("stTracks"), startsFrom] },
            { name: "Groups", rows: [own("stFolder", { also: "nest bus" }), own("stNew", { also: "add" }), own("stApart", { also: "ungroup volume" }), own("stAskGroup", { also: "delete warn" }), own("stTogether", { also: "color" }), own("stInside", { also: "fold overview" }), own("stIndent", { also: "nest" })] },
            { name: "Look", rows: [own("stHeight", { also: "size taller" }), own("stEdge", { also: "height size" }), own("stEdgeIn", { also: "height size" }), own("stColour", { also: "color" }), own("stNames", { also: "text" }), own("stWaves", { also: "picture" }), own("stHeadMeters", { also: "vu level" }), own("stHeadPan", { also: "balance left right knob" }), own("stHeadFx", { also: "plugins vst names insert" }), own("stMost", { also: "loudness slider" })] },
          ],
        },
        {
          name: "Mixer",
          groups: [
            {
              name: "Panels",
              rows: [
                own("stMixer", { also: "panel hide dock" }), own("stMixerAt", { also: "dock side bottom" }),
                own("stTransport", { also: "panel hide dock play" }), own("stTransportAt", { also: "dock side top" }),
                own("stMaster", { also: "panel hide dock" }), own("stMasterAt", { also: "dock side" }),
                own("stInserts", { also: "panel hide dock plugins vst insert" }), own("stInsertsAt", { also: "dock side plugins vst insert" }),
              ],
            },
            { name: "Racks on tracks", rows: [own("stFxOpen", { also: "plugins vst insert window" }), own("stRackFold", { also: "plugins vst insert collapse small" }), own("stRackKnobs", { also: "plugins vst parameters macro device" }), own("stRackPage", { also: "plugins vst parameters macro device", ...(!settings.stRackKnobs && { off: "Knobs in the rack are off." }) }), own("stMoveBy", { also: "modulation modulator lfo macro map amount" }), own("stWaveEvery", { also: "modulation modulator lfo speed rate" }), own("stMoveShow", { also: "modulation modulator lfo macro animation" }), own("stChainLevel", { also: "parallel side by side volume rack" }), own("stRackMeter", { also: "vu level" })] },
            { name: "What’s in it", rows: [own("stStrip", { also: "channel size" }), own("stSends", { also: "aux bus reverb delay" }), own("stFolds", { also: "nest hide" }), own("stMasterIn", { also: "hide" }), own("stMeters", { also: "vu level" }), own("stPeaks", { also: "vu hold meter", ...(!settings.stMeters && !settings.stHeadMeters && { off: "Meters are off." }) })] },
            { name: "How it works", rows: [own("stPan", { also: "law balance left right" }), own("stSendsAt", { also: "pre post aux bus" }), own("stSolo", { also: "exclusive" }), own("stDim", { also: "listen quiet monitor" })] },
            { name: "A and B", rows: [own("stA", { also: "bus reverb delay effect" }), own("stB", { also: "bus reverb delay effect" })] },
          ],
        },
        {
          name: "Saving and finishing",
          groups: [
            { name: "Grooves", rows: [own("stSafe", { also: "autosave backup" }), own("stSafeMost", { also: "autosave backup" }), own("stLast", { also: "startup" })] },
            { name: "Finished songs", rows: [own("stBits", { also: "export render format quality" }), own("stLevel", { also: "normalise normalize loudness" }), own("stRing", { also: "tail reverb delay end" }), addTo] },
          ],
        },
        { name: "Shortcuts", groups: [{ name: "Only in the studio", rows: inGroup(["studio"]).map((a) => key(a.id)) }, shared("sampler")] },
      ],
    },
    {
      name: "Visuals",
      sections: [
        {
          name: "What shows",
          groups: [
            {
              name: "Choosing",
              rows: [
                pick("Watch", "All of them, one kind, or your own.", now.watch, "all", now.watches.map((w) => [w.value, w.name] as const), (visuals) => change({ visuals }), { also: "category" }),
                own("viOrder", { also: "shuffle random" }),
                own("viLiked", { also: "favorites likes stars" }),
                press("Your own visuals", "Add files, take them away or make one, in the visuals’ own menu.", "Open…", does.visuals, { also: "milkdrop add" }),
              ],
            },
            {
              name: "Changing",
              rows: [
                pick("Change every", settings.viSong ? "A new song brings a new one too." : "However many songs go by.", view.stay ?? 30, 30, STAYS, (stay) => change({ stay })),
                own("viSong", { off: view.stay === 0 ? "Change every is on The whole song, so they do." : undefined }),
                own("viBeat", { also: "bar" }),
                own("viBlend", { also: "fade crossfade" }),
              ],
            },
          ],
        },
        {
          name: "Kinds",
          groups: [{ name: "Built-in kinds that come up", note: "This is for when you watch all visuals, or all the built-in ones.", rows: (["kindOriginals", "kindFractals", "kindClassics", "kindDancer", "kindDrawing", "kindFractal", "kindGeometric", "kindHypnotic", "kindParticles", "kindReaction", "kindSparkle", "kindSupernova", "kindWaveform"] as const).map((id) => own(id, { also: "category leave out hide" })) }],
        },
        {
          name: "Music",
          groups: [
            { name: "Moving with the music", rows: [own("viHit", { also: "beat strength react sensitivity" }), own("viBass", { also: "low" }), own("viTreble", { also: "high" })] },
            { name: "Timing", rows: [own("viLate", { also: "delay sync lag latency bluetooth" })] },
          ],
        },
        {
          name: "Picture",
          groups: [{ name: "Picture", rows: [own("viSharp", { also: "quality resolution blurry 4k" }), own("viFrames", { also: "fps frame rate smooth" }), own("viBright", { also: "dim dark" }), own("viCalm", { also: "strobe flashing epilepsy" })] }],
        },
        {
          name: "Names",
          groups: [{ name: "Names", rows: [flip("Show visuals’ names", "The name of each visual and who made it, as it comes on.", view.names ?? true, true, (names) => change({ names })), own("viNameStays", view.names === false ? { off: "Their names are off." } : {}), own("viSongName", { also: "title artist" })] }],
        },
        {
          name: "Window",
          groups: [{ name: "The visuals’ window", rows: [own("viFull", { also: "fullscreen" }), own("viRest", { also: "hide controls mouse" }), own("viDouble", { also: "mouse" }), own("viAwake", { also: "sleep screensaver" })] }],
        },
        { name: "Shortcuts", groups: [{ name: "In the visuals’ window", rows: inGroup(["visuals"]).map((a) => key(a.id)) }] },
      ],
    },
  ];
}

const slide = (name: string, hint: string, value: number, min: number, max: number, plain: number, set: (value: number) => void): Row => ({ kind: "slide", name, hint, value, min, max, step: 0.05, plain, set, also: "writing buttons bigger zoom tv", ...(value !== plain && { back: () => set(plain) }) });

/** What there is to change to put every option back to how it starts. */
export type Back = { view: Partial<View>; switches?: Switches; pads?: Partial<Pads>; many?: boolean; cable?: boolean; paused?: boolean };
export function everythingBack(now: Omit<Now, "does" | "change" | "onSwitches">): Back {
  const back: Back = { view: {} };
  const nothing = () => {};
  // Several of them share one thing that's kept, so each has to start from what the one before it left.
  for (let left = 1000; left > 0; left--) {
    const tabs = optionList({
      ...now,
      view: { ...now.view, ...back.view },
      keys: back.view.keys ?? now.keys,
      watch: back.view.visuals ?? now.watch,
      switches: back.switches ?? now.switches,
      many: back.many ?? now.many,
      pads: now.pads && { ...now.pads, ...back.pads },
      cable: { ...now.cable, on: back.cable ?? now.cable.on },
      progress: { ...now.progress, paused: back.paused ?? now.progress.paused },
      change: (part) => Object.assign(back.view, part),
      onSwitches: (switches) => (back.switches = switches),
      does: {
        go: nothing, copies: nothing, app: nothing, myKeys: nothing, saveKeys: nothing, putKeysBack: nothing, visuals: nothing, folder: nothing, saveOptions: nothing, openOptions: nothing, allBack: nothing,
        pauseBeats: (paused) => (back.paused = paused),
        cable: (on) => (back.cable = on),
        many: (on) => (back.many = on),
        pads: (part) => (back.pads = { ...back.pads, ...part }),
      },
    });
    const next = tabs.flatMap((t) => t.sections.flatMap((s) => s.groups.flatMap((g) => g.rows))).find((row) => row.back);
    if (!next) break;
    next.back!();
  }
  return back;
}

/** Some of these: only what has been changed, or only what goes with a search, which can be some words or a key that was pressed. */
export function sieve(tabs: Tab[], wanted: { text?: string; key?: string; changed?: boolean }, keysOf: (id: ActionId) => string[] = () => []): Tab[] {
  const words = (wanted.text ?? "").toLowerCase().replaceAll("'", "’").split(/\s+/).filter(Boolean);
  const fits = (row: Row, where: string) => {
    if (wanted.changed && !row.back) return false;
    const has = row.kind === "key" ? keysOf(row.action) : [];
    if (wanted.key) return has.includes(wanted.key);
    const all = [where, row.name, row.hint, row.also ?? "", row.kind === "pick" ? row.all.join(" ") : "", ...has].join(" ").toLowerCase();
    return words.every((word) => all.includes(word));
  };
  return tabs.flatMap((tab) => {
    const sections = tab.sections.flatMap((section) => {
      const groups = section.groups.flatMap((group) => {
        const rows = group.rows.filter((row) => fits(row, `${tab.name} ${section.name} ${group.name}`));
        return rows.length ? [{ name: group.name, rows }] : [];
      });
      return groups.length ? [{ name: section.name, groups }] : [];
    });
    return sections.length ? [{ name: tab.name, sections }] : [];
  });
}

/** The settings that don't show anywhere, for a test. */
export const leftOut = (tabs: Tab[]) => {
  const shown = new Set(tabs.flatMap((t) => t.sections.flatMap((s) => s.groups.flatMap((g) => g.rows.map((r) => `${r.name}|${r.hint}`)))));
  return IDS.filter((id) => !shown.has(`${SETTINGS[id].name}|${SETTINGS[id].hint}`));
};
