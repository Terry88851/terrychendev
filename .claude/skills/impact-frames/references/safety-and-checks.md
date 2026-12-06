# Safety and checks

The flash rules, how to design inside them, and the tools that check a build. Read this
before reporting an impact cut as done.

Contents: why this needs care / the rule / the budget of a spot / designing inside it /
saturated red / reduced motion and a calm path / set-up / the tools / reading the results /
the acceptance list / what the captures cannot show / what to tell the user /
troubleshooting.

## Why this needs care

An impact cut is flashing content by construction: the whole screen jumps between black
and white several times within half a second. Flashing can trigger seizures in people
with photosensitive epilepsy. Broadcasters dim or ghost exactly this kind of frame before
it goes on air, and the web has the same limit as WCAG success criterion 2.3.1, "Three
flashes or below threshold" (level A).

The limit leaves room for a strong cut. It does not leave room for a careless one, and
the first build of this technique was over it in the middle of the screen without anyone
noticing for a long time (see `case-study.md`). Treat the numbers below as part of the
design from the first sketch, and measure.

## The rule

- **General flash**: a pair of opposing changes in relative luminance of 0.10 or more
  (10% of white), where the darker of the two states is below 0.80. Up and back down is
  one flash; so is down and back up.
- **Red flash**: a pair of opposing transitions involving a saturated red (see below).
- **The limit**: no more than three general flashes and no more than three red flashes
  within any one second.
- **Unless the flashing area is small**: no more than 25% of any 10 degree field of
  view. WCAG's estimate of that field is a block of 341 x 256 px on a 1024 x 768 screen:
  a third of the screen each way. So a quarter of a ninth of the screen, about 3%, may
  flicker in one clump on a laptop. A page that fills a 27 inch monitor is larger in the
  eye: there the field is about a fifth of the width by a quarter of the height, and the
  clump may be about 1.3% of the frame. On a phone the field is most of the width.

Relative luminance is computed from linear light (sRGB decoded), as
`0.2126 R + 0.7152 G + 0.0722 B`. A mid grey of `#808080` is 0.22, not 0.5.

**How it is counted here.** `flash.py` counts for every spot of the frame (a cell of
about a hundredth of the long side) how many flashes that spot sees in its worst second,
and then asks how much of a 10 degree field is made of spots above three. That is the
strict reading. Analysers used in broadcasting count a flash only when the area that
changes together is large enough (a quarter of the screen in the broadcast rule), so a
thin bright streak that travels across the picture does not register with them, and with
this tool it does. Design to the strict reading: a cut that passes it passes however the
rule is read and whatever the size of the screen.

When a count is over, find out which kind it is before deciding how much it matters:
run `flash.py` again with `--cell` set to a sixteenth of the frame width. If a field is
still over a quarter, an area is flashing, and that is the case the rule was written
for. If the count disappears with cells two to four times larger, it is thin detail
(streaks, a trembling line): smaller in the eye, and still worth calming. Report which.

## The budget of a spot

Three flashes in one second is six or seven changes of brightness. Count what a spot
where the subject will stand goes through in the full six-drawing cut:

```
 darkness | H2 white burst | H3 ink blot | S1 paper | S2 ink body | S3 paint | render
          up               down          up         down          up         (down)
```

That is three flashes: the whole budget, spent by the cut alone. The demo measures
exactly that: about 7% of the frame (the body of the subject) is at three, and half a
percent is above it, in slivers. It passes, with nothing to spare where the subject is.

Two consequences:

1. **Whatever else changes brightness at that place in the same second is over the
   limit.** The second around the hit includes the wind-up before it and the first
   moments of the landing after it.
2. **Plan the polarity per spot, not only for the whole frame.** "One rise, one fall"
   for the frame mean keeps the full-frame count at one. The spot count is decided by
   how often figure and ground swap at one place.

## Designing inside it

- **Keep the wind-up calm.** In the last second before the landing, no spot in the area
  of the blast may get brighter and darker again. A light that shrinks and dims is fine
  (every spot only falls). Moving bright streaks, a ring that contracts through a dark
  middle, a pulse, a flicker are not: each pass is a flash at every spot it crosses. The
  first build had a swirl of bright streaks collapsing in the 0.4 s before the hit; it
  put a fourth, fifth and sixth flash on a tenth of the frame, right where the cut
  already spends three.
- **No tremble.** Shaking the whole picture a few pixels at 8 Hz, to show something is
  unstable, makes every thin bright line a flash eight times a second for as long as it
  lasts. Shake after the landing (it decays within a few pictures), not before the hit;
  for instability before it, move slowly or change the shape.
