# Designing the cut

How to decide what the drawings are, in which order, and for how long. Read this when
writing a cut list, or when a cut that works technically still looks weak.

Contents: the shape of an impact cut / polarity / rhythm / the drawings of the hit / the
drawings of the subject / continuity between drawings / composition / the landing / the
title / smaller and larger versions / what a review panel said.

## The shape of an impact cut

```
 idle ... wind-up ... darkness | H1  H2  H3 | S1  S2  S3 | landing, on twos ... at rest
                               ^ the hit                  ^ hard cut to the render
          brightness:   ___________/‾‾‾‾‾‾‾‾‾‾‾\___________
```

- **Wind-up.** The thing that is about to go off gathers itself: it shrinks, tightens,
  dims. This is ordinary smooth animation, and it is the only place where easing
  belongs. Keep it to one change per spot: where the blast will be, the picture only
  gets darker during the last second. Streaks that race inward, a ring that closes
  through a dark middle or a flicker read well and cost flashes the cut cannot spare
  (see "Polarity" below).
- **Darkness.** The last 130 to 170 ms before the hit are plain black (or whatever the
  quietest state of the page is). The eye opens up, and the first drawing lands on a
  rested retina. Under about 100 ms the beat does not register and the first frame is
  softer for it.
- **A held breath, when the wind-up is busy.** If the wind-up has streaks, a closing
  ring or anything else that brightens and darkens the middle of the frame, end it more
  than half a second before the hit and fill the gap with one small light that only
  shrinks and fades: the last ember of whatever collapsed. Then the beat of black. The
  ember costs no flashes, the pause turns the hit into an answer, and the busy part no
  longer shares a second with the cut. `case-study.md` has this change measured on a
  real page.
- **The hit** (H1 to H3): drawings of the force.
- **The arrival** (S1 to S3): drawings of the subject, held still underneath.
- **The landing**: the real picture, at rest within about half a second.

Two clusters of three is the full version. It takes about 0.4 s from the hit to the
landing, and it is the upper end of what one moment can carry: more drawings do not hit
harder, they turn the cut into a slide show and spend the flash budget.

## Polarity: plan the brightness first

Give every picture a ground (what most of the frame is) before deciding anything else,
and read the column top to bottom:

| picture | ground | figure |
| --- | --- | --- |
| darkness | black | nothing |
| H1 spark | black | small, paper |
| H2 burst | black | large, paper with an accent skin |
| H3 negative | paper | large, ink |
| S1 pen | paper | lines, ink |
| S2 inked | accent | solid ink, paper core |
| S3 painted | black | accent, paper core |
| landing | black | the render |

The ground goes dark, dark, **bright, bright**, mid, dark. One rise and one fall. That
is what keeps the cut inside the flash limits (a flash is a pair of opposing brightness
changes, so one rise and one fall is exactly one), and it is also what makes it read as
a single blow instead of a strobe.

That count is for the frame as a whole. A single spot is stricter. Where the subject
stands, figure and ground swap with almost every drawing: white burst, ink blot, paper,
ink body, paint. That is three flashes at that spot, which is the limit for any one
second, spent by the cut alone. The demo measures it: about 7% of the frame, the body
of the subject, is at exactly three. So the area of the blast has nothing left for the
wind-up before it or for anything that blinks after it. If a cut needs headroom there,
let the body of the subject keep its polarity across two consecutive drawings, and
measure where the count went (`flash.py --map-png`); the dependable lever is a calm
wind-up.

Two more things this ordering does:

- The **negative** (H3) is the peak. Inverting the polarity at the moment of greatest
  force is the classic impact frame: what was a white burst on black is now a black blot
  on white, and it is bigger again.
- The two clusters **meet on the bright ground**. H3 and S1 are both on paper, so the
  change of subject (from "the blast" to "the thing that came out of it") happens inside
  the bright plateau, with no dark frame between them. A dark frame there would be a
  second flash. If the two clusters cannot be made to meet, bridge them with one more
  drawing on the bright ground, never with a blank one.

## Rhythm

- **Holds: 50, 67 or 83 ms.** These are 3, 4 and 5 frames of a 60 Hz display and 1.2 to
  2 film frames. Never under one film frame (41.7 ms): the scheduler's safety margin
  depends on it (see `engine.md`), and nobody reads a shorter picture anyway.
