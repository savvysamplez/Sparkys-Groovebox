// Checks music from outside the player. Run with: pnpm test

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Now } from "../src/engine.ts";
import { SITES, siteFrom, whatsOn } from "../src/sites.ts";

test("a site can be typed the way people write them", () => {
  assert.deepEqual(siteFrom(" www.example.com "), { name: "example.com", address: "https://www.example.com/" });
  assert.deepEqual(siteFrom("http://radio.example.com:8000/live"), { name: "radio.example.com", address: "http://radio.example.com:8000/live" });
  assert.equal(siteFrom("radio.example.com:8000")?.address, "https://radio.example.com:8000/");
});

test("other things aren't taken for a site", () => {
  for (const typed of ["", "hello", "two words.com", "javascript:alert(1)", "file:///C:/Windows", "C:\\Music", "localhost"]) assert.equal(siteFrom(typed), null, typed);
});

test("the built-in sites are all secure addresses", () => {
  for (const site of SITES) assert.equal(siteFrom(site.address)?.address, site.address);
  for (const site of SITES) assert.match(site.address, /^https:/);
});

test("the visuals see the outside song while listening, and the player's own otherwise", () => {
  const now = { number: 1, playing: false, current: null, next: null, mix: null, busy: false, queue: [], played: [] } as Now;
  const outside = { on: true, playing: true, title: "One", artist: "Someone", canToggle: true, canSkip: false };
  assert.equal(whatsOn(now, { ...outside, on: false }), now);
  const one = whatsOn(now, outside);
  assert.equal(one.playing, true);
  assert.equal(one.current?.title, "One");
  assert.ok(one.current!.id < 0, "it can't be mixed up with a song in the library");
  assert.equal(whatsOn(now, { ...outside, playing: false }).current?.id, one.current?.id, "pausing isn't a new song");
  assert.notEqual(whatsOn(now, { ...outside, title: "Two" }).current?.id, one.current?.id);
  assert.equal(whatsOn(now, { ...outside, title: "" }).current, null);
});
