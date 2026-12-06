#!/usr/bin/env python3
"""
film.py — a film of a capture at its real speed, or two captures side by side.

  python3 film.py A.json [B.json] --out film.mp4
                  [--labels "before" "after"] [--align trig|hit]
                  [--from S] [--to S] [--slow N] [--width PX]

A contact sheet shows every picture and nothing of the rhythm. This plays the captured
frames back at the rate they were captured for (the manifest's fps), so a person can
watch the cut the way a 60 Hz display would have shown it, made on a machine that could
never render it at speed. With two manifests the films run side by side on one clock:
the way to show a change of timing, which no sheet can.

  --align trig   (default) both start at the trigger; a longer wind-up hits later
  --align hit    both hit in the same frame
  --from/--to    window in seconds on that clock (trigger or hit = 0); default: the
                 stretch that every capture has
  --slow N       N times slower (every frame shown N times): to study the cut
  --labels       a caption under each film
  --width        width of each film in px (default: as captured)

Needs ffmpeg, and every frame of the window (capture.js --every 1, and --pre-every 1
for the part before the trigger). Under each film runs its own clock: H+0.117 is
seconds after the hit, T+0.433 seconds after the trigger.

It is still a software render: true pictures and true timing, not the user's GPU or
display. And the film holds the flashes of the cut at full speed: say so when you send
it, and send the --slow 4 version to anyone who should not watch the real thing.
"""
import argparse, json, os, shutil, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

ap = argparse.ArgumentParser()
ap.add_argument('manifests', nargs='+')
ap.add_argument('--out', required=True)
ap.add_argument('--labels', nargs='*')
ap.add_argument('--align', choices=['trig', 'hit'], default='trig')
ap.add_argument('--from', dest='t0', type=float)
ap.add_argument('--to', dest='t1', type=float)
ap.add_argument('--slow', type=int, default=1)
ap.add_argument('--width', type=int)
a = ap.parse_args()

if not shutil.which('ffmpeg'):
    sys.exit('film.py needs ffmpeg on the PATH')
key = 'tTrig' if a.align == 'trig' else 'tHit'

films, fps = [], None
for path in a.manifests:
    m = json.load(open(path))
    if fps is None:
        fps = m['fps']
    elif m['fps'] != fps:
        sys.exit('the captures have different frame rates (%s and %s)' % (fps, m['fps']))
    d = os.path.dirname(os.path.abspath(path))
    by_k = {}
    for f in m['frames']:
        if f.get(key) is None:
            continue
        by_k[int(round(f[key] * fps))] = f
    if not by_k:
        sys.exit('%s has no frames with %s (no %s mark in that capture)' % (path, key, 'trigger' if key == 'tTrig' else 'hit'))
    films.append((d, by_k))

k0 = max(min(b) for _, b in films)
k1 = min(max(b) for _, b in films)
if a.t0 is not None: k0 = max(k0, int(round(a.t0 * fps)))
if a.t1 is not None: k1 = min(k1, int(round(a.t1 * fps)))
if k1 <= k0:
    sys.exit('the captures share no stretch of time on that clock')
for path, (_, b) in zip(a.manifests, films):
    missing = [k for k in range(k0, k1 + 1) if k not in b]
    if missing:
        sys.exit('%s: %d frames of the window are missing (first at %+.3f s). Capture every frame: --every 1 --pre-every 1'
                 % (path, len(missing), missing[0] / fps))

labels = a.labels or [os.path.basename(os.path.dirname(os.path.abspath(p))) for p in a.manifests]
labels += [''] * (len(films) - len(labels))
try:
    font = ImageFont.load_default(size=14)
except TypeError:
    font = ImageFont.load_default()

first = Image.open(os.path.join(films[0][0], films[0][1][k0]['file']))
tw = a.width or first.width
th = round(first.height * tw / first.width)
bar, gap = 22, 4
W = len(films) * tw + (len(films) - 1) * gap
H = th + bar
W += W % 2; H += H % 2                      # yuv420p wants even sizes

cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
       '-s', '%dx%d' % (W, H), '-r', str(fps), '-i', '-',
       '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p',
       '-movflags', '+faststart', a.out]
ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
n = 0
for k in range(k0, k1 + 1):
    canvas = Image.new('RGB', (W, H), (16, 16, 18))
    dr = ImageDraw.Draw(canvas)
    for i, (d, b) in enumerate(films):
        f = b[k]
        im = Image.open(os.path.join(d, f['file'])).convert('RGB')
        if im.size != (tw, th):
            im = im.resize((tw, th), Image.LANCZOS)
        x = i * (tw + gap)
        canvas.paste(im, (x, 0))
        clock = 'H%+.3f' % f['tHit'] if f.get('tHit') is not None else 'T%+.3f' % f['tTrig']
        dr.text((x + 6, th + 3), ('%s   %s' % (labels[i], clock)).strip(), fill=(235, 235, 235), font=font)
    raw = canvas.tobytes()
    for _ in range(max(1, a.slow)):
        ff.stdin.write(raw)
        n += 1
ff.stdin.close()
if ff.wait() != 0:
    sys.exit('ffmpeg failed')
print(json.dumps({'out': a.out, 'size': [W, H], 'fps': fps, 'frames': n,
                  'seconds': round(n / fps, 2), 'slow': a.slow,
                  'window': [round(k0 / fps, 3), round(k1 / fps, 3)], 'clock': key}, indent=1))
