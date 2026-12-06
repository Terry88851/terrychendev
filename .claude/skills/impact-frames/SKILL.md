---
name: impact-frames
description: Build anime-style impact frames (sakuga hit frames) into a web animation - hard cuts to flat, high-contrast drawings in two or three inks, held for a few film frames at the instant something explodes, hits, transforms or appears, then a hit-stop and a snap landing on the real picture. Covers designing the cut list, drawing the frames in a WebGL last pass (speed lines, ink blots, and pen, ink and paint drawings made from the real render), a story clock that can never skip a drawing, the title slam, flash safety (WCAG three flashes, saturated red) and frame-by-frame verification on a machine with no GPU. Bundles a runnable demo and capture tools. Use this whenever the user asks for impact frames, impact cuts, hit-stop, speed lines, an anime or sakuga feel, or wants an explosion, reveal, intro or transition to hit harder or feel punchy, snappy or cinematic instead of slowly fading or growing in, and whenever work touches the impact frames of the black hole intro, even if they never say "impact frame".
---

# Impact frames

An impact frame is a drawing that replaces the picture for a blink at the moment of a hit:
flat, high contrast, two or three inks, often a negative, with speed lines. Hand-drawn
action animation uses it because a force that large has no in-between. The smooth motion
stops, one or two loud drawings are held, and the picture comes back already changed.

On a web page it does the same job for an explosion, a reveal, a transformation, a page
arriving. Something that eases or grows in reads as slow and soft however fast it is
played. A cut reads as force.

Three properties make a frame an impact frame. Lose one and it becomes a flash, a filter
or a fade:

1. **It is a different drawing, not a tinted render.** Flat inks, no gradients, no bloom,
   no tone curve. The jump between a flat drawing and a smooth render is the effect.
2. **It cuts in and out hard.** No cross-fade, no opacity ramp, no easing. One frame it
   is not there, the next it is the whole screen.
3. **It is held.** 50 to 85 ms, two to four film frames. Shorter is a flicker nobody
   reads; longer is a slide show.

Around the frames sit the beats that make them land: a beat of **darkness** before the
first one, a **hit-stop** (the real picture stands still underneath while the drawings
play), and a **landing**: a hard cut to the real picture, already at its final size, with
a recoil.

## Before anything else

**Is this the project the technique was built for?** If the repository has
`js/blackhole.js` with a `CUT` table and a `drawing()` function in its last shader pass,
the effect already exists there. Read `references/case-study.md`, including its known
issues, and change that code in place. Its owner signed off on that cut as it is, so
change only what is asked.

**Otherwise start from the demo.** `assets/demo/index.html` is the whole technique in one
self-contained file: an ember, a hit, a ringed star, six impact frames, a landing with a
title. Read it top to bottom once (it is the reference implementation, and its comments
carry the reasons), then port its three parts into the project: the cut list with its
scheduler, the drawings in the last pass, the landing.

```bash
cd <this-skill>/assets/demo && python3 -m http.server 8201 &
python3 <this-skill>/scripts/verify.py http://localhost:8201/ /tmp/demo-check --trigger "click:.go" --quick
```

**You cannot judge this by watching, and often you cannot watch at all.** A 50 ms frame
is gone before anyone can look at it, and a machine without a GPU plays a shader page at
a few frames per second. The tools in `scripts/` put the page on a virtual clock, save
every frame a real display would show, and lay them out as a contact sheet. That sheet is
how this effect is designed, debugged and shown to the user. Change, capture, look.

## The workflow

### 1. Find the moments

An impact cut has up to two clusters of drawings:

- **The hit**: something explodes, breaks, is struck. Drawings of the force itself.
- **The arrival**: the new thing exists. Drawings of the subject, then the real picture.

A page may need only one (a button that detonates has a hit and no arrival; a hero image
that slams in has an arrival and no hit). Decide what the subject is, where on screen it
ends up, and which text lands with it. Most of this can be read from the page; ask the
user only what cannot be.