- **Look at the idle page too.** Whatever runs before the trigger runs for as long as
  the visitor waits. Capture three seconds of it (`--trigger none`, and again scrolled
  to wherever it is liveliest) and run `flash.py` on that.
- **If the wind-up has to be busy, pay for it.** Either hold the darkness until the
  busy part is more than a second ahead of the landing (about 0.55 s of black instead of
  0.15: a real pause), or take one swap out of the cut where the two overlap: let the
  body of the subject keep its polarity across two consecutive drawings. Check the
  result with `flash.py --map-png`; an experiment that left the body as paper in S2 and
  inked only the hottest part merely moved the threes from the body to the core.
- **One rise and one fall for the whole frame.** See "Polarity" in `design.md`. A bright
  plateau of 0.15 to 0.2 s.
- **Every bright picture is a drawing.** A blank white frame is the largest swing there
  is and carries nothing.
- **Nothing pulses after the landing.** The exposure pop and the title's first state
  happen on the landing frame and only decay. No second flare, no blinking prompt, for
  at least a second.
- **Lines keep their places.** A speed line that is white, then gone, then white again
  in three consecutive drawings is a flash at that place. Same bins, same seed.
- **Never loop it, and guard replays.** If the sequence can be started again, the
  wind-up has to keep two runs more than a second apart.
- **Less area is less risk.** Letterbox bars, a subject off-centre, a burst that covers
  a quarter of the frame height instead of half.
- **Check the phone shape.** The same drawing covers far more of a portrait frame.

## Saturated red

A pixel is a saturated red when `R / (R + G + B) >= 0.8`, with R, G and B in **linear
light**. The two working definitions of a red transition add one condition each: WCAG
2.0 and 2.1 ask that `(R - G - B) * 320` changes by more than 20, WCAG 2.2 that the two
states are more than 0.2 apart in the CIE 1976 u'v' diagram. `flash.py` uses the first,
which is the stricter one for oranges.

Oranges are where this bites, because the bytes hide it:

| colour | R/(R+G+B) in bytes | in linear light | saturated red? |
| --- | --- | --- | --- |
| `#ff7a1a` | 0.63 | 0.83 | yes |
| `#ff8a3a` | 0.57 | 0.77 | no |
| `#ff5a00` | 0.74 | 0.91 | yes |
| `#ffa040` | 0.53 | 0.71 | no |

What to do:

- **Large flat fields of the accent are printed a shade lighter**, until the linear
  ratio is under 0.8. Next to ink and paper nobody can tell `#ff8a3a` from `#ff7a1a`.
  Then neither state of any transition is a saturated red, and both definitions are
  met.
- **Thin lines and text may keep the true accent.** The title in `#ff7a1a` for 80 ms
  covers 2 to 3% of the frame.
- **Dim glows count too.** A dark orange haze has the same ratio as a bright one; only
  the `(R - G - B)` condition lets the faintest of it off. A glow that swells and dies
  once in the wind-up is one red flash over a large area: allowed, and the reason not
  to add a second.
- Check a colour before using it:
  `python3 -c "c=[0xff,0x7a,0x1a]; l=[(v/255/12.92 if v/255<=0.04045 else ((v/255+0.055)/1.055)**2.4) for v in c]; print(l[0]/sum(l))"`

## Reduced motion and a calm path

- **`prefers-reduced-motion: reduce` skips the whole sequence**: no wind-up, no
  drawings, no title animation, static grain. The page shows the end state at load. A
  shorter or dimmer cut is still a cut; skip it.
- The page may still fade in once at load. One change of brightness is not a flash.
- **Offer a calm path that does not depend on a system setting** when the page has a
  natural place for it. A "skip intro" control that jumps to the end state should not
  play the flashes on the way; in the first build it did, and reviewers flagged it.
- The fallback without WebGL is the end state as a static picture, with no animation.

`smoke.js` checks that reduced motion reaches the end state without a trigger;
`verify.py` checks that nothing flashes on the way.

## Set-up

The tools need Node with the `playwright` package and its Chromium, and Python 3 with
`numpy` and `pillow`. `film.py` also needs `ffmpeg`.

- In Claude's cloud sessions all of that is already there: `require('playwright')`
  resolves from any directory. Do not install another copy and do not run
  `playwright install`.
- Elsewhere: `npm i -g playwright && npx playwright install chromium`, then run the
  scripts with `NODE_PATH=$(npm root -g)`; `pip install numpy pillow`.
