# Case study: the black hole intro

The page this technique was built for, as it shipped. Read this before touching the
impact frames of that page, and as a worked example of everything in the other files,
including the things a first build gets wrong.

Contents: the page / what the owner asked for / where things are / the cut as shipped /
how it differs from the demo / measured / known issues / what the review recommended /
working on it.

## The page

A personal front page, one screen. In the dark there is a small singularity that keeps
pulling light in. Scrolling shrinks it. At the end of the scroll it implodes for 0.9 s,
detonates in six impact frames, and a ray-traced black hole with its accretion disc is
there, with the owner's name. Everything is WebGL2 in one file, with no libraries.

- `index.html`: `<canvas id="blackhole">`, the name (`.hero__name`), the navigation
  (`.nav`), a scroll hint and a `Skip intro` button (`.skip`).
- `css/style.css`: layout, the title's `slam`, the navigation's `drop`, reduced motion.
- `js/blackhole.js`: the singularity, the implosion and a fireball (one 2D shader), the
  ray tracer, bloom, and the last pass with the impact frames.
- `.github/workflows/static.yml` publishes the repository with GitHub Pages on every
  push to the working branch. **A push is a deploy.**

Added later, at the owner's request: once the black hole has landed, a row of swatches
restyles it (Gargantua, Glacier, Doppler, Neon, Thermal, Ink). None of it touches the
intro or the cut: the style is taken at the landing frame and glides after that. Ink
draws the landed black hole in the inks of the impact frames, live and on twos, so it is
this technique used as a permanent look; it was measured for flashes like the cut.

Later still, from a reference clip the owner sent: the disc is combed into threads,
hair-fine strands along the orbit that curl where there is room, with a few loose ones
drifting just above and below it (see "Threads in the disc" below). They comb in after
the four drawings on twos, so the reveal drawings and the landing are the pictures that
were approved, to the pixel.

## What the owner asked for

In their words, in order:

1. A singularity that shrinks with the scroll and "at last explode into gargantua and
   then other ui pops up along with it".
2. "make the blowing up more dramatic ... and make the whole thing more smooth, not just
   like a black hole appearing from small to large".
3. "make impact frames when the black hole is exploding and appearing and make the
   expanding of black hole faster and instead of slowly appearing, since it does not
   look natrual of how it slowly expands. make it look cinematic".

The third request is the one this skill answers. The answer was not a faster tween. It
was to remove the expansion: the black hole is never seen growing. It is drawn three
times at its final size and then it is there.

The owner's verdict on the shipped version: they love it. So this is a signed-off look.
Change what is asked, show a contact sheet before anything that alters it goes live,
and treat every "improvement" below as an option to offer, not a task.

## Where things are

All in `js/blackhole.js`. Line numbers drift; search for the names.

