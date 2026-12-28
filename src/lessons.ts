// Short lessons in writing maths for visuals. Each step can be tried, and changed, as it's read.

import { STARTS, type Look } from "./create.ts";
import type { Box, Own } from "./maths.ts";

export type LessonStep = { text: string; own: Partial<Own>; /** The one to show and change. */ box: Box; look?: Partial<Look> };
export type Lesson = { title: string; steps: LessonStep[] };

/** A bare screen, so that the maths is all there is to see. */
const BARE: Look = {
  ...STARTS.Stars, stars: 0, zoom: 0, trails: 0.2, glow: 0.5, colours: ["#06101f", "#2fb4ff", "#fff2c2"], bass: "nothing", mids: "nothing", treble: "nothing",
};
export const lessonLook = (step: LessonStep): Look => ({ ...BARE, ...step.look, own: { ...BARE.own, ...step.own } });

const CIRCLE = "n = sample*2*pi\nx = 0.5 + 0.22*cos(n)\ny = 0.5 + 0.22*sin(n)";
const SPIN = "n = sample*2*pi\nr = 0.26*cos(3*n + time)\nx = 0.5 + r*cos(n)\ny = 0.5 + r*sin(n)";
const TRAILS: Partial<Look> = { trails: 0.85 };
const FRACTAL: Partial<Look> = { trails: 0.6, line: "circle", shape: "circle", shapeCount: 0.3, shapeSize: 0.3, shapeSpread: 0.5, fractal: 0.9, fractalKind: "own", relief: 0.5, bass: "shapes", colours: ["#04211a", "#d6a429", "#fff8e0"] };

