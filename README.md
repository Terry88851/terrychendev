# terrychendev

Personal portfolio site. Plain HTML/CSS/JS, no build step.

- `index.html` — page markup
- `css/style.css` — styles
- `js/blackhole.js` — the WebGL 2 front-page scene: a singularity that collapses as you scroll, implodes, detonates in a cluster of impact frames and cuts to a ray-traced Gargantua (blackbody disk, Doppler beaming, HDR bloom, film grade)

Run locally:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## The intro, beat by beat

Times are seconds after the detonation (`B`), on the story clock of `blackhole.js`. The cut list is the `CUT` constant there.

| When | What is on screen |
| --- | --- |
| scroll | The singularity shrinks and pulls harder. |
| B−0.90 | Implosion: a front swallows the light, letterbox bars close in, a beat of darkness. |
| B+0.00 | Impact frame: a white spark on black, speed lines rushing in. |
| B+0.06 | Impact frame: a white-hot burst with an orange skin, still on black. |
| B+0.13 | Impact frame: the negative, an ink blot on paper white. |
| B+0.19 | The hit-stop lets go: a fireball whites out the frame. |
| B+0.25 | The black hole as a pen drawing on paper. |
| B+0.32 | The same drawing, inked (a negative). |
| B+0.38 | The same drawing, painted: white-hot on black. |
| B+0.45 | Hard cut to the ray-traced black hole, at its final framing. The bars open, the name lands in the same frame, the camera recoils. The first four drawings move on twos. |
| B+1.2 | At rest. |

The impact frames are flat drawings in three inks (black, paper white, the accent orange) made in the last render pass. The three drawings of the black hole are made from the ray-traced picture itself, which is rendered once and held while they play.

After the trigger the story clock advances by at most one film frame (1/24 s) per rendered frame and every drawing is held longer than that, so a slow device plays the cut slower instead of skipping a drawing.

With `prefers-reduced-motion` there are no impact frames and no shake: the page opens on the settled black hole.

## Frozen-frame preview params

Handy for screenshots. One frame is rendered, and it depends only on the params.

- `?prog=0.5` — singularity at 50% collapse
- `?charge=0.6` — 60% through the implosion that precedes the blast
- `?boom=0.16` — 0.16 s after the detonation (`0.02`, `0.1`, `0.16` = the three detonation drawings, `0.2` = the fireball, `0.28`, `0.35`, `0.41` = the three drawings of the black hole, `0.46` = the landing, `9` = settled Gargantua)
- `?still=6` — freeze the animation clock at 6 s (combine with the above)
- `?ldr` — force the 8-bit render-target path that devices without float render targets use (also works live, without the other params)