- **Do not make them all the same length.** An even 67, 67, 67 reads as a machine. Give
  the key drawings the long holds and the in-betweens the short ones. In the demo: spark
  50 (it only has to register), burst 67, negative 83 (the peak), pen 67, inked 50 (a
  transition), painted 83 (the last look before the landing).
- **Whole sixtieths.** A hold of 58 ms is three frames on one run and four on the next.
- **The landing is a cut too.** Count it: it needs the same care as the drawings.

## The drawings of the hit

Three pictures of the same event, each bigger than the last. They are procedural and
need nothing from the scene.

1. **Spark.** Black. One small spiky white shape where the hit is, and speed lines
   rushing in on it from the edges of the frame. Almost all of the frame is still dark:
   this drawing is about direction.
2. **Burst.** Still black. The spark is now a large white-hot blot with a ragged edge
   and a skin in the accent colour. The speed lines are the same ones, pulled back from
   the centre as if blown outward.
3. **The negative.** Paper white. The blast is a blot of ink, larger again, with accent
   in its skin and in a few of the lines, and one small paper spark at its heart.

The growth from 3% to 25% of the frame height and then the inversion is the whole story
of an explosion in 200 ms. If the event is not an explosion (a punch, a slam, a crack),
keep the three steps (contact, peak, negative) and change the shapes.

## The drawings of the subject

Three pictures of the same held render, in the order an illustrator would make them:

1. **Pen.** Paper ground. Contour lines where the render's brightness crosses two
   levels (the outer silhouette and the hottest part), hatching inside the hottest part,
   thin speed lines that stop at the silhouette.
2. **Inked.** The body filled with solid ink, the hottest part left as paper. In the
   demo the ground is the accent colour here, which starts the way down from the bright
   plateau. (The first build kept this one on paper, with the body in the accent; both
   work, the accent ground is the safer of the two for the flash budget.)
3. **Painted.** The positive: black ground, the body in the accent, the hottest part in
   paper. This is one step away from the real picture, so the cut to the render reads as
   the last step of the same progression: line, ink, paint, light.

Why make them from the render instead of drawing the subject by hand in the shader:

- The silhouette is exactly right at every screen size and for every camera position.
- The landing matches. The eye has been shown the shape three times in 200 ms; when the
  render cuts in with the same outline, it reads as that object arriving.
- It costs one render and a few texture reads. The subject is rendered once and held.

Anything can be the subject: a 3D scene, a product shot, a hero image, a headline. It
only has to have a readable silhouette and some brightness structure. If it is flat
(text on a plain ground), the pen drawing is its outline and the other two are fills.

## Continuity between drawings

Every drawing is a hard cut, but not everything in it should change. What changes should
be the statement; the rest should hold still.

- **Speed lines keep their places** within a cluster. Redraw them fatter, or pulled back
  from the centre, with the same seed. Lines that jump to new angles between two frames
  flicker at the edges of the frame, which reads as noise and also adds local flashes
  where nobody wanted any.
- **Ink does not turn back into paper** between two drawings on the same ground. From
  the pen drawing to the next one on paper, add ink, never remove it.
- **The centre of everything is the subject's centre** in every drawing, including the
  hit. The blast happens where the subject will be.
- **The figure grows monotonically** through the hit and is at its final size through
  the arrival.

## Composition

- **Put the subject where it will rest**, and leave the title a quiet corner. On a wide
  screen an off-centre subject (right of centre, title lower left) is stronger than a
  centred one; on a phone, centred and a little smaller.
- **Speed lines converge on the subject** (the `uFocus` uniform), wherever that is.
- **Check a portrait frame.** A drawing that covers a fifth of a desktop frame can cover
  most of a phone. Look at it, and run the flash analysis on it.
- **Letterbox bars** (2.39:1 on wide frames, at most an eighth of the height each) that
  close during the wind-up and open on the landing make the landing bigger than the
  drawings, and take area away from the flash.
- **Text must stay readable against the final picture** at every size: navigation links
  at 4.5:1 or better, the title at 7:1. Bright parts of the subject wander under the
  text at aspect ratios nobody checked; check 16:9, 4:3 and a phone.

## The landing

The drawings are loud and the render is smooth, so the cut to the render is the quietest
cut of the sequence unless something is done about it. In the first build its frame
difference was 0.20 against about 0.5 for the cuts between drawings, and every reviewer
noticed. What gives it weight:

- **Recoil.** The picture lands 6 to 8% too close (or rolled a couple of degrees) and
  springs back with one small rebound in about a third of a second. The subject does not
  travel to its place; it is there and it shudders.
