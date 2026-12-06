# Building it

The engine behind an impact cut: clock, scheduler, drawings, landing. Read this when
porting the technique into a project. All code is taken from `assets/demo/index.html`,
which runs; when this file and the demo disagree, the demo is right.

Contents: architecture / the story clock / the cut list / the scheduler and the hit-stop /
marks / frozen frames / the last pass / the brushes / the six drawings / tuning / the
landing / grain / robustness / other stacks / checklist.

## Architecture

```
 scene pass(es)  ->  scene target (a texture)  ->  last pass  ->  screen
 whatever the page                                 uCut == 0 : film(): the graded render
 really renders                                    uCut  > 0 : drawing(): an impact frame
```

Two decisions carry everything:

1. **The drawings live in the last pass**, after bloom and before nothing. They replace
   the graded picture instead of being laid over it, so none of the page's grading
   (exposure, glow, tone curve) softens them.
2. **The last pass runs every frame, the scene pass only when its picture changes.**
   While the scene target is held, the last pass can show several different drawings of
   it. That is the hit-stop, and it is also why the drawings cost almost nothing.

If the project already renders to a texture and finishes with a full-screen pass (any
post-processing pipeline does), adding impact frames is one integer uniform, one
function and a scheduler. If it draws straight to the screen, add a render target first.

## The story clock

```js
const MAX_STEP = 1 / 24;                 // one film frame
let story = null;                        // seconds since the trigger; null = idle

// in the frame loop
const rawDt = (now - last) / 1000;
last = now;
if (story !== null) story += Math.min(Math.max(rawDt, 0), MAX_STEP);
```

Never schedule the cut on the wall clock (`performance.now() - startTime`) and never by
counting rendered frames.

- The wall clock runs on while the page stalls. A shader compile, a garbage collection
  or a slow GPU takes 120 ms, and a drawing that was due for 50 ms of that never exists.
- Frame counts mean different times on different displays (5 frames is 83 ms at 60 Hz
  and 35 ms at 144 Hz), and a slow device shows too few.

The capped clock advances by at most one film frame per rendered frame. As long as
**every hold is longer than the cap**, no drawing can fall between two frames: at 20 fps
the cut simply plays about 20% slower, with every picture in it. The floor
(`Math.max(rawDt, 0)`) is for timestamps that go backwards after a tab switch.

Everything after the trigger hangs off this clock: the drawings, the landing, the marks,
the letterbox, the camera. Idle motion before the trigger and grain can stay on the wall
clock.

## The cut list

```js
const F = 1 / 60;                        // written in sixtieths of a second
const LEAD = F / 4;
const TWOS = 5 * F;                      // two film frames
const CUT = {
  windup: 36 * F,                        // trigger -> hit: 0.60 s, its last quarter is darkness
  blast:  [0, 3 * F, 7 * F],             // H1 50 ms, H2 67 ms, H3 83 ms
  reveal: [12 * F, 16 * F, 19 * F],      // S1 67 ms, S2 50 ms, S3 83 ms
  land:   24 * F,                        // 0.40 s
  twos:   4
};
const beat = (list, h) => { let i = 0; while (i + 1 < list.length && h >= list[i + 1]) i++; return i; };

const h = story - CUT.windup + LEAD;     // seconds after the hit
```

These are times in seconds. Writing them as multiples of 1/60 and reading the clock a
quarter of a 60 Hz frame ahead (`LEAD`) is about rounding:

- After the trigger the story clock sits on whole multiples of the display's frame time
  (it starts at 0 and adds one frame time per frame). A cut time that is also a multiple
  of 1/60, compared with `>=`, is then decided by floating-point noise: the same drawing
  gets three frames on one run and four on the next.
- A cut time like 0.117 (rounded up from 7/60) is always missed by one frame at 60 Hz.
- With whole sixtieths and the lead, every hold is exactly a whole number of frames at
  60 Hz and at 120 Hz, with a quarter or half a frame of margin on each side, on every
  run. At other refresh rates a hold is off by at most one of that display's frames.

`cadence.py` shows this directly: at 60 fps the demo plays 50, 67, 83, 67, 50, 83 ms.

## The scheduler and the hit-stop

