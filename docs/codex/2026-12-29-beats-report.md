# Quick beat finder review

## Faults, worst first

Lines refer to the original `crate/src/analyse.rs`. Reproduction tests are in `scratch/src/audit.rs`. The trial changes are in `scratch/trial.rs`.

1. **A wrong grid can pass as steady** (51–53, 254–262, 331–357, 460–466). Ran the supplied models on four minutes of synthetic 120 BPM drums. Delaying every hit from 100–140 s by 125 ms left beat 220 at 110.060 s instead of 110.188 s. The grid passed `is_steady`. A delayed final 20 s and a gradual excursion reaching 180 ms also passed. The ±30 ms search returns zero for missing evidence, just like perfect agreement. Equal peaks at ±15 hops also averaged to zero in a unit probe. Keep narrow alignment, but independently score a full beat of phase per block. Distinguish weak or competing peaks from agreement. Fall back on persistent strong disagreement. A prototype found the 125 ms shift in 0.20 ms using existing onsets. Mark silent spans unsupported for mixing. A 40 s dropout and 80 s silent intro both got straight grids.

2. **Fallback panics after a breakdown** (123–136, 297–305). Ran `beats` on 120 s of 120 BPM drums, muted 46–66 s, then restarted 100 ms late. Quick declined. The model found 210 beats with a 15.14 s gap. Overall coverage passed but a 17-slot fit indexed empty `errors`. Return `None` when a required local fit has fewer than two observations. A scratch guard stopped this crash.

3. **Wrong bar after an edit** (263–275). Ran `join_parts` with four steady 120 BPM parts and the last part’s downbeats shifted one beat. The first three outvoted it. Even downbeats from just one part can decide the song. Require support from two separated parts and reject a strong contradictory local majority. With downbeats every six pulses the result was three, inventing a mid-bar start. Treat six-only evidence as ambiguous if 6/8 matters. Fallback shares that meter limitation (388–389).

4. **Fast steady tracks can fall back unnecessarily** (181–182, 208, 516–523). Ran the existing fixture. At 174 BPM it compares 0.400 s against a legitimate extrapolated 0.055 s beat. Offset both time and bar assertions. At 200 BPM the 8% filter keeps 310 ms gaps and drops 285 ms gaps, leaving only 13–16 of 50 inliers. A 30 ms minimum gap tolerance plus corrected indexing passed all three existing tests in scratch.

## Thresholds

- Keep 0.030 s for noisy model observations and both 0.75 coverage checks provisionally. Eight beats minimum safely declined a 30 BPM fixture with seven per part. Silence returned `None`. Three-beat meter worked.
- Keep 0.2 beat rounding error and 0.35 beat slope uncertainty as preliminary checks. At 120 BPM those allow 100 and 175 ms respectively. Neither protects against changes that reverse between samples. Existing tempo-step, wandering and half-beat edit tests passed.
- Keep 0.012 s initially. One sixth is too generous. Five consecutive blocks out of 30 can disagree. A 20 ms delay over 40 s passed through the models. Try vetoing two consecutive well-supported offsets over 12 ms, including at either end. Synthetic drift of t − 0.000002t² passed with 19 ms endpoint error. Check endpoint residuals separately.
- Keep 70% only alongside local agreement. Raising it above 75% alone still misses unsampled edits. A simulated switch to half time at 220 s passed. Compare local onset periodicity at half, nominal and double tempo before accepting.

## Three speed options

Release, three RTen threads, synthetic drums. Timings exclude loading.

1. Stop after two unclear parts. Three clear parts are required. Save up to two calls (~1.25 s here) on inevitable fallbacks. Defer onset extraction too (~14 ms for four minutes).
2. Four independent analysers sharing RTen’s pool took 2.26–2.28 s versus 2.40–2.49 s serial (~7% faster). Budget extra model memory. `on_each_thread` correctly reached all three workers.
3. Four 10 s calls project to ~1.62 s versus ~2.51 s for 4 × 14.8 s (36% less inference). Three original calls would save 25% of inference but widen blind spots. Prefer four, retry longer on sparse evidence, and measure false accepts before shipping.

## Limits

No real corpus, live or swing recordings, model conversion, or weight quantization tests. A file-format change alone offers little reason to expect faster inference once weights are loaded. Prepacking showed no convincing gain. No NaN seen. The cheap phase scan used known tempo. Strong offbeats could fool it. Use it as an independent check.

