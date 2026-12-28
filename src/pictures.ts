// The user's own pictures, for the visuals they make. Milkdrop can't use SVG files, so every
// picture is turned into a PNG, and kept as `My Visuals\Pictures\<name>.png`.

import { PICTURE } from "./create";
import { engine } from "./engine";

export const isPicture = (path: string) => /\.(png|jpe?g|svg|webp|gif|bmp)$/i.test(path);

/** The longest side of a picture, once it's in. */
const LONGEST = 1024;

/** Ones that have been chosen, but not saved with a visual yet. */
const fresh = new Map<string, Blob>();

/** The window may only show pictures that are written out as text. */
const asText = (blob: Blob) =>
  new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(blob);
  });

const TYPES: Record<string, string> = { jpg: "image/jpeg", svg: "image/svg+xml" };

/** Gets a picture ready, and gives back its name. */
export async function choosePicture(path: string): Promise<string> {
  const ending = path.replace(/^.*\./, "").toLowerCase();
  const file = await engine.openPicture(path);
  const image = new Image();
  // An SVG opened like this can't run anything or fetch anything.
  image.src = await asText(new Blob([file], { type: TYPES[ending] ?? `image/${ending}` }));
  await image.decode().catch(() => Promise.reject("That picture couldn’t be read"));
  const { naturalWidth: width, naturalHeight: height } = image;
  if (!width || !height) throw "That picture doesn’t say how big it is";
  // An SVG is sharp at any size, so it's drawn big. The others are never made bigger.
  const scale = ending === "svg" ? LONGEST / Math.max(width, height) : Math.min(1, LONGEST / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!png) throw "That picture couldn’t be read";
  // The same picture always gets the same name, so it's only kept once.
  const print = new Uint8Array(await crypto.subtle.digest("SHA-256", await png.arrayBuffer()));
  const mark = Array.from(print.subarray(0, 4), (n) => n.toString(16).padStart(2, "0")).join("");
  const words = path.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const called = words.join("_").slice(0, 24).replace(/_$/, "").split("_").slice(0, 6);
  const name = ["pic", ...called.filter(Boolean), `${canvas.width}x${canvas.height}`, mark].join("_");
  if (!PICTURE.test(name)) throw "That picture couldn’t be read";
  fresh.set(name, png);
  return name;
}

/** The picture itself, or nothing if it's gone. */
export async function pictureText(name: string): Promise<string | null> {
  const png = fresh.get(name) ?? (await engine.picture(name).then((bytes) => new Blob([bytes], { type: "image/png" }), () => null));
  return png && asText(png);
}

/** Keeps a picture for good, if it's a new one. */
export async function keepPicture(name: string) {
  const png = fresh.get(name);
  if (!png) return;
  await engine.savePicture(name, new Uint8Array(await png.arrayBuffer()));
  fresh.delete(name);
}

/** What to call it on the screen. */
export const pictureTitle = (name: string) => name.replace(/^pic_/, "").replace(/_?\d+x\d+_[0-9a-f]{8}$/, "").replaceAll("_", " ") || "Picture";