### 2. Write the cut list before any code

A table of pictures with times in seconds, measured from the hit. This one is the demo's:

| at | hold | picture | ground |
| --- | --- | --- | --- |
| before 0 | about 150 ms | nothing: darkness | black |
| 0.000 | 50 ms | H1 spark: one small white burst, speed lines rushing in | black |
| 0.050 | 67 ms | H2 burst: a white-hot blot with an accent skin, same lines blown back | black |
| 0.117 | 83 ms | H3 the negative: the blast as an ink blot | paper |
| 0.200 | 67 ms | S1 the subject as a pen drawing: contours and hatching | paper |
| 0.267 | 50 ms | S2 inked: solid ink, the hottest part left as paper | accent |
| 0.317 | 83 ms | S3 painted: white-hot and accent | black |
| 0.400 | | landing: hard cut to the real picture, on twos for four pictures | |

The rules behind it, each explained in `references/design.md`:

- **Every picture between the hit and the landing is a drawing.** A blank white frame is
  the one thing reviewers and the flash analysis both punish.
- **Brightness goes up once and comes down once.** Dark, dark, paper, paper, accent,
  dark. Alternating bright and dark frames is a strobe; a single bright plateau of about
  0.2 s is a hit.
- **Holds are whole sixtieths of a second, never under one film frame (42 ms).** 50, 67,
  83 ms. Key drawings get the long holds, in-betweens the short ones.
- **Each drawing is bigger or louder than the one before**, and the subject is at its
  final size and place from its first drawing on.
- **Hit to landing in under half a second.**
- **The wind-up is calm.** In the second before the landing, every spot where the blast
  will be only gets darker: a light that shrinks and dims. The cut spends the whole
  flash allowance of that area by itself (step 6). A wind-up that has to be busy ends
  half a second before the hit, with one small dying light in the gap.

### 3. Build the clock and the scheduler

The engine is small, and every line of it exists because of a failure it prevents.
`references/engine.md` has the full pattern; the essentials:

```js
// The story clock: never the wall clock. One film frame per rendered frame at most.
if (story !== null) story += Math.min(Math.max(rawDt, 0), MAX_STEP);     // MAX_STEP = 1 / 24
const h = story - CUT.windup + LEAD;                                     // seconds after the hit
```

- **A story clock with a cap.** Every hold is longer than the cap, so a stall or a slow
  device plays the cut slower and can never jump over a drawing.
- **Times, not counts of rendered frames.** A 144 Hz display has other frames than a
  60 Hz one.
- **One function decides what is on screen**: which drawing (`cut`, an integer, 0 = the
  render) and which picture the scene target must hold (`kind`, `at`). The scene is
  rendered again only when that changes. That is the hit-stop: one rendered picture,
  held, while several drawings are made of it.
- **Marks.** The page puts a class on `<html>` when the sequence starts, at the hit and
  at the landing, set on the story clock in the same frame as the picture. CSS hangs the
  title off the landing class; the tools time everything against the hit class.
- **Frozen frames.** A URL parameter (`?t=0.23`) renders one frame as a pure function of
  the story time. Use it to look at a single drawing at full size.

### 4. Draw the frames in the last pass

The last shader pass shows either the graded render or a drawing, switched by the integer
`uCut`. Drawings skip exposure, bloom and the tone curve on purpose.

- **Three inks**: ink (the page's background), paper (the page's text colour) and one
  accent. Flat. The only texture is a brush edge (a noisy threshold).
- **Drawings of the hit are procedural** and do not look at the scene: `wedges()` (speed
  lines), `star()` and `blot()` (the burst).
- **Drawings of the subject are made from its real render.** Render the subject once, as
  it is going to land, hold it, and threshold its luminance: `tone()` with a wandering
  threshold is a brush, `contour()` where the tone crosses a level is a pen, a diagonal
  stripe pattern is hatching. Because the drawing is made from the picture, its
  silhouette is exactly right, and the cut from the last drawing to the render reads as
  the same object arriving, not as a different image.