- Serve the page over HTTP (`python3 -m http.server 8000` in its folder); `file://` URLs
  break module loading and some WebGL paths.
- The scripts start Chromium with the software renderer (SwiftShader), so they run on a
  machine with no GPU. `--native-gl` uses the machine's own GPU instead.

**The page has to cooperate in three ways** (see `engine.md`): it sets a class on
`<html>` at the trigger, at the hit and at the landing; its timing uses only
`requestAnimationFrame`, `performance.now()`, `Date.now()`, timers and CSS animations
(the virtual clock replaces exactly these); and it can be started by a click, a key, a
scroll or a line of script.

## The tools

All of them live in `scripts/` and document themselves at the top of the file.

### verify.py: everything, in one command

```bash
python3 scripts/verify.py http://localhost:8000/ OUT --trigger "click:.go"
```

Options: `--trig-class is-windup --hit-class is-hit --landed-class is-landed` (the
page's marks), `--size 480x270`, `--phone 234x506`, `--pre 0.6` (seconds of the idle
page before the trigger), `--after 2.4` (seconds captured past the hit), `--windup 3.0`
(upper bound for the wind-up; only used when the hit never comes), `--quick` (stop
after the 60 fps capture), `--native-gl`.

| step | writes into OUT | checks |
| --- | --- | --- |
| 1 smoke, real time | `smoke.json` | the page loads clean, the three marks come in order, reduced motion lands at once |
| 2 every frame at 60 fps | `live60/`, `sheet_impact.png`, `sheet_after.png`, `cadence.json`, `flash.json`, `flash.csv`, `flash_map.png`, `settle.json` | pictures and holds, flashes from the idle page to the end, time to rest |
| 3 a 20 fps device | `slow20/`, `sheet_slow20.png`, `cadence_slow20.json` | every drawing is still there |
| 4 a 144 Hz display | `fast144/`, `cadence_fast144.json` | none dropped, none under a film frame |
| 5 portrait | `phone/`, `sheet_phone.png`, `flash_phone.json`, `flash_map_phone.png` | flashes on a phone shape |
| 6 reduced motion | `reduced/`, `sheet_reduced.png`, `flash_reduced.json` | no flash at all |
| | `summary.json` | everything above, `problems`, `warnings` |

It prints a short JSON brief and exits with 0 when `problems` is empty. A full run takes
a minute and a half for a light scene and three minutes or more for a ray tracer on the
software renderer; `--quick` is for iterating.

- **Problems** are wrong: the sequence does not run, a drawing is skipped on the slow
  device, a picture is shorter than a film frame, a flash limit is broken, reduced
  motion flashes.
- **Warnings** are inside the limits and short of the targets: a small area above three
  flashes, more than one full-frame flash, a bright stretch over 0.25 s.

### capture.js: every frame, on a virtual clock

```bash
node scripts/capture.js --url URL --out DIR --name live --trigger "click:.go" \
     --size 480x270 --fps 60 --pre 0.6 --pre-every 1 --dur 4 --after-hit 2.4
```

Replaces the page's clocks with one that advances by exactly one display frame per
step, so the PNGs are the frames a display at `--fps` would have shown, however slow the
renderer is. Triggers: `click:<css>`, `key:<Key>`, `eval:<js>`, `scroll`, `none`.
`--fps 20` simulates a slow device, `--fps 144` a fast display. `--reduced` emulates
reduced motion. `--from/--to/--every` thin the capture; `--pre-every 1` also captures
the idle page before the trigger (the flash check wants it). `--trigger none --dur 3`
captures the idle page alone. It writes `DIR/NAME.json`,
the manifest every other tool reads: per frame the time after the trigger (`tTrig`) and
after the hit (`tHit`), and the classes on `<html>`. A page without a hit class can be
given `--hit-at SECONDS`.

Sizes: 480x270 is enough to read every drawing and keeps a heavy scene affordable. Use
a larger size for a sheet meant for the user, never for the whole verification.

### sheet.py: contact sheets

```bash
python3 scripts/sheet.py DIR/live.json --out sheet.png --from-h -0.15 --to-h 0.65 --cols 8 --tile 240
python3 scripts/sheet.py --images a.png b.png --labels "before" "after" --out pair.png
```

Tiles are labelled `f67 H+0.117`: the display frame and the seconds after the hit. This
is the only way to see a 50 ms picture. Read it left to right like a storyboard.

### cadence.py: the cut list as it was shown

```bash
python3 scripts/cadence.py DIR/live.json --quiet
```