One block of the frame loop answers two questions: what is on screen (`cut`: 0 = the
render, 1 to 6 = a drawing), and which picture does the scene target have to hold for it
(`kind`, `at`)?

```js
let cut = 0, kind = 'intro', at = t;                    // t = wall time: the idle page moves freely
if (h !== null && h >= CUT.land) {
  // the render. Its first pictures move on twos: each is held for two film frames.
  const n = Math.floor((h - CUT.land) / TWOS);
  kind = 'subject'; at = n < CUT.twos ? CUT.land + n * TWOS : h;
} else if (h !== null && h >= 0) {
  // the drawings: the subject as it is going to land, rendered once and held
  kind = 'subject'; at = CUT.land;
  cut = h >= CUT.reveal[0] ? 4 + beat(CUT.reveal, h) : 1 + beat(CUT.blast, h);
}
if (kind !== held.kind || at !== held.at) {             // only when the picture changes
  drawScene(kind, at, ...);
  held = { kind, at };
}
```

- **`at` is the time of the picture, not of the frame.** The scene is drawn as a pure
  function of `at`. During the drawings `at` is constant (`CUT.land`): one render, held.
  After the landing `at` moves in steps of `TWOS` for a few pictures, then follows `h`.
- **Render the subject under a dark frame.** The drawings of the hit do not look at the
  scene, so the subject is rendered at the first of them (which is black) and not at the
  first drawing that needs it (which is bright). If that render is slow, the stall
  stretches a black frame. A ray tracer or a large scene should also be warmed up at
  load on a few pixels, so its shader is compiled before the cut.
- **After a resize the held picture is gone** with the old render target: invalidate
  `held` so it is drawn again. Otherwise the drawings are made from an empty texture.

## Marks

```js
function mark(h) {
  if (h >= 0 && !hit)           { hit = true;    root.classList.add('is-hit'); }
  if (h >= CUT.land && !landed) { landed = true; root.classList.add('is-landed'); }
}
```

Three classes on `<html>`, set from the frame loop on the story clock, in the same frame
as the picture they belong to: `is-windup` at the trigger, `is-hit` at the hit,
`is-landed` at the landing. (Any names work; the tools take them as options.)

- CSS hangs off them: the title is `visibility: hidden` until `.is-landed`. Because the
  class is set in the frame that draws the landing, text and picture arrive together.
  A `setTimeout` for the same moment would drift against a capped clock.
- The tools time everything against them: `capture.js` reports each frame as seconds
  after the hit.
- Never show the title by starting a fade at the trigger and hoping it lines up.

## Frozen frames

```js
const frozen = query.has('t') ? parseFloat(query.get('t')) : null;   // ?t=0.23
...
const h = frozen !== null ? frozen : story - CUT.windup + LEAD;
```

With `?t=`, the page renders one frame for that story time and does not animate. This
only works if the frame is a pure function of the story time, which the scheduler above
guarantees. In that mode also set the marks for that time at load and freeze the CSS
animations at the matching moment:

```js
mark(frozen);
requestAnimationFrame(() => document.getAnimations().forEach((a) => {
  a.pause();
  a.currentTime = Math.max(0, frozen - CUT.land) * 1000;
}));
```

Use frozen frames to tune a drawing at full size, to look at phone and desktop shapes,
and to compare two builds picture by picture (`scripts/still.js`). They do not replace a
live capture: the live path is what users get.

## The last pass

```glsl
uniform int uCut;        // 0 = the render, 1-3 = drawings of the hit, 4-6 = drawings of the subject

void main(){
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);    // short side of the frame = 1
  vec3 c = uCut == 0 ? film((vUv - 0.5) * uPunch + 0.5 + uShake) : drawing(p);
  // grain, then the letterbox: both go over drawings and render alike
  ...
}
```

- `uCut` is an **integer**. There is no mix factor anywhere near it, so nothing can
  fade, whatever a later edit does to the timing.
- `drawing()` returns display colours directly. It skips exposure, vignette, bloom and
  the tone curve. A drawing that went through the grade would come out grey and soft.
- Grain and the letterbox are applied after the switch, so the drawings sit in the same
  frame and on the same stock as the render.
- Coordinates: `p` is centred, with the short side of the frame as 1, so shapes keep
  their proportions at every aspect ratio. `f = p - uFocus` is the same, measured from
  the subject.