- **Exposure.** The landing frame is about a third brighter and falls back within a
  tenth of a second, so the subject burns while the background stays black.
- **Shake**, at full amplitude on the landing frame. A shake that starts from zero (a
  sine) spends its first, most important frame doing nothing.
- **On twos.** The first four pictures of the render are each held for two film frames.
  It carries the texture of the drawings a little way into the smooth picture, so the
  change of medium is not abrupt in the wrong way. Recoil, exposure and shake follow the
  time of the picture, so they step with it.
- **No fog.** Do not raise bloom or haze on the first frames; contrast is what makes the
  landing frame strong. Keep colour fringing small (half a percent).
- **Then leave it alone.** Lock off any slow camera drift for the first second and ease
  it in afterwards.

## The title

The title belongs to the landing frame. It is hidden (`visibility`, not opacity) until
the landing class appears, and then it is simply there: oversized (1.12) and in the flat
accent colour for about 80 ms, held with `step-end` so it does not blend, then its own
colour at 1.05, settling to 1.0 within half a second. That first state is the title's
own impact frame. Navigation can follow 150 ms later with a short drop; nothing fades in
over a second.

Set `transform-origin` to the corner the title is anchored to, and make sure the
oversized state does not touch the subject or the edge of the screen at small sizes.

## Smaller and larger versions

- **One drawing.** For a small event (a button press, a card flip, a counter hitting a
  number): darkness is not needed; one negative of the element itself for 50 to 67 ms
  with a few speed lines, then the new state with a 5% recoil. Keep it to the element
  and its surroundings, not the full screen.
- **Two drawings.** Negative, then painted, then the landing. The minimum that still has
  a progression.
- **Arrival only.** No explosion: darkness, S1 to S3, landing. Good for a hero image or
  a section that should slam in on scroll.
- **A fast expansion.** If the subject has to be seen to grow (the original request for
  the first build was "make the expanding faster"), do it in steps across the arrival
  drawings and never as a tween: about 78% of the final size in S1, 90% in S2, 102% in
  S3, 108% on the landing frame, then the recoil to 100%. The drawings are thresholded,
  so the held render can simply be magnified about the subject's centre in the last
  pass; no extra render is needed.
- **More than two clusters, or a cut longer than half a second:** do not. Repeat the
  effect somewhere else on the page instead, at least a second later.

## What a review panel said about the first build

Two variants of the first build were made independently and judged by three reviewers
with different lenses (an action-animation director, a cinematographer, a graphics
engineer responsible for accessibility). The points all three agreed on are folded into
the rules above; they are listed here because they are the mistakes a first attempt
makes:

- **A blank white frame of 100 ms between the two clusters** was the only undrawn beat
  and the weakest picture; it also stretched the bright period to 0.3 s. Replace it with
  a drawing, shorten it, or let the clusters meet.
- **All holds were about 67 ms.** Accent them.
- **The landing was the weakest cut.** See above.
- **The beat of darkness was about 100 ms.** Lengthen it to 130 to 170 ms.
- **Large fields of the accent orange were a saturated red** in linear light, which the
  flash check had missed because it measured bytes.
- **Grain changed on every rendered frame**, also while a drawing was held. Hold the
  grain with the drawing, and tick it at film cadence (24 per second) at rest.
- **The expensive render of the subject happened on a bright frame**, so a slow device
  would have stretched a bright picture. Render it under a dark one.
- **Nobody had seen it in motion on real hardware.** True of every capture made by
  these tools. Say it, and have the user look.
- **Skipping the intro still played the flashes**; only the reduced-motion setting
  avoided them. Worth offering a calm path that does not depend on an OS setting.

What the panel did not catch, and the first checks did not either: counted spot by
spot and from the trigger instead of from the hit, the middle of that build's frame
sees four to six flashes in one second, because the streaks and the closing ring of its
wind-up cross the area where the cut already spends three, and the picture trembles
while they do. The cut alone passes, the wind-up alone passes, and the two share a
second. The fix that was measured keeps every picture and moves the hit 0.45 s later,
with one ember dying in the gap. `case-study.md` has the numbers.

The variant that kept the drawings won on impact; the one that had the better
photography (closer, off-axis framing, print grade) won on the resting picture. The
recommendation was the first one's cut photographed like the second. If a look decision
is that open, building two variants and comparing their contact sheets side by side is
worth it; fanning the work out to several agents is expensive and only makes sense when
the user asks for it.