- **Consecutive drawings share their lines.** Speed lines that jump to new places between
  two frames flicker at the edges; keep the same lines and fatten or pull them back.
- **Speed lines converge on the subject** (`uFocus`), not on the middle of the screen.

Tune the two tone levels on frozen frames until every drawing reads at a glance.

### 5. Land it

The cut from the last drawing to the real picture is the point of the whole sequence, so
it has to be its strongest cut, and the smooth render is the quietest picture in it.
What sells it:

- The subject is **already at its final size and place**. Nothing grows or fades in.
- **Recoil**: the first frame is a few percent too close, then one small rebound
  (`exp(-9t) * cos(14t)`), driven by the time of the picture.
- **The landing frame burns**: exposure about +30%, gone in a tenth of a second.
- **Shake at full amplitude on the landing frame**, dying within a few pictures, with a
  small punch-in so it never shows an edge.
- **On twos**: the first four pictures of the render are each held for two film frames
  (83 ms), so the picture arrives with the texture of the drawings, then runs free.
- **The title lands in the same frame**: `visibility`, not opacity, switched by the
  landing class; oversized and in the flat accent for two film frames (`step-end`), then
  its own colour and a short settle.
- Optional: **letterbox bars** that close during the wind-up and open in one cut on the
  landing.

### 6. Make it safe

This effect is a flash by construction, and flashing content can trigger seizures. Treat
the limits as part of the design, not as a review step. `references/safety-and-checks.md`
has the definitions and the fixes.

- **The whole frame flashes once**: one rise, one fall, bright for 0.2 s or less.
- **No spot sees more than three flashes in any one second**, the wind-up included. A
  flash is brightness going up and coming back down. Where the subject stands, the six
  drawings alone are three (white burst, ink blot, paper, ink body, paint), so nothing
  else may flicker there in that second: no streaks, no collapsing ring, no pulse
  before the hit, no trembling picture, nothing blinking after the landing. The first
  build broke this with a swirl in its wind-up and nobody saw it until it was measured
  from the trigger.
- **Saturated red is measured in linear light.** An orange accent such as `#ff7a1a`
  counts as saturated red there (0.83; the limit is 0.8). Print large flat fields a shade
  lighter (`#ff8a3a`, 0.77); thin lines and text can keep the true accent.
- **`prefers-reduced-motion: reduce` skips the whole cut** and shows the end state. A
  smaller version of a flash is still a flash.
- **Never loop it**, and keep two runs more than a second apart.

### 7. Check every frame

```bash
python3 <this-skill>/scripts/verify.py http://localhost:8000/ OUT --trigger "click:.go"
```

One command: a real-time smoke test, every frame at 60 fps, the same on a 20 fps device
and a 144 Hz display, a portrait capture, reduced motion. It writes contact sheets, the
list of pictures with their holds, the flash analysis from the idle page to the end
with a map of where the frame flickers, the time the picture takes to settle, and two
lists: problems (wrong) and warnings (inside the limits, short of the targets). Use
`--quick` while iterating.

Then **look at the sheets**. The numbers cannot tell a confident drawing from a mess.
Done means: no problems; the pictures and holds match the cut list at 60 fps; the same
pictures are all there at 20 fps; flash verdict PASS with one full-frame flash on
desktop and phone shapes and no red clump on the subject in `flash_map.png`; reduced
motion shows no flash; and every drawing reads at a glance on the sheet.

### 8. Show it, and say what you know

Send the user the contact sheet of the cut (`sheet_impact.png`): it is the storyboard,
and people react to it immediately. Send it early, before polishing, so the direction can
change cheaply. For anything about rhythm (a longer pause, a different hold) send a
film as well: `scripts/film.py` plays a capture back at real speed, or two captures
side by side.

Report what was measured and what was not. Frame-by-frame captures from a software
renderer prove which pictures are shown and for how long. They do not prove how it feels
in motion on a real GPU at 60 or 120 Hz, or on a phone. Say so, and ask the user to
watch it once. If anything is over a flash limit or close to it, say that first, with
its size and what the fix would change.

