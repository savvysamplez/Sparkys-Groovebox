# Research: "grab what I just heard" recording and a basic sampler

We make a small Windows desktop music player (Rust audio code, web-technology screen). It mixes
songs automatically and has two on-screen turntables. It can already hear whatever Windows is
playing, through WASAPI loopback capture. We want to add:

1. A way to save a snippet of what was just playing, from our own player or from any other app.
2. A basic sampler to trim, edit, play and save those snippets.

It must run well on an ordinary Windows laptop with 8 GB of RAM and built-in sound: no ASIO, no
audio workstation, no plug-ins to install. The users are beginners, not producers.

Please research on the web and write `REPORT.md` in this folder. Keep it to about two pages, in
plain English, with a link for every fact that came from the web. Say so where you could not
confirm something. Use official product pages and manuals where you can. Keep the web work small:
about 12 pages at most.

Answer these:

1. **The Birdsthings tool.** A developer or brand called Birdsthings (perhaps written "Bird's
   Things", "Birds Things" or similar) has a plug-in that records a certain stretch of time inside
   an audio workstation. Which product is it? What exactly does it do: does it always listen and
   keep the last N seconds, or record from when you press a button? How long can it hold, how does
   the user take a clip out, and which controls does it have? If more than one product fits, list
   them. Do not guess: say if you cannot find it.
2. **Others that do the same job.** Two or three similar "capture the past" tools, and what makes
   them easy to use.
3. **Simple samplers.** From two or three beginner-friendly samplers or DJ-software sampler panels:
   how many pads, how pads are played (once, held, looped), and which edits matter most (trim, fade,
   volume, reverse, pitch, speed, loop, cutting into slices). Recommend the smallest useful set.
4. **Windows facts.** WASAPI loopback: what it can and cannot capture, copy-protected sound, what
   happens in silence, capturing one app only (process loopback, and which Windows versions have
   it), and typical delay between a key press and sound with ordinary shared-mode WASAPI. Is that
   delay good enough for tapping pads? Link to Microsoft's documentation.
5. **Traps.** What commonly goes wrong with this kind of feature.

End with a short recommendation: what belongs in a first version, what to leave for later.
Do not write any code. Do not download or install anything.