## The brushes

Five small functions make every drawing. All of them return a coverage from 0 to 1 that
is used as `col = mix(col, INK, coverage)`.

```glsl
float wedges(vec2 p, float bins, float seed, float keep, float tip, float fat)
```
Speed lines. The circle around the origin is cut into `bins` angular slots; a hash
decides which get a line (`keep` = the share that do). Each line is a wedge whose tip
points at the origin and starts at a random distance around `tip`, widening to `fat`
(in bins) at the edge of the frame, with a frayed edge (noise along its length: a dry
brush). Width is anti-aliased to one pixel. Useful ranges: 20 to 60 bins, keep 0.35 to
0.6, tip 0.2 to 0.5, fat 0.3 to 0.7. The same `bins` and `seed` give the same lines:
change only `tip` and `fat` between two drawings of a cluster.

```glsl
float star(vec2 p, float bins, float seed, float r, float spike)
```
A spiky radius: how far a burst reaches in the direction of `p`. Take the `max` of two
with different `bins` for an irregular outline, and feed the result to `blot`.

```glsl
float blot(vec2 p, float R)
```
Ink inside the radius `R`, with a brush edge (the distance is multiplied by a little
noise) instead of a clean circle. `blot(f, star(...))` is a burst;
`blot(f, R * 1.2)` in the accent under `blot(f, R * 0.78)` in paper is a burst with a
skin.

```glsl
float tone(vec2 p, float rough)
```
The rendered picture as a number: its luminance at `p`, multiplied by a noise that makes
any threshold applied to it wander. `rough = 1` is a dry brush (ragged fills),
`rough = 0.25` a pen. `step(LEVEL, tone(p, 1.0))` is a filled shape with a painted edge.
If the scene target is HDR, multiply by the exposure first so the levels mean the same
as on screen.

```glsl
float contour(float t0, vec2 p, float wd, float lv)
```
A pen line where the tone crosses the level `lv`: it compares `step(lv, tone)` at `p`
with four neighbours `wd` away and returns 1 where they differ. `wd` is half the line
width (about 2 pixels, never under 0.005 of the short side).

Hatching is one line: `step(0.62, fract((p.x + p.y) * 46.0 + 0.6 * vn2(p * 9.0)))`,
masked by `step(HOT, tone)`.

## The six drawings

Two tone levels cut the render into three zones: nothing, the body (above `SHAPE`) and
the hottest part (above `HOT`).

```glsl
if (uCut == 1) {            // H1 spark: ink ground, paper lines, a small paper star
  col = INK;
  col = mix(col, PAPER, wedges(f, 56.0, 1.0, 0.5, 0.2, 0.42));
  col = mix(col, PAPER, blot(f, max(star(f, 8.0, 1.0, 0.03, 6.0), star(f, 13.0, 2.0, 0.026, 3.0))));
} else if (uCut == 2) {     // H2 burst: the same lines pulled back, an accent skin, a paper core
  col = INK;
  col = mix(col, PAPER, wedges(f, 56.0, 1.0, 0.5, 0.45, 0.42));
  float R = max(star(f, 13.0, 7.0, 0.25, 1.5), star(f, 19.0, 8.0, 0.22, 1.2));
  col = mix(col, ACCENT, blot(f, R * 1.2));
  col = mix(col, PAPER, blot(f, R * 0.78));
} else if (uCut == 3) {     // H3 the negative: paper ground, an ink blot, one paper spark
  ...
} else if (uCut == 4) {     // S1 pen: paper ground, contours at both levels, hatching in the hot zone
  float t0 = tone(p, 0.25);
  float e = max(contour(t0, p, wd, SHAPE), contour(t0, p, wd, HOT));
  col = PAPER;
  col = mix(col, INK, wedges(f, 43.0, 14.0, 0.55, 0.40, 0.3));
  col = mix(col, PAPER, step(SHAPE, t0));              // the speed lines stop at the drawing
  col = mix(col, INK, hatch * step(HOT, t0));
  col = mix(col, INK, e);
} else if (uCut == 5) {     // S2 inked: accent ground, the body in ink, the hot zone left as paper
  float l = tone(p, 1.0);
  col = ACCENT;
  col = mix(col, INK, wedges(f, 43.0, 14.0, 0.55, 0.40, 0.6));    // the same lines, fatter
  col = mix(col, INK, smoothstep(SHAPE, SHAPE * 1.2, l));
  col = mix(col, PAPER, smoothstep(HOT * 0.92, HOT * 1.08, l));
} else {                    // S3 painted: ink ground, the body in the accent, the hot zone in paper
  ...
}
```