Lists every picture between two cuts: when it came on (`at`), how long it stayed
(`holdMs`), how bright it is, and whether it stood still (`held`: a drawing) or moved
(`moving`: the render; `stepMs` shows the 83 ms steps of a picture on twos). Summary:
`cuts`, `heldPictures`, `shortestHoldMs`. `--region x0,y0,x1,y1` leaves out page text
that animates on its own. Compare `at` and `holdMs` with the cut list, line by line.

### flash.py: photosensitivity

```bash
python3 scripts/flash.py DIR/live.json --to-h 2.4 --map --map-png map.png
```

Needs every frame of the window, from the idle page before the trigger on. Reports:

- `fullFrame.transitions`: each rise and fall of the frame mean, with time and levels;
  `maxFlashesPerSecond`. Target 1, limit 3.
- `brightPlateau.longestSeconds`: time above a mean of 0.4. Target 0.2 s or less.
- `cells`: `worstCellFlashesPerSecond` (the worst spot), `shareOfAreaOver3`,
  `shareOfAreaAt3` (the area that has spent its whole budget).
- `smallArea.fields`: for two screen sizes, the largest share of a 10 degree field made
  of spots above three (`worstShareOver3`, limit 0.25), and the same for red.
- `red`: `redFlashesPerSecond` (worst spot), `shareOfAreaWithARedFlash`,
  `peakShareOfSaturatedRedPixels`.
- `verdict`: PASS when the frame mean flashes at most three times in a second and no
  field has more than a quarter of its area above three general or red flashes.

`--map` prints the worst second of every spot as digits; `--map-png` paints it over the
average picture: yellow is exactly three, red is more, and the outlined boxes are the
worst fields. Look at it whenever anything is yellow near the subject. `--field 0.33x0.33`
checks one field size; `--from-h -0.15` restricts the window to the cut (useful to see
what the wind-up adds: run it both ways); `--cell 30` counts in larger blocks (to tell
an area that flashes from thin detail that flickers). A capture without a hit mark (the
idle page) is read on its own clock, with `--from-t` and `--to-t`.

### settle.py: time to rest

```bash
python3 scripts/settle.py DIR/live.json --quiet
```

`tSettled` is the time after the hit from which the frame stays at its final state. A
cut that lands is at rest within about a second; a picture that eases in takes three or
more. The capture has to run at least two seconds past the hit.

### film.py: the cut at real speed

```bash
python3 scripts/film.py DIR/live.json --out cut.mp4
python3 scripts/film.py before/live.json after/live.json --out pair.mp4 --labels "now" "calmer"
python3 scripts/film.py DIR/live.json --out slow.mp4 --align hit --from -0.3 --to 0.8 --slow 4
```

Plays the captured frames back at the rate they were captured for, as an MP4. This is
the only way to show rhythm from a machine that cannot render at speed, and with two
captures side by side on one clock (`--align trig` or `hit`) it is the way to show a
change of timing: a longer pause, a shorter hold. Each film carries its own clock
underneath. Needs `ffmpeg` and every frame of the window. The film holds the flashes
of the cut at full speed; `--slow 4` is the version to study, and the one to send to
someone who should not watch the real thing.

### still.js: one frame at full size

```bash
node scripts/still.js --url URL --out DIR --size 1440x810 --shots "pen=t=0.21,landing=t=0.401,rest=t=9"
```

Loads `URL?<query>` for every shot. Needs the frozen-frame parameter (`engine.md`). For
tuning a drawing, for phone and desktop shapes, and for pictures to show the user.

### smoke.js: the real clock

```bash
node scripts/smoke.js --url URL --trigger "click:.go" --expect is-windup,is-hit,is-landed
```

The virtual clock cannot notice a sequence that depends on real time in a way it hides.
This runs the page untouched in a tiny viewport: loads clean, marks in order, reduced
motion lands without a trigger.

## Reading the results

What a healthy run looks like (the bundled demo, 480x270):

```
pictures60   H+0.000 50 ms held | H+0.050 67 | H+0.117 83 | H+0.200 67 | H+0.267 50 | H+0.317 83
             H+0.400 83 ms held (the landing, first picture on twos), then moving
flash        PASS, 1 full-frame flash, bright 0.15 s, worst spot 4, 0.5% of the frame above 3,
             6.8% at 3, worst field 4.5% (limit 25%), red: worst spot 1
phone        PASS, 1 full-frame flash, worst field 3.4%
tSettled     0.57 s
problems     none; warnings: the 0.5%
```

