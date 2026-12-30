# Modulation in the studio's racks: what was found, and an idea

**The wave and the big knob are built, as in the drawing, [2026-12-30-modulation.png](2026-12-30-modulation.png), which got a yes
on 30 December 2026. The owner is to test them. The rest ("Then" below) needs a yes.** Asked for on 30 December 2026: "I would like you to see how
Bitwig uses Modulation. I know that within bitwig we can modulate VST's with a device it has. I assume Ableton has one too."
Codex's research, from the makers' own manuals and not tried by hand: [Bitwig](codex/2026-12-30-modulation-bitwig-report.md),
[Ableton and others](codex/2026-12-30-modulation-others-report.md) and
[how a program does it to a plugin](codex/2026-12-30-modulation-hosting-report.md).

Modulation is something turning a knob for you, over and over or in time with something: a filter that opens and shuts on the
beat, or a bass that ducks under each kick.

## How the others do it
- **Bitwig** has 43 modulators. They sit on a device, chain, track, group or the whole project, and reach whatever is under
  them. Click the modulator's arrow, drag any knob to say how far it moves, and click the arrow again. The knob then shows a
  coloured range and a dot that moves. The knob itself can still be turned.
- **Ableton** has them as devices from Max for Live, which comes with Suite: LFO, Shaper, Envelope Follower, Expression Control
  and others. Click Map, then the knob. Most of them turn up to eight knobs each. Plugins with more than 64 knobs start with none
  showing, and have to be set up first.
- **Cubase Pro** has modulators under each track. **REAPER** starts from the knob and opens a box of settings.

## The idea for ours
- A modulator is a panel in the rack like any other, folding to a strip with its name. It can turn any knob showing in its own
  rack and the racks inside it.
- Two ways to join them: right-click a knob, "Move it with…"; or press Map on the modulator and drag on the knobs.
- The knob stays the owner's to turn. A coloured arc shows how far it's moved and a dot shows where it is now. Its menu lists
  what's moving it, with mute and take off.
- **First:** a wave (LFO), in time with the song or free, and one big knob that turns several (stage 3 of
  [racks-plan.md](racks-plan.md)). **Then:** a drawn or stepped pattern, one that follows another track's loudness (ducking
  under the kick), one that starts on each note, and random.
- Left out: each note of a chord moving by itself, one modulator turning another, and moving knobs on other tracks.

## What's built
- **+ Modulator** in the rack's top row adds a wave or a big knob at the end. The + between two plugins puts one there.
- **A wave** has five shapes, goes with the song (8 bars to 1/32, triplets too) or free (every 30 seconds to 16 a second), and
  goes both ways from where the knob is or only one. **A big knob** turns up to as many as you like, each its own way.
- **Map** lights up every knob it can move, in its own row and the racks inside that. Drag on one to say how far, double-click
  to take it off, and Done or Escape to finish. Only knobs can be moved, not switches and lists.
- **Right-click a knob** for what's moving it, each with a mute, and "Move it with…". A knob can be moved by several at once.
- They're kept with the groove, in saved racks and in finished songs, and undo covers them. A folded one still works, and its
  light turns it off. A move goes when its plugin is taken out of reach.
- Code: `src/movers.ts` is what's kept, `src/MoverFaces.tsx` the panels, `src/KnobTurn.tsx` the rings, and `moves.rs` in the
  player turns the knobs along with the sound. `examples/moving.rs` in the player is the trial below.

## The trial with the owner's plugins (passed)
Tried on 30 December 2026 with kHs Gain, 3-Band EQ and Filter, Valhalla FreqEcho, Vital and KORG M1: a knob goes smoothly when
it's told several times in each piece of sound. Not tried: whether a plugin says its knob was turned by hand when it was a wave
that did it, while the plugin's own window is open. If "last turned" ever jumps to a moved knob, look there first.

## What had to be got right
1. **Saving.** Most plugins only have one value for a knob, so saving in the middle of a sweep would keep the swept value. The
   owner's own setting is kept by us, and is put back before the plugin's settings are saved.
2. **Undo and "last turned"** must not see the modulator's turns. `follow()` in the player's `inserts.rs` knows
   which knobs are being moved.
3. **Timing.** It has to be worked out in the engine, along with the sound, not by the screen. `plughost` 0.7.1 takes
   changes timed inside a piece of sound. Some plugins only listen once a piece, so fast movement may be rough.
4. **Ducking** needs another track's sound first, and each row of plugins is a process of its own, so that has to be lined up.

1 to 3 are done. 4 is still to do, before ducking.