The inks:

```glsl
const vec3 INK    = vec3(0.010, 0.008, 0.007);   // the page's background
const vec3 PAPER  = vec3(0.957, 0.929, 0.902);   // the page's text colour
const vec3 ACCENT = vec3(1.0, 0.541, 0.227);     // the page's accent, a shade lighter if it is an orange or a red
```

Take ink and paper from the page so the drawings belong to it. For the accent see
"Saturated red" in `safety-and-checks.md` before using a red or an orange as it is.

## Tuning

Work on frozen frames at a real size (`still.js --size 1440x810` and `--size 390x844`).

- **`SHAPE` and `HOT`** decide whether the subject reads. Too low and glow and haze
  become part of the body; too high and the body breaks into islands. Start with `SHAPE`
  just above the level of the glow around the subject and `HOT` at about half of the
  brightest value, and look at S1: the outer line should be one closed shape.
- **If the scene changes** (framing, exposure, a different subject), the levels have to
  be found again. They belong to the picture.
- **Line counts**: fewer, fatter lines on bright grounds (they are the dark part and
  carry weight), more and thinner ones on black.
- **Edges of the frame**: lines are widest there. If a single wedge reads as a blob in a
  corner, lower `fat` or change the seed.
- The render at the landing must not look washed out next to the drawings: check that
  blacks are black and the brightest part clips.

## The landing

All of it is driven by `ta`, the seconds since the landing **as the picture on screen
knows it** (`at - CUT.land`), not by the time of the frame. While a picture is held on
twos, its recoil, exposure and shake hold with it; if they ran on the frame's time, a
held picture would wobble and the twos would not read.

```js
const ta = cut === 0 && kind === 'subject' ? at - CUT.land : -1;

// in the scene: the subject a little too close, one small rebound, then rest
const recoil = Math.exp(-tau * 9) * Math.cos(tau * 14);          // tau = max(0, at - CUT.land)
zoom = restingZoom * (1 + 0.08 * recoil);                        // or camera distance * (1 - 0.06 * recoil), a little roll

// in the last pass
uExposure = 1 + 0.3 * Math.exp(-ta / 0.09);                      // the landing frame burns
uKick     = Math.exp(-ta * 6);                                   // colour fringes: q * 0.006 * uKick
const sh  = 0.012 * Math.exp(-ta * 7);
uShake    = [sh * Math.cos(ta * 26), sh * Math.sin(ta * 19 + 1)]; // full amplitude at ta = 0
uPunch    = 1 - 2 * sh;                                          // zoom in by the shake, so no edge shows
```

Letterbox, if used: at most an eighth of the height per bar, only on frames wider than
the bars leave room for; closing with a smoothstep over the first half of the wind-up,
and `0` from the landing on, in one cut.

The title:

```css
.title { visibility: hidden; transform-origin: 0 100%; }
.is-landed .title { visibility: visible; animation: slam 0.5s cubic-bezier(0.2, 0.7, 0.2, 1) both; }
@keyframes slam {
  0%   { color: var(--accent); transform: scale(1.12); animation-timing-function: step-end; }
  16%  { color: var(--text);   transform: scale(1.05); }
  100% { color: var(--text);   transform: none; }
}
@media (prefers-reduced-motion: reduce) { .is-landed .title { animation: none; } }
```

`step-end` on the first keyframe holds the oversized accent state for the first 16%
(80 ms) and then jumps; without it the browser would blend from orange to white.

## Grain

```js
const tick = cut > 0 ? 100 + cut : Math.floor(t * 24);
uSeed = reduce ? 0 : (tick % 64) * 7.31;
```

