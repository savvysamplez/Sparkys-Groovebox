# Check a faster beat finder

`crate/src/analyse.rs` finds the beats of a song for a DJ program that beat matches songs. Its models are in `models`.
Everything is in this folder. Write only in here. Don't change `crate/src/analyse.rs`: say what you'd change instead.

## What's new

It used to run a neural beat tracker (Beat This!, small model, through the `rten` crate) over a whole song. The new
`Analyser::quick` runs it over 4 parts of 14.8 s, spread evenly through the song. `even_beat` finds the steady beat in
each part, `join_parts` joins them into one straight grid for the whole song, and `align_line` slides that on to the
drum hits. It gives back `None` when the song doesn't show one steady tempo, and then the whole song is done the old way.
`on_each_thread` is also new. It's used to lower the priority of rten's threads.

On 127 steady, computer-made songs it's about 4 to 5 times faster overall, and the tempos agree with the old way.
A chunk of 29.7 s takes the model about 1.3 s, and one of 14.8 s about 0.43 s, on 3 threads.

## What to do

1. **Look for wrong answers.** The worst fault is a confident grid that's wrong, because then nothing falls back.
   Think about live drummers, slow drift, tempo changes, edits, half and double time, swing, 3/4 and 6/8, long quiet
   intros, beatless breakdowns, silence, very slow or fast songs, and anything that could panic or make a NaN.
   Prove what you can by writing small tests or made-up songs, and running them. Use a scratch copy of the crate.
2. **Check the numbers in it** (0.03, 0.75, 0.2, 0.35, 0.012, a sixth, 70% of the votes). Which are too loose or too strict?
3. **Look for more speed.** What else would make it faster without making it less accurate? Consider the number and
   length of parts, running parts side by side, `rten` settings, model formats, and light tempo maths with no model.
   Search the web if it helps, and keep it to a few searches. Measure if you can, and say if you didn't.

Keep any build to 3 threads (`cargo -j 3`, `RTEN_NUM_THREADS=3`), as the PC is being used. Stop after about 20 minutes.

## What to give back

`REPORT.md`, at most 900 words: first the real faults, worst first, each with the line, an input that shows it, whether
you ran it or only reasoned it, and the smallest fix. Then the numbers to change. Then the best 3 ideas for speed, with
what each would gain. Then what you didn't check. Say plainly if something is fine.
