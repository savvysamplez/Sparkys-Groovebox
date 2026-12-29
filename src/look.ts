// How the sampler looks: where its panels go, knobs or sliders, and the colours.

/** Where the panels go. */
export type Plan = "soundFirst" | "hardware" | "padsFirst" | "threeColumns";
export type Controls = "sliders" | "knobs";
export type Colours = "multi" | "blue" | "red" | "orange" | "green" | "purple";

export type Look = {
  plan: Plan;
  /** Each plan remembers which it was given. */
  controls?: Partial<Record<Plan, Controls>>;
  colours: Colours;
  /** The user made the sampler smaller, so it leaves room for the rest of the window. */
  small?: boolean;
  /** Whether these panels are open. If it isn't said, that depends on how much room there is. */
  shelf?: boolean;
  pad?: boolean;
};

export const LOOK: Look = { plan: "soundFirst", colours: "multi" };
export const PLANS: { plan: Plan; name: string }[] = [
  { plan: "soundFirst", name: "Sound first" },
  { plan: "hardware", name: "Hardware" },
  { plan: "padsFirst", name: "Pads first" },
  { plan: "threeColumns", name: "Three columns" },
];

export const controlsOf = (look: Look): Controls => look.controls?.[look.plan] ?? (look.plan === "hardware" ? "knobs" : "sliders");
export const withControls = (look: Look, to: Controls): Look => ({ ...look, controls: { ...look.controls, [look.plan]: to } });

/** One for each pad. Black writing can be read on all of them. */
export const SIXTEEN = [
  "#5cb8ff", "#3fc49a", "#c98bff", "#ff7b7b", "#a8e66f", "#ffd45e", "#8c9dff", "#2fe3ea",
  "#ff7ac2", "#d9f23c", "#a7b6cb", "#ff9a3d", "#f8c4ee", "#c79f63", "#5fd455", "#f5ecd8",
];
const ONE: Record<Exclude<Colours, "multi">, string> = { blue: "#5cb8ff", red: "#ff7b7b", orange: "#ff9a3d", green: "#6bd968", purple: "#c98bff" };
export const COLOURS: [Colours, string][] = [["multi", "Multi"], ["blue", "Blue"], ["red", "Red"], ["orange", "Orange"], ["green", "Green"], ["purple", "Purple"]];

/** The colour of a pad, counting from 0, and of the piece of sound that's on it. */
export const colourOf = (colours: Colours, pad: number, sixteen = SIXTEEN) => (colours === "multi" ? sixteen[pad % sixteen.length] : ONE[colours]);
