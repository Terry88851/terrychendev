#!/usr/bin/env python3
"""
cadence.py — the cut list as it was really shown: which pictures, each held how long.

  python3 cadence.py MANIFEST.json [--from-h -0.2] [--to-h 1.2] [--cut 0.03] [--move 0.0015]
                     [--region x0,y0,x1,y1] [--quiet]

MANIFEST.json comes from capture.js with every frame of the window (--every 1).

Every frame is compared with the one before it (mean absolute difference, 0..1, after
shrinking the frame so film grain averages out):
  CUT   a different picture            (difference above --cut)
  move  the same picture, moving       (above --move)
  hold  nothing changed
A "picture" runs from one CUT to the next. For each one this prints when it came on, how
long it stayed, how bright it is, and whether it stood still (a held drawing) or moved
(the render). For a moving picture it also lists the gaps between its first changes: a
render that moves "on twos" shows 83 ms gaps before it runs free.

Use it to check a build against its cut list:
  * the number of pictures and their holds match the design, at 60 fps
  * the SAME pictures are all there at 20 fps (a slow device may play them longer, it
    must not drop one), and at 120 or 144 fps
  * no hold is shorter than a film frame (41.7 ms): that would be a flicker, not a frame

--region limits the comparison to a part of the frame (fractions, origin top left), for
example 0.4,0.1,1,0.9 to leave out DOM text that animates on its own.
Times are seconds after the hit (H) when the capture has a hit mark, else after the
trigger (T).
"""
import argparse, json, os, sys
import numpy as np
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('manifest')
ap.add_argument('--from-h', type=float, default=-0.2)
ap.add_argument('--to-h', type=float, default=1.2)
ap.add_argument('--cut', type=float, default=0.03)
ap.add_argument('--move', type=float, default=0.0015)
ap.add_argument('--region')
ap.add_argument('--quiet', action='store_true')
a = ap.parse_args()

m = json.load(open(a.manifest))
d = os.path.dirname(os.path.abspath(a.manifest))
if not m['frames']:
    sys.exit('no frames in the manifest')
base = 'tHit' if m.get('hitAt') is not None else 'tTrig'
lab = 'H' if base == 'tHit' else 'T'
frames = [f for f in m['frames'] if f.get(base) is not None and a.from_h - 1e-6 <= f[base] <= a.to_h + 1e-6]
if len(frames) < 3:
    sys.exit('need at least 3 frames in the window (is there a hit mark? see --hit-class in capture.js)')
if (m.get('every') or 1) != 1:
    print('warning: the capture skipped frames (--every %s): holds are not exact' % m.get('every'), file=sys.stderr)
dt = 1.0 / float(m.get('fps') or 60)

reg = [float(v) for v in a.region.split(',')] if a.region else [0, 0, 1, 1]

def lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

def load(f):
    im = Image.open(os.path.join(d, f['file'])).convert('RGB')
    w, h = im.size
    im = im.crop((int(reg[0] * w), int(reg[1] * h), int(reg[2] * w), int(reg[3] * h)))
    sw = 96
    sh = max(1, round(im.height * sw / im.width))
    return np.asarray(im.resize((sw, sh), Image.BOX), dtype=np.float32) / 255.0

rows = []     # (time, difference to the frame before, relative luminance, tag)
prev = None
for f in frames:
    im = load(f)
    l = lin(im)
    lum = float((0.2126 * l[..., 0] + 0.7152 * l[..., 1] + 0.0722 * l[..., 2]).mean())
    if prev is None:
        rows.append((f[base], 0.0, lum, 'first'))
    else:
        diff = float(np.abs(im - prev).mean())
        rows.append((f[base], diff, lum, 'CUT' if diff > a.cut else ('move' if diff > a.move else 'hold')))
    prev = im

pictures = []
for i, (t, diff, lum, tag) in enumerate(rows):
    if tag in ('first', 'CUT'):
        pictures.append({'at': round(t, 3), 'frames': 0, 'lum': [], 'moves': [], 'cutSize': round(diff, 3)})
    p = pictures[-1]
    p['frames'] += 1
    p['lum'].append(lum)
    if tag == 'move':
        p['moves'].append(t)
for i, p in enumerate(pictures):
    last = i == len(pictures) - 1
    p['holdMs'] = round(p['frames'] * dt * 1000)
    p['openEnded'] = last or i == 0          # cut off by the window: the hold is a lower bound
    p['luminance'] = round(float(np.mean(p.pop('lum'))), 3)
    mv = p.pop('moves')
    p['kind'] = 'moving' if mv else 'held'
    if mv:
        marks = [p['at']] + mv
        p['stepMs'] = [round((marks[k + 1] - marks[k]) * 1000) for k in range(min(len(marks) - 1, 10))]

closed = [p for p in pictures if not p['openEnded']]
res = {
    'fps': m.get('fps'), 'size': m.get('size'), 'timeBase': base,
    'window': [rows[0][0], rows[-1][0]],
    'cuts': len(pictures) - 1,
    'heldPictures': sum(1 for p in closed if p['kind'] == 'held'),
    'shortestHoldMs': min([p['holdMs'] for p in closed], default=None),
    'pictures': pictures,
}
if not a.quiet:
    print('  came on    stayed   frames  luminance  kind     (cut size)')
    for p in pictures:
        print('  %s%+.3f  %s%4d ms  %5d    %.3f     %-7s  %.3f%s' % (
            lab, p['at'], '>' if p['openEnded'] else ' ', p['holdMs'], p['frames'], p['luminance'], p['kind'],
            p['cutSize'], ('   steps ' + ' '.join(str(s) for s in p['stepMs'])) if 'stepMs' in p else ''))
print(json.dumps(res if a.quiet else {k: v for k, v in res.items() if k != 'pictures'}, indent=1))