| what | name |
| --- | --- |
| cut list and constants | `CUT`, `MAX_STEP`, `TWOS`, `IMPLODE`, `BARS`, `beat` |
| story clock | in `frame()`: `story += Math.min(Math.max(rawDt, 0), MAX_STEP)`; `boom = story - IMPLODE` is the time after the hit |
| scheduler | in `frame()`: `cut`, `kind` (0 intro, 1 nothing, 2 fireball, 3 the traced black hole), `at`; `heldKind`, `heldAt` |
| the subject, with its recoil | `drawTrace(S, H, b)` |
| where the subject sits | `framing(w, h)`; the last pass gets it as `uFocus` |
| marks | `trigger()` adds `is-charging`, `onDetonate()` `is-exploded` (and `intro-done` 120 ms later), `onLand()` `is-landed`; `finishIntro()` sets all of them for reduced motion, the fallback and frozen frames |
| last pass | the `COMP` shader: `film()`, `wedges`, `star`, `blot`, `tone`, `contour`, `drawing()`, `main()`; uniforms `uCut`, `uFocus`, `uShake`, `uKick`, `uBars`, `uSeed`, `uFade` |
| wind-up | the `INTRO` shader: `streaks()`, the collapsing front (`front`, `alive`, `ember`), `fireball()`; uniforms `uProg` (scroll), `uCharge` (implosion), `uBlast` |
| frozen frames | `?boom=S` (seconds after the hit: any picture of the cut), `?charge=0..1` (implosion), `?prog=0..1` (scroll), `?still=S` (the idle page), `?ldr` (8-bit targets) |
| title and navigation | `css/style.css`: `.is-landed .hero__name { animation: slam ... }`, `@keyframes slam`, `@keyframes drop`, the `prefers-reduced-motion` block; the mark is the owner's signature (inline SVG in `index.html`, `.nav__sig`), the tabs and their sliding plate are `.nav__tab`, `.nav__bar` and `js/nav.js` (Q / E step through them) |
| styles of the landed black hole | `STYLES`, `BASE`, `look`, `goal`, `glide()`, the picker at the end of the file (`.styles` in the CSS); uniforms `uGk`, `uPal`, `uCold`, `uMid`, `uHot` (trace) and `uHalo`, `uStreak`, `uCA`, `uMap`, `uInk`, `uScan` (last pass: `thermal()`, `inked()`); `?style=<id>` |
| threads in the disc | `threads()`, `loose()`, `wisps()`, `footprint()` in the trace shader; uniform `uStrands` (0 until 0.35 s after the landing, then combs in over 1.25 s, in `drawTrace`); `strands` in `BASE` |
| explore mode (the secret code) | camera: `VIEW`, `view`, `pan`, `ex`, `moveView()`, `shiftOf()`, the blend in `drawTrace`; settings: `TWEAK`, `tweak`, `custom`, `colourStyle()`, `compose()`; the code, the panel and the controls at the end of the file (`hear()`, `enterExplore()`, `leaveExplore()`, `aim()`); uniform `uLoose`; `.is-explore`, `.is-returned`, `.explore*` in the CSS; `?explore` |

The page's own accent is `--accent: #ff7a1a`; the drawings print it as `ACCENT`
(`#ff8a3a`), see "Saturated red" in `safety-and-checks.md`.

## The cut as shipped

Times in seconds after the hit. "Designed" is the `CUT` table; "shown" is what
`cadence.py` measures at 60 fps.

| designed | picture | shown for |
| --- | --- | --- |
| -0.9 to 0 | the implosion; black for the last 0.13 s | |
| 0.000 | D1 spark on black (`uCut` 1) | 67 ms |
| 0.058 | D2 burst on black: white blot, accent skin (2) | 67 ms |
| 0.125 | D3 the negative on paper: ink blot (3) | 67 ms |
| 0.192 | a white-out: the fireball, rendered, not drawn (`kind` 2) | 50 ms |
| 0.250 | R1 the black hole as a pen drawing on paper (4) | 83 ms |
| 0.317 | R2 inked, on paper: the body in the accent, the hottest gas in ink (5) | 50 ms |
| 0.383 | R3 painted, on black: accent and paper (6) | 67 ms |
| 0.450 | the landing: the ray-traced picture, four pictures on twos, then free | 83 ms each |

The designed holds are 58, 67, 67, 58, 67, 67, 67 ms; the ones shown are 67, 67, 67, 50,
83, 50, 67. The difference is the rounding trap described in `engine.md`: the times are
not whole sixtieths and the clock is not read ahead, so some cues wait for the next
frame, and the two that sit exactly on a frame boundary (0.250 and 0.450) can fall
either way on real hardware. The accents of the rhythm as shown are an accident, and a
pleasant one. If these times are ever edited, write what is shown as whole sixtieths
(`blast: [0, 4F, 8F]`, `fire: 12F`, `reveal: [15F, 20F, 23F]`, `land: 27F`) and add the
lead, so the page keeps the rhythm its owner approved.

The landing: the camera is at its resting place from the first frame, 6% too close and
rolled 0.035 rad further, and springs back (`exp(-9t) * cos(14t)`). Shake 1.2% of the
frame, chromatic aberration and a sideways streak that decay with `uKick`. Letterbox
bars (2.39:1, only where the screen is narrower than that) close during the first
0.45 s of the implosion and open in one cut on the landing. The name is in the landing
frame at scale 1.14 in the accent for 80 ms; the navigation drops in 150 ms later.

## How it differs from the demo

The demo in `assets/demo` was written afterwards, with the review's corrections built
in. The page is the earlier build:

- **The wind-up moves.** A swirl of bright streaks and the bright rim of a collapsing
  front cross the middle of the frame in the last half second, and the whole picture
  trembles. The demo's ember only shrinks and dims. This is the cause of the first
  known issue below.