A drawing keeps one grain pattern for as long as it is held; the render gets a new one
24 times a second, not on every display frame (grain that changes 144 times a second
boils). With reduced motion it is static. Keep the grain strongest in the mid tones and
nearly absent in the blacks (`0.006 + 0.07 * l * (1 - l)`).

## Robustness

- **Hidden tabs.** When a tab is hidden with a frame request pending, that request is
  still alive when the tab returns. Starting a new loop on `visibilitychange` without
  `cancelAnimationFrame(raf)` leaves two loops running, then three. Reset `last` as
  well, so the first `rawDt` is not the whole absence (the cap catches it either way).
- **Resize during the cut.** Rebuild the targets, invalidate the held picture, and let
  the scheduler draw it again. The cut carries on from the same story time.
- **Adaptive resolution.** If the page lowers its render resolution when frames are
  slow, do not let it measure during the drawings (they cost nothing and say nothing
  about the scene), and do not rebuild in the middle of a hold.
- **8-bit targets.** Where float render targets are missing, an 8-bit target with a
  square-root encoding works for the drawings as well; the demo does this. Decode before
  thresholding.
- **No WebGL.** Fall back to the end state: set all three marks at once and show a
  static picture. Do not play the title animation in the fallback.
- **Reduced motion.** `matchMedia('(prefers-reduced-motion: reduce)')`: jump the story
  to the end at load (or at the trigger), set the marks, no drawings, no title
  animation, static grain. `smoke.js` and `verify.py` check this.
- **Replay.** If the sequence can be triggered again, the wind-up has to be long enough
  that two runs are more than a second apart: one run already spends the three flashes
  a spot may see in a second.

## Other stacks

The cut list, the story clock, the scheduler and the marks are plain JavaScript and stay
the same everywhere. Only the way a drawing gets on screen changes.

- **three.js / a post-processing chain.** Add the drawings as the final full-screen
  pass (a `ShaderPass` after everything else, or fold `drawing()` into the existing
  output pass). To hold the scene, skip the render of the scene into its target on
  frames where the picture has not changed and keep running the final pass. Camera
  recoil is a change of camera distance or field of view for the frame being rendered.
- **Canvas 2D.** Draw into an offscreen canvas and treat it as the scene target. Speed
  lines are filled triangles from the edge of the canvas towards the focus (same hash,
  same angles); a blot is a closed path through `star()` radii. For the drawings of the
  subject, threshold the offscreen canvas once when it is held: read it with
  `getImageData`, write three flat inks into an `ImageData` per drawing, and blit those
  with `putImageData` on their cue. Three images computed once are cheap.
- **Plain DOM or a video.** The true technique needs pixels. A fair approximation: an
  absolutely positioned SVG of speed lines and a blot for the hit, and for the subject a
  snapshot of the element shown with `filter: grayscale(1) contrast(1000%)` (plus
  `invert(1)` for the negative), each switched with `visibility` on the story clock.
  Use `steps()` or `step-end` timing for anything in CSS. This gives negatives and
  silhouettes, not pen drawings; say so if the user expects the full version.
- **Pre-drawn artwork.** If someone supplies real drawings, the engine is the same:
  textures or images on cue, hard cuts, the same holds, the same checks.

## Checklist

- [ ] Cut list written as a table; every picture between hit and landing is a drawing
- [ ] Story clock capped at 1/24 s; every hold longer than that
- [ ] Cut times in whole sixtieths, clock read `LEAD` ahead
- [ ] One scheduler block decides `cut`, `kind`, `at`; scene drawn only when they change
- [ ] Held picture invalidated on resize
- [ ] Subject rendered under a dark frame; shader warmed up at load
- [ ] `uCut` is an integer; no mix or opacity anywhere in the cut
- [ ] Drawings of the subject made from its render; levels tuned on frozen frames
- [ ] Speed lines converge on the subject and keep their places within a cluster
- [ ] Landing: final size from the first frame, recoil, exposure, shake at full amplitude, on twos
- [ ] Marks set on the story clock; title on the landing class with `visibility` and `step-end`
- [ ] Wind-up: where the blast will be, every spot only gets darker in the last second
- [ ] Large accent fields are not a saturated red
- [ ] Reduced motion and the no-WebGL fallback show the end state with no cut
- [ ] `?t=` renders any single frame
- [ ] `verify.py` run in full, sheets looked at