- **A drawing is missing at 60 fps.** Its hold is shorter than a frame, or two
  consecutive drawings are too alike for `--cut 0.03`. Look at the sheet.
- **Holds are off by one frame.** Cut times are not whole sixtieths, or the clock is not
  read `LEAD` ahead (`engine.md`).
- **A drawing is missing at 20 fps.** Something is scheduled on the wall clock or by
  counting frames.
- **Two full-frame flashes.** There is a dark picture between two bright ones (or the
  reverse). Reorder the grounds.
- **A field over 25%.** Open `flash_map.png`. Red around the subject: run `flash.py`
  again with `--from-h -0.15`. If the red goes away, the wind-up is adding flashes
  (calm it); if it stays, figure and ground swap too often in the cut (remove a swap).
  Red along thin wedges: speed lines changing places between drawings. Then run it with
  `--cell` at a sixteenth of the frame width: still over means an area is flashing,
  clean means thin detail.
- **Red flashes.** Print the large accent fields lighter.
- **`tSettled` over about 1.2 s.** Something still moves or fades after the landing: a
  camera drift that starts at once, a title that eases in, bloom that settles.
- **Reduced motion "still flashes".** The calm path plays part of the sequence.

## The acceptance list

Done means all of these, on the final code:

- [ ] `verify.py` in full: no problems
- [ ] Pictures and holds at 60 fps match the cut list; no hold under 42 ms
- [ ] The same held pictures at 20 fps and at 144 fps
- [ ] Desktop and phone: verdict PASS, one full-frame flash, bright stretch 0.25 s or
      less, no field over 25%; warnings read and either fixed or reported
- [ ] `flash_map.png` looked at: no red clump on the subject
- [ ] Reduced motion: no flash; the end state at load
- [ ] `tSettled` about a second
- [ ] Every sheet looked at: each drawing reads at a glance, the subject is in the same
      place and size in its three drawings and in the render, text is readable in the
      landing frame
- [ ] Frozen frames at a real desktop size and a real phone size looked at
- [ ] The user has been sent the sheet and told what was and was not measured

## What the captures cannot show

- **Motion.** A sheet proves which pictures were shown and for how long. It does not
  show how the cut feels at speed; rhythm is judged by a person watching. `film.py`
  gets close (true pictures, true timing, a video player instead of the page) and is
  worth sending with the sheet. It is still not the page on their screen.
- **A real GPU and a real display.** Timing on the virtual clock is exact by
  construction. On hardware, frame pacing, a stall while a shader compiles, the
  adaptive resolution and a 120 Hz panel all add their own behaviour. The story clock
  is built to survive them; that it does is an argument, and `smoke.js` only shows that
  the sequence completes.
- **Colour and brightness as displayed.** HDR panels, wide gamut, a phone at full
  brightness in a dark room. The luminance figures assume sRGB.
- **Medical safety.** A PASS means the capture is inside a published guideline as this
  tool reads it. It is evidence, not a clearance.

## What to tell the user

Say plainly: what was measured (pictures, holds, flash counts, on a software renderer
and a virtual clock), what the result was, and what was not measured (how it feels in
motion on their hardware). Ask them to watch it once on a real screen. If anything is
over a limit or close to it, say that first, in plain words, with the size of it and
what the fix would change. Do not report "passes" for a cut that passes only when the
wind-up is left out of the measurement.

## Troubleshooting

- **`page.click()` hangs under the virtual clock.** Playwright's click waits for
  animation frames, and those only come when the script steps the clock. The tools
  click through the DOM (`el.click()`); do the same in any new script.
- **`Cannot find module 'playwright'`.** Set `NODE_PATH` to the folder that holds it.
- **The capture is very slow.** A heavy scene on the software renderer takes seconds
  per frame. Keep 480x270, use `--quick`, capture a shorter `--after`, and never run two
  captures at once: they starve each other and the smoke test times out.
- **No hit mark.** The page never set the hit class, or it has another name: pass
  `--hit-class`, or `--hit-at`.
- **The first frames of a capture are black.** The page fades in at load; raise `--pre`.
- **A sheet shows the title in the wrong state.** CSS animations ride the virtual clock
  from the moment they start; in frozen-frame mode the page has to set them itself
  (`engine.md`, "Frozen frames").
- **Console errors fail the capture.** That is intended: a shader that failed to
  compile on the software renderer usually fails on some real GPU too.
- **Grain makes `cadence.py` see motion in a held drawing.** Hold the grain with the
  drawing (`engine.md`, "Grain"), or raise `--move`.