## Numbers that worked

| what | value |
| --- | --- |
| hold of one drawing | 50, 67 or 83 ms (3, 4, 5 frames at 60 Hz); never under 42 ms |
| darkness before the first drawing | 130 to 170 ms |
| a busy wind-up ends | 0.55 s or more before the hit; one dying ember fills the gap |
| drawings per cluster | three; two clusters at most |
| hit to landing | 0.40 to 0.45 s |
| bright ground in one stretch | 0.15 to 0.2 s |
| flashes at one spot in one second | 3 at most; the cut spends 3 on the subject, so the wind-up gets 0 there |
| story clock cap | 1/24 s per rendered frame |
| on twos after the landing | 4 pictures of 83 ms |
| recoil | 6 to 8% closer, `exp(-9t) * cos(14t)` |
| exposure on the landing frame | +30%, time constant 0.09 s |
| shake | 1.2% of the frame, `exp(-7t)`, full on the first frame |
| title | scale 1.12 in the accent for 80 ms, 1.05, then 1.0 within 0.5 s |
| the picture is at rest | about 1 s after the hit |

## What goes wrong

- **Fading.** Any opacity ramp, cross-fade or eased scale turns the cut back into the
  soft appearance it was meant to replace. If something must change, change it in steps.
- **Counting rendered frames**, or using the wall clock: drawings vanish on slow devices
  and after a stall. Use the capped story clock.
- **A blank white frame** as "the flash". It is the weakest picture and the largest
  luminance swing. Draw something on it or cut it.
- **Drawings that do not match the render.** A hand-placed circle where the subject will
  be never lines up. Make the subject drawings from the render.
- **The render arriving at a different size** than the drawings, or growing after the
  cut. The expansion is the cut itself.
- **Title and navigation fading in afterwards.** The text is part of the landing frame.
- **Trusting the eye or a single screenshot.** Capture every frame; read the sheet.
- **Measuring colour in bytes.** Saturated red hides there. `flash.py` uses linear light.
- **A busy wind-up.** Streaks, a contracting ring, a tremble or a flicker before the
  hit are flashes at every spot they cross, in the same second as the cut. Measure from
  the idle page, not from the hit.

## Files

- `assets/demo/index.html`: the reference implementation, one file, runnable. Copy the
  brushes (`wedges`, `star`, `blot`, `tone`, `contour`), `drawing()`, the cut list and
  the scheduler from here.
- `references/design.md`: read when writing a cut list or when a cut looks weak: what
  each drawing is for, polarity, rhythm, continuity, composition, the landing, smaller
  and larger versions, and what a review panel said about the first build.
- `references/engine.md`: read when porting the technique into a project: the story
  clock, the scheduler, marks, frozen frames, the brushes and how to tune them, the
  landing, robustness (resize, hidden tabs, slow scenes), and other stacks (three.js,
  Canvas 2D, plain CSS).
- `references/safety-and-checks.md`: read before reporting anything as done: the flash
  rules, the flash budget of a spot and how to design inside it, every tool with its
  options and how to read its output, the acceptance list, what software captures
  cannot show, and set-up.
- `references/case-study.md`: the page this was built for (a singularity that detonates
  into a ray-traced black hole): its cut list, its numbers, where its code is, its known
  issues (one of them a flash count over the limit, with a measured fix in
  `references/calmer-windup.patch` that waits for the owner's yes) and the improvements
  a review recommended but nobody built.
- `scripts/`: `verify.py` (everything, one command), `capture.js` (every frame on a
  virtual clock), `sheet.py` (contact sheets), `cadence.py` (pictures and holds),
  `flash.py` (photosensitivity), `settle.py` (time to rest), `film.py` (a real-speed
  film of a capture, or two side by side), `still.js` (frozen frames), `smoke.js`
  (real-time run). Each one documents itself at the top of the file.