export const LESSONS: Lesson[] = [
  {
    title: "Draw a line",
    steps: [
      { box: "curve", own: { curve: "x = sample\ny = 0.5" }, text: "Your curve is 512 dots joined up. The maths runs once for each dot, and “sample” says which dot it is: 0 is the first and 1 is the last. x is how far across the screen it goes, from 0 on the left to 1 on the right. y is how far up, with 0.5 in the middle.\n\nTry changing 0.5 to 0.6, then 0.4." },
      { box: "curve", own: { curve: "x = sample\ny = 0.5 + 0.12*sin(sample*20)" }, text: "“sin” swings smoothly between -1 and 1, so it makes waves. Here 0.12 is how tall they are, and 20 is how close together.\n\nTry 60 instead of 20." },
      { box: "curve", own: { curve: "x = sample\ny = 0.5 + 0.12*sin(sample*20 + time*2)" }, text: "“time” is how many seconds it’s been going. Adding it inside the brackets makes the waves roll along.\n\nTry time*8 to speed it up." },
      { box: "curve", own: { curve: "x = sample\ny = 0.5 + 0.12*sin(sample*20 + time*2) + 0.2*value1" }, text: "“value1” is the shape of the sound in the left speaker, and “value2” is the right. Play a song, and the music shakes the line.\n\nTry a bigger number than 0.2." },
    ],
  },
  {
    title: "Circles and flowers",
    steps: [
      { box: "curve", own: { curve: CIRCLE }, text: "“cos” and “sin” together go round in a circle. A full turn is 2*pi, so “n” goes round once. You can make up names like n yourself, just by giving them a value.\n\n0.22 is how big it is. Try 0.1." },
      { box: "curve", own: { curve: "n = sample*2*pi\nr = 0.26*cos(5*n)\nx = 0.5 + r*cos(n)\ny = 0.5 + r*sin(n)" }, text: "Now the distance from the middle, “r”, changes on the way round. That’s called a rose, and it’s been drawn by hand for 300 years.\n\nTry 3, 4 or 7 instead of 5. Odd numbers get that many petals, and even ones get twice as many." },
      { box: "curve", own: { curve: "n = sample*2*pi*7\nx = 0.5 + 0.16*cos(n) + 0.09*cos(n*17/7)\ny = 0.5 + 0.16*sin(n) - 0.09*sin(n*17/7)" }, text: "This is a small circle rolling round a big one, like the plastic wheels with holes for a pen.\n\nTry changing 17 to 11, 13 or 24." },
      { box: "curve", own: { curve: "n = sample*2*pi\nr = 0.26*cos(5*n + time) + 0.1*value1\nx = 0.5 + r*cos(n + time*0.3)\ny = 0.5 + r*sin(n + time*0.3)" }, look: { trails: 0.8, zoom: 0.4, mirror: 6 }, text: "Add time and the sound, then turn up Trails, Zoom and Mirror with the ordinary sliders. Your maths and the sliders all make one picture." },
    ],
  },
  {
    title: "Move the whole picture",
    steps: [
      { box: "place", own: { curve: SPIN, place: "zoom = 1.03" }, look: TRAILS, text: "Milkdrop draws each picture on top of the last one, after moving it a little. This maths says how it moves. “zoom” at 1 keeps still, and 1.03 makes it 3% bigger every time, so it rushes at you.\n\nTry 0.97." },
      { box: "place", own: { curve: SPIN, place: "zoom = 1.02\nrot = 0.03" }, look: TRAILS, text: "“rot” turns it. Small numbers go a long way, as it happens 60 times a second.\n\nTry -0.03 to go the other way." },
      { box: "place", own: { curve: SPIN, place: "zoom = 1.01\nrot = 0.04*sin(rad*12 - time)" }, look: TRAILS, text: "This runs for places all over the screen, so each can move its own way. “rad” is how far a place is from the middle. Here rings turn against each other.\n\nTry 30 instead of 12." },
      { box: "place", own: { curve: SPIN, place: "zoom = 1.01 + 0.03*sin(ang*6)" }, look: TRAILS, text: "“ang” is the direction from the middle. Now it grows in six directions and shrinks in between, which pulls everything into a star.\n\nTry ang*3, or ang*6 + time." },
    ],
  },
  {
    title: "Follow the music",
    steps: [
      { box: "frame", own: { curve: SPIN, frame: "zoom = 0.98 + 0.03*bass_att" }, look: TRAILS, text: "This maths runs once for every picture. “bass_att” is how loud the bass is: about 1 is usual for the song, and more is louder. Play a song and it pumps in and out.\n\nTry mid_att or treb_att." },
      { box: "frame", own: { curve: SPIN, frame: "beat = beat*0.9 + bass_att*0.1\nzoom = 0.98 + 0.03*beat" }, look: TRAILS, text: "That can look jumpy. Here “beat” keeps nine tenths of what it was and takes one tenth from the music, so it glides. It’s the most useful line in Milkdrop.\n\nTry 0.98 and 0.02, for a slow swell." },
      { box: "curve", own: { frame: "beat = beat*0.9 + bass_att*0.1", curve: "n = sample*2*pi\nr = 0.16*beat + 0.03*sin(n*8 + time)\nx = 0.5 + r*cos(n)\ny = 0.5 + r*sin(n)" }, look: { trails: 0.7, zoom: 0.4 }, text: "Any name you make up in Every frame can be used in the other places too. Here “beat” is the size of the circle." },
    ],
  },
  {
    title: "Your own fractal",
    steps: [
      { box: "formula", own: { formula: "z^2 + c" }, look: FRACTAL, text: "A fractal is a picture made of smaller copies of itself. Every place on the screen is a number, “z”. The formula says which other place to copy from, and it’s done over and over. This is the famous one, worked out by hand in 1918. “c” is a number that slowly wanders, so the shape keeps changing." },
      { box: "formula", own: { formula: "z^2 - 0.8 + 0.156i" }, look: FRACTAL, text: "Put your own number in for c, and it keeps still. These numbers have two parts: how far across, and how far up. The up part has an “i” after it.\n\nTry z^2 - 0.4 + 0.6i, or z^2 + 0.285 + 0.01i. Tiny changes make a whole new shape." },
      { box: "formula", own: { formula: "z^3 - 0.45i" }, look: FRACTAL, text: "The power is how many times it repeats on the way round. Three gives it three arms.\n\nTry z^4 or z^5, or change 0.45." },
      { box: "formula", own: { formula: "abs(z)^2 - 0.9 - 0.3i" }, look: FRACTAL, text: "“abs” folds the picture over like paper before it’s copied. This one is known as the Burning Ship." },
      { box: "formula", own: { formula: "z - (z^3 - 1)/(3*z^2)" }, look: { ...FRACTAL, shapeSize: 0.6, shapeSpread: 0.9 }, text: "This is Isaac Newton’s way of solving a sum by guessing better each time. Used as a fractal, it makes rows of rings that shrink away in three directions.\n\nTry z^4 - 1 on top with 4*z^3 underneath." },
      { box: "formula", own: { frame: "beat = beat*0.95 + bass_att*0.05", formula: "z^2 - 0.75 + 0.1i*beat" }, look: FRACTAL, text: "Now let the music in. “beat” is made up in Every frame, and it bends the fractal as the bass comes and goes." },
    ],
  },
  {
    title: "Put it all together",
    steps: [
      { box: "curve", own: { frame: "beat = beat*0.9 + bass_att*0.1", place: "rot = 0.02*sin(rad*8 - time)\nzoom = 1.01 + 0.01*beat", formula: "z^2 + c", curve: "n = sample*2*pi\nr = 0.24*cos(3*n + time)*beat\nx = 0.5 + r*cos(n)\ny = 0.5 + r*sin(n)" }, look: { ...FRACTAL, line: "none", shape: "none", trails: 0.8, mirror: 6, rainbow: 0.6, fractal: 0.7 }, text: "A curve, movement, music and a fractal, all in one picture. Change anything you like, and use the sliders and effects as well. When you’re happy with it, press Save.\n\nTo see how any visual works, look at Whole file. It has every line the Groovebox wrote for you." },
    ],
  },
];