- **Two centres.** D1 to D3 are drawn about the middle of the screen, where the
  singularity is; R1 to R3 about the black hole (`f = p - uFocus`), which on wide
  screens sits to the right. The demo draws everything about the subject.
- **A rendered white-out between the clusters** instead of the two clusters meeting on
  paper.
- **R2 is on paper** (body in the accent, hottest gas in ink, the pen lines of R1 kept).
  The demo's S2 is on the accent with the body in ink.
- **Tone levels per drawing** (0.10 and 0.85 for the pen; 0.045 to 0.055 and 0.26 to
  0.30 for R2; 0.06 to 0.072 and 0.36 to 0.42 for R3) instead of two constants. The
  scene target is HDR where the device allows it, so `tone()` multiplies by the
  exposure.
- **The black hole is traced on the first frame of R1**, a bright frame. A slow GPU
  stretches the white-out before it. The demo renders its subject under the first, dark
  drawing.
- **The landing is softer**: the shake is a sine and starts at zero, there is no
  exposure pop and no punch-in.
- **Grain changes on every rendered frame**, also while a drawing is held.
- **Names**: marks `is-charging`, `is-exploded`, `is-landed`; frozen frames `?boom=`.

## Measured

The page as its owner approved it, measured with the tools of this skill on Chromium's
software renderer, 60 fps on the virtual clock, 480 x 270 unless a size is given.
Compare a new run with these.

**Pictures.** The three marks come in order. The wind-up is 0.90 s from the skip button
and 0.92 s from the end of the scroll.

| display | held pictures | holds in ms |
| --- | --- | --- |
| 60 fps | 6 (the white-out moves, so it is not counted) | 67, 67, 67, 50 (white-out), 83, 50, 67; then 83 on twos |
| 20 fps | all there | 50, 100, 100, 50, 100, 50, 100 |
| 144 fps | 6, the shortest 56 | 56, 69, 69, 56, 69, 62, 69 |

The picture is within 10% of its final state 0.53 s after the hit and at rest after
1.02 s. With reduced motion the page fades in once at load and nothing flashes.

**The whole frame** flashes once: up at H+0.067 (0.00 to 0.18), down at H+0.250 (0.75
to 0.50). It stays bright for 0.20 s on a desktop shape and 0.25 s on a phone shape.

**Spot by spot** (`flash.py`, from the idle page to 2.4 s after the hit). The field
column is the largest share of a 10 degree field made of spots above three flashes in
one second, for the two screen sizes the tool tries; the limit is 25%.

| what was measured | worst spot | frame above 3 | frame at 3 | worst field | |
| --- | --- | --- | --- | --- | --- |
| skip button, 480 x 270 | 6 | 10.5% | 17.1% | 55% / 75% | FAIL |
| skip button, 1440 x 810 | 6 | 8.8% | 15.9% | 53% / 73% | FAIL |
| scrolling to the end | 8 | 11.4% | 16.2% | 61% / 81% | FAIL |
| phone shape, 234 x 506 | 6 | 7.1% | 13.8% | 30% / 51% | FAIL |
| the cut alone (`--from-h -0.05`) | 4 | 0.3% | 10.0% | 1.4% / 2.3% | PASS |
| the wind-up alone, skip button (`--to-h -0.02`) | 4 | 0.2% | 1.6% | 1.6% / 3.4% | PASS |
| the wind-up alone, scrolling | 8 | 3.1% | 3.2% | 23% / 42% | FAIL |
| the idle page at the top, 3 s | 1 | 0 | 0 | 0 | PASS |
| the idle page at 60% of the scroll | 2 | 0 | 0 | 0 | PASS |
| the idle page at 92% of the scroll | 6 | 2.3% | 3.6% | 16% / 26% | FAIL |

