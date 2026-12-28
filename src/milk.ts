// Turns Milkdrop's own .milk files into presets that Butterchurn can draw.

import type { Preset } from "butterchurn";
import hlsl from "hlslparser-js";
import milkdrop from "milkdrop-preset-utils";

const PRIORITY: Record<string, number> = {
  "||": 1, "&&": 2, "|": 3, "^": 4, "&": 5, "==": 6, "!=": 6, "<": 7, ">": 7, "<=": 7, ">=": 7,
  "<<": 8, ">>": 8, "+": 9, "-": 9, "*": 10, "/": 10, "%": 10,
};
const TOKEN =
  /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[a-zA-Z]?|\w+|\+\+|--|<<=|>>=|<<|>>|&&|\|\||[-+*/%<>=!&|^]=|[^]/g;
const CLOSES: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/**
 * Puts brackets around every sum: `a*b + c` becomes `((a*b)+c)`. The shader converter gets
 * the second sign wrong when a sum of three or more parts has none.
 */
export function addBrackets(code: string): string {
  const tokens = code.match(TOKEN) ?? [];
  let at = 0;

  /** Reads up to the bracket that closes this part. */
  const part = (close?: string): string => {
    let done = "";
    let values = [""];
    let signs: string[] = [];
    const join = () => {
      const sign = signs.pop()!;
      const right = values.pop()!;
      values.push(`(${values.pop()!.trim()} ${sign} ${right.trim()})`);
    };
    const finish = () => {
      while (signs.length > 0) join();
      done += values[0];
      values = [""];
    };
    for (; at < tokens.length && tokens[at] !== close; at++) {
      const token = tokens[at];
      const last = values.length - 1;
      if (/^\/[/*]/.test(token)) {
        values[last] += " ";
      } else if (token in CLOSES) {
        at++;
        values[last] += token + part(CLOSES[token]) + CLOSES[token];
        // A block ends without a semicolon, and what follows it isn't part of a sum.
        if (token === "{") finish();
      } else if (token in PRIORITY && values[last].trim() !== "") {
        while (signs.length > 0 && PRIORITY[signs[signs.length - 1]] >= PRIORITY[token]) join();
        signs.push(token);
        values.push("");
      } else if (/^([,;?:]|=|[-+*/%&|^]=|<<=|>>=|return)$/.test(token)) {
        finish();
        done += token;
      } else {
        values[last] += token; // names, numbers, spaces, and signs such as the minus in -1
      }
    }
    finish();
    return done;
  };

  let done = "";
  while (at < tokens.length) {
    done += part();
    if (at < tokens.length) done += tokens[at++];
  }
  return done;
}

/** Fits a converted shader into the one Butterchurn wraps around it. */
function fitShader(converted: string): string {
  const [head, rest] = converted.split(/^in vec2 frag_TEXCOORD0;$/m);
  const [names, body] = rest.split(/^vec2 uv_orig;$/m);
  const known = new Set(names.match(/\w+(?=;)/g));
  const own = body.split(/^void main\(\) \{$/m)[0].replace(/^(\w+) (\w+);$/gm, (line, type, name) => {
    if (known.has(name)) return ""; // declared again, which only Milkdrop allows
    if (type.startsWith("sampler")) return `uniform ${line}`;
    if (name.startsWith("texsize_")) return `vec4 ${name} = vec4(256.0, 256.0, 1.0 / 256.0, 1.0 / 256.0);`;
    return line;
  });
  // Butterchurn only gives these to its main part, so they're passed on to the rest.
  const passed = own.replace(/\b(rad|ang|uv_orig|hue_shader)\b/g, "milk_$1");
  const hue = /\bmilk_hue_shader\b/.test(passed) ? "milk_hue_shader = hue_shader;" : "";
  return `${head.replace(/^(#version|precision).*$/gm, "")}
float milk_rad; float milk_ang; vec2 milk_uv_orig; vec3 milk_hue_shader;
${passed}
shader_body {
  milk_rad = rad; milk_ang = ang; milk_uv_orig = uv_orig; ${hue}
  ret = main_shader(uv).rgb;
}`;
}

async function convertShader(shader: string): Promise<string> {
  if (!shader.trim()) return "";
  const code = milkdrop.prepareShader(shader).replace("float4 shader_body (", "float4 main_shader (");
  const lines = code.replace(/\\\r?\n/g, " ").split("\n");
  // Lines starting with # stand alone, so the code between them is done a piece at a time.
  const pieces: string[] = [];
  let piece: string[] = [];
  const flush = () => {
    // The names at the top have no sums in them, but they do have the brackets left open.
    pieces.push(addBrackets(piece.join("\n")));
    piece = [];
  };
  for (const line of lines) {
    const define = /^(\s*#\s*define\s+\w+(?:\([^)]*\))?)\s+(.*)$/.exec(line);
    if (define || /^\s*#/.test(line)) {
      flush();
      pieces.push(define ? `${define[1]} ${addBrackets(define[2])}` : line);
    } else {
      piece.push(line);
    }
  }
  flush();
  const converted = await hlsl.convertHLSLShader(pieces.join("\n"), "main_shader");
  if (!converted || converted.includes("parsing failed")) throw new Error("its shader couldn’t be read");
  return fitShader(converted);
}

export async function convertMilk(text: string): Promise<Preset> {
  if (!/^\s*\[preset00\]/im.test(text)) throw new Error("it isn’t a Milkdrop file");
  const milk = milkdrop.splitPreset(text);
  return {
    version: milk.presetVersion,
    baseVals: milk.baseVals,
    init_eqs_eel: milk.presetInit,
    frame_eqs_eel: milk.perFrame,
    pixel_eqs_eel: milk.perVertex,
    shapes: milk.shapes.map((s) => ({ baseVals: s.baseVals, init_eqs_eel: s.init_eqs_str, frame_eqs_eel: s.frame_eqs_str })),
    waves: milk.waves.map((w) => ({
      baseVals: w.baseVals,
      init_eqs_eel: w.init_eqs_str,
      frame_eqs_eel: w.frame_eqs_str,
      point_eqs_eel: w.point_eqs_str,
    })),
    warp: await convertShader(milk.warp),
    comp: await convertShader(milk.comp),
  };
}