The two field figures are for a laptop (WCAG's own estimate) and for a large monitor;
on the phone shape, for a phone at 30 cm and one held close.

The first three rows hardly depend on the grid: counted in blocks of a sixteenth of the
frame width instead of a ninety-sixth (`--cell`), a field is still 20 to 27% / 33 to
50% above three. So this is an area flashing. The last row is not: at twice the cell
size it passes (3% / 6%) and at four times nothing is above three. The scroll wind-up
passes at four times the cell size (3% / 7%). Those two are thin lines trembling.

**Saturated red.** At most 20.5% of the pixels at once, 0.35 s before the hit: the dim
orange glow of the swirl, which swells and dies once. None in any of the six drawings
(they print `#ff8a3a`). 2.7% for 83 ms at the landing, which is the name in `#ff7a1a`.
No field has more than 3% of its area above three red flashes from the skip button;
scrolling, 12% / 20%.

## Known issues

In order of weight. None of them has been changed since the owner approved the page.

**1. The middle of the frame flashes more than three times in one second.** This is the
serious one, and the first checks missed it because they measured the cut from just
before the hit, on a coarse grid. Three things happen at the same place within one
second:

- the cut puts three flashes on the blast area by itself (white burst, ink blot,
  white-out, the reveal drawings, the landing), which is the whole allowance;
- in the 0.5 s before the hit the swirl brightens, its streaks race through the middle
  and the bright rim of the collapsing front closes through it: one or two more flashes
  for nine spots out of ten in the middle of the frame;
- the picture trembles at 8 Hz (`shake` in the `INTRO` shader) from 70% of the scroll
  until late in the implosion, which makes every thin bright line flicker at that rate.

Each part passes alone from the skip button. Together they are four to six flashes on a
tenth of the frame, and that tenth is in one piece in the middle, so it fills well over
a quarter of a 10 degree field on every screen shape. It happens once per visit and
not in a loop, and `prefers-reduced-motion` skips it; it is still over the limit as
this skill counts it, and the owner has been told.

What does not help: making the streaks continuous and fading the rim early (tried:
still 45% / 62% of a field, because one rise and one fall before the hit is already
one flash too many where the cut spends three). What would help and was not tried:
taking a figure and ground swap out of the cut. The cut is the part the owner likes
most, so the fix leaves it alone.

**A fix, built on a copy and measured.** Three changes to `js/blackhole.js`, none of
them to the cut or to the pictures of the collapse. The whole change is in
`calmer-windup.patch`, next to this file. Its parts:

```js
const COLLAPSE = 0.9;            // seconds the implosion takes
const HOLD = 0.45;               // then one ember dies in the dark
const IMPLODE = COLLAPSE + HOLD; // seconds from the end of the scroll to the blast
...
charge = Math.min(1, story / COLLAPSE);          // the implosion plays exactly as before
boom = story - IMPLODE;                          // the blast comes 0.45 s later
die = Math.min(1, Math.max(0, (story - 0.8 * COLLAPSE) / (IMPLODE - 0.12 - 0.8 * COLLAPSE)));
...
const bq = Math.min(1, (boom >= 0 ? IMPLODE + boom : charge * COLLAPSE) / BARS);
```

```glsl
uniform float uDie;     // 0..1 the last ember dying in the dark, after the implosion
...
// the tremble stops when the implosion starts
float shake = smoothstep(0.7, 1.0, e) * (1.0 - smoothstep(0.0, 0.12, c));
...
// the last ember outlives everything else: one point of light that shrinks and dies.
// It only ever gets dimmer, so it is no flash anywhere.
float late = smoothstep(0.78, 0.88, c) * pow(1.0 - uDie, 2.5);
float er = max(0.0035 * (1.0 - 0.6 * uDie), 1.2 * px);
col += vec3(1.0, 0.78, 0.5) * exp(-pow(d / er, 2.0)) * 12.0 * late;
```

So the collapse is the one the owner approved, minus its tremble; where the picture
used to go black for 0.13 s and then explode, the last point of light now
lingers for about a third of a second, then 0.23 s of black, then the same six impact
frames. The busy part of the wind-up ends 0.6 s before the hit and no longer shares a
second with the cut.

Measured on the copy the same way as the table above (share of the frame above three
flashes in one second, then the worst 10 degree field for the two screen sizes):

| | as shipped | with the fix |
| --- | --- | --- |
| from the trigger to the blast | 0.90 s | 1.35 s |
| skip button, 480 x 270 | 10.5%, field 55% / 75%, FAIL | 0.2%, field 1.2% / 2.3%, PASS |
| phone shape, 234 x 506 | 7.1%, field 30% / 51%, FAIL | 0.2%, field 1.0% / 2.0%, PASS |
| scrolling to the end, 640 x 360 | 11.2%, field 65% / 87%, FAIL | 0.8%, field 5.5% / 9.8%, PASS |
| the same, in blocks of a sixteenth of the width | 2.8%, field 27% / 50%, FAIL | nothing above three, PASS |
| worst spot | 6 (7 to 8 scrolling) | 4 (5 scrolling) |
| saturated red, worst field, scrolling | 12% / 16% | 5.3% / 8.5% |
| the whole frame | one flash, bright 0.20 s | the same |
| pictures and holds at 60 fps | 67, 67, 67, 50, 83, 50, 67; then on twos | the same |
| within 10% of the final picture / at rest | 0.53 s / 1.02 s | 0.53 s / 1.03 s |

What is left above three with the fix is thin and scattered (the streaks of the swirl,
and the tremble before the trigger on the scroll path), well inside the small-area
allowance on every shape tried.

`verify.py` in full on the copy: no problems, and two warnings, both for that 0.2%. The
held pictures at 20 fps and at 144 fps are those of the page, reduced motion shows no
flash, and in real time the three marks come in order, the blast 1.39 s after the
click. The sheet of the cut cannot be told from the page's.

Is it live? Search `js/blackhole.js` for `HOLD`. If it is there, issue 1 is closed and
the table in "Measured" describes the old build: run `verify.py` and the scroll capture
again and replace it. If it is not, the owner has not said yes yet. It changes the
timing of a look they signed off, so it needs their yes: show them the film of both
versions side by side (`film.py`), not only a sheet, because the difference is a
pause. With their yes, from the root of the repository:

```bash
git apply .claude/skills/impact-frames/references/calmer-windup.patch
```

The patch was made against the build described in "Measured" and gives exactly the
intro that was measured (it still applied after the styles were added). If it no longer
applies, make the three changes by hand and measure again. When it is built in for good, give the hold a frozen-frame parameter as
well (`?charge=` stops at the end of the collapse).

**2. The tremble near the end of the scroll.** A visitor who stops between 70% and 98%
of the scroll sees the singularity shake at 8 Hz for as long as they stay. At 92% that
is a small clump (2.3% of the frame) of thin lines above three flashes a second: under
the limit on a laptop, at it on a large monitor, and gone when measured in larger
blocks. Small, and continuous, which the cut is not.

**3. A rendered white-out between the two clusters.** It is the only picture of the cut
that is not a drawing and the brightest one (a frame mean of 0.75), and it stretches
the bright period to 0.20 to 0.25 s. See `design.md`.

**4. `Skip intro` plays the flashes.** Only the reduced-motion setting avoids them.

**5. Holds can differ by one frame from run to run** on real hardware (the rounding trap
above).

**6. The black hole is traced on a bright frame**, and grain changes on every rendered
frame while a drawing is held. Both are in "How it differs from the demo".

**7. The "Work" link in the navigation** sits over the bright disc on 4:3 screens, at
about 2.3:1 contrast. Not part of the cut; found while checking it.

## What the review recommended and nobody built

Two variants of this page were built independently and judged by three reviewers (see
the end of `design.md`). Their joint recommendation was the cut of this build,
photographed like the other one. It was specified and never built; the owner saw and
approved the simpler page. For the record, as options:

- **Framing**: the black hole larger, lower and further right, cropped by the frame,
  the disc rising from lower left to upper right; the name upper left on the
  navigation's margin, with the same entrance at scale 1.08.
- **Print**: highlights rolling off to cream, tighter halation, grain held with the
  drawing and ticking 24 times a second at rest.
- **The cut re-timed with accents**: 50, 67, 83 for the blast; a drawn frame in place of
  the white-out (a solarised black sun on paper); R2 as a colour negative on an accent
  ground; darkness of 130 to 170 ms before the hit.
- **A fast expansion in steps**: 78%, 90%, 102% of the final size across R1 to R3, 108%
  on the landing frame, then the recoil. The owner's words were "make the expanding
  faster"; both variants removed it instead.
- **A stronger landing**: exposure +30% for a tenth of a second, shake at full
  amplitude on the landing frame with a matching punch-in, less chromatic aberration,
  the orbit locked for the first second.
- **Trace the held picture under D1**, never on a bright frame.
- **Fallback and reduced motion**: no title animation at load.

The demo has the accents, the meeting clusters, the stronger landing, the early render
and the held grain; use it as the reference when building any of these here.

## Threads in the disc

The owner sent a screen recording of an icy black hole and asked for "those little string
like effects" on the ring. In it: hair-fine striations combed along the lensed arc,
bright curly tendrils on the near side, and a few loose strings drifting in the dark.
All three are in the trace shader, for every style (the style's ramp colours them):

- **Threads** (`threads()`): the gas gathered into strands, darker between them, so the
  disc keeps its brightness on average and only gains contrast. Each strand is one tooth
  of a cosine comb laid across the flow on a radius bent by slow noise; where the bend
  folds back it curls. Two combs: 0.59 r_s and 0.24 r_s apart.
- **Loose strands** (`wisps()`): rare lit stretches of a sparse comb on the planes
  y = +-0.8, tested like the disc in the integration loop. They orbit with the gas and
  come and go with its two cross-faded phases.
- Both turn in the gas's two cross-faded phases. The threads are crossed about their
  average (like the gas noise), so they never thin out or crowd mid-fade.

**Detail by the true footprint.** The first try aliased: where the disc is seen edge on
in front of the shadow, and in the thin ring the lens wraps under it, the strands were
finer than a pixel and broke into a stippled moire. The fix is to fade each comb, and
the curls (which crowd the teeth up to 3.5 times closer), by how much radius one pixel
spans at the hit (`footprint()`), without screen-space derivatives, which are unusable
inside the integration loop. The estimate was calibrated against the truth: a debug
copy wrote the radius of the first hit and the estimate into the scene, the last pass
wrote the scene out raw, and `dFdx`/`dFdy` of the radius in `main()` gave the real
footprint per pixel. Findings, at 960 x 540:

- pixel angle times ray length over the grazing sine (the obvious estimate) was 2 to 7
  times too big on the sides of the disc, where the radius runs across the view;
- weighting the stretch by the angle between the radius and the ray brought it to 0.7
  to 1.0 of the truth for straight rays;
- rays the hole had turned were squeezed about twice as hard again, a clean function of
  the turn (`1 - dot(rd, dn)`), hence the `1 + smoothstep(0.1, 0.5, turn)`;
- the far side seen over the hole spans 0.10 to 0.19 r_s per pixel, which is why the
  coarse comb is 0.59 r_s: 3 to 6 pixels apart there.

Any fine procedural detail on the disc should go through `footprint()`.

**Measured.** Every picture of the cut (the three blast drawings, the white-out, R1 to
R3, the landing and the four drawings on twos, in Gargantua, Glacier and Ink) is the
same to the pixel as before the threads. Flashes, from just after the twos (H+0.85, so
the comb-in is included) to H+6.0, at 480 x 270, every style PASS. The worst spot is
one 5 px cell on the top of the photon ring (3 flashes a second before the threads,
7 with them in Gargantua: their average glow brightens the ring a little). That is
0.02% of the frame, and the worst field 0.2% / 0.4%. Ink, the busiest: worst spot 4 on
0.14%, fields 1.0% / 1.9%. Nothing in blocks of a sixteenth of the width, nothing red,
no whole-frame flash.

## Explore mode

The owner asked for a secret: "when I use the secret code up up down down left right
left right ab I will gain access to the black hole and the ui will hide and i can look
at the black hole it self", with the mouse to "click and drag" and settings "including
color and wether have thread or no".

- **The way in.** A key buffer (`hear()`) takes the last ten keys; the eight arrows and
  then A B or B A open it. On a touch screen a swipe over 40 px is an arrow and a short
  touch that stays put is a tap: eight swipes and two taps. Typed before the landing it
  is a skip (`trigger()`), and explore mode opens 0.5 s after the landing, so the cut is
  never cut short. Nothing about the intro changes.
- **The page goes.** `.is-explore` fades the nav, the name and the picker out (0.35 s,
  then `visibility: hidden` so nothing is focusable) and lays a surface over the canvas
  that takes the drags. Back with Esc or the x button: `.is-returned` brings them back
  with a plain fade, not the landing's slam and accent flash a second time.
- **The camera.** `view` (yaw, pitch, distance) eases to targets set by a drag (half a
  turn across the short side), the wheel or a pinch (distance 7 to 40), arrow keys and
  + -, and a double click or double tap puts it back. `ex` runs 0 to 1 and blends the
  page's camera into it: the yaw the short way round, the roll to level, the framing
  from off-axis to centred. `pan` then moves the hole into the space the panel leaves
  (`aim()`): left of it on a wide screen, above the sheet on a phone. With `ex` at 0 all
  of this is exactly the page's camera, so the page and the cut are the same to the pixel.
- **The settings** compose on top of the style (`compose()`): the six styles, or any
  colour (`colourStyle()` builds a ramp from it: dark, the colour, near white), threads
  and loose strands on or off (`uStrands`, `uLoose`), glow, brightness (EV), the share of
  the Doppler shift, spin (it scales the gas clock), and auto-orbit. A change glides like
  a style switch. The page's picker follows the panel and the other way round.

**Measured** (SwiftShader, so behaviour and pictures, not frame rate): every frame of the
intro on the virtual clock at 24 fps (82 frames from the idle singularity to 1.3 s after
the landing), and frozen frames of every picture of the cut and the rest in Gargantua,
Ink, Neon and Doppler, are the same to the pixel as before. The panel's controls, the
code (both orders, before and after the landing), the swipes and taps, drag, wheel,
pinch, keys, double click, H, Esc and x were driven in a browser. Touch events wait for a
rendered frame, which on a software renderer takes seconds, so the touch code times a tap
by the events' own time stamps (`e.timeStamp`), not by when the handler ran; a held touch
is not a tap. Flashes with the gas at three times its speed, from H+0.85 (explore mode
opens at H+0.95, the panel hidden at H+1.1) to H+6.0, 480 x 270: PASS, worst spot 4 a
second on 0.08% of the frame, fields 0.5% / 1.1%. The same in the visitor's own pure red
(#ff0000): PASS, worst spot 6 on 0.02%, fields 0.2% / 0.4%, no red flashes (the ramp runs
the colour up to near white, so the moving parts are not saturated red).

## Working on it

```bash
cd <repo> && python3 -m http.server 8000 &

# everything, through the skip button (about three minutes on a machine with no GPU)
python3 .claude/skills/impact-frames/scripts/verify.py http://localhost:8000/ /tmp/bh \
  --trigger "click:.skip" --trig-class is-charging --hit-class is-exploded --landed-class is-landed

# the idle page, at the top and near the end of the scroll (where it trembles)
node .claude/skills/impact-frames/scripts/capture.js --url http://localhost:8000/ --out /tmp/bh-idle --name top \
  --trigger none --pre 0.5 --dur 3
node .claude/skills/impact-frames/scripts/capture.js --url http://localhost:8000/ --out /tmp/bh-idle --name p92 \
  --trigger "eval:window.scrollTo(0, Math.round((document.documentElement.scrollHeight - innerHeight) * 0.92))" \
  --pre 0.3 --dur 4.5 --from 1.5
python3 .claude/skills/impact-frames/scripts/flash.py /tmp/bh-idle/p92.json

# the way visitors reach it: scrolling to the end
node .claude/skills/impact-frames/scripts/capture.js --url http://localhost:8000/ --out /tmp/bh-scroll --name s \
  --trigger scroll --trig-class is-charging --hit-class is-exploded --pre-every 1 --dur 5 --after-hit 2.4
python3 .claude/skills/impact-frames/scripts/flash.py /tmp/bh-scroll/s.json --to-h 2.4 --map-png /tmp/bh-scroll/map.png

# two builds side by side at real speed: the page against a copy served on :8001
python3 .claude/skills/impact-frames/scripts/film.py /tmp/bh-scroll/s.json /tmp/copy-scroll/s.json \
  --out /tmp/pair.mp4 --labels "now" "copy"

# single pictures at full size
node .claude/skills/impact-frames/scripts/still.js --url http://localhost:8000/ --out /tmp/bh-stills --size 1440x810 \
  --shots "d1=boom=0.02,d2=boom=0.09,d3=boom=0.15,white=boom=0.22,r1=boom=0.28,r2=boom=0.35,r3=boom=0.41,land=boom=0.451,rest=boom=6"
```

- Work on a copy when trying a look, and show the owner the sheet of the copy next to
  the sheet of the live page. Commit to the working branch only what they have seen.
- After any change to the scene, the framing or the exposure, the tone levels of R1 to
  R3 have to be found again on frozen frames.
- After any change at all, run `verify.py` in full and compare with "Measured" above.
