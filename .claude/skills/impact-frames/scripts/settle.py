#!/usr/bin/env python3
"""
settle.py — how fast does the picture reach its final state after the hit?

  python3 settle.py MANIFEST.json [--quiet]

"It should not slowly appear" is a number: the time after which the frame no longer
differs from what it ends up as. Use a capture.js manifest that runs well past the end
of the sequence (two seconds or more after the hit). The mean of the last 6 captured
frames is taken as the final picture; for every frame after the hit this measures the
mean absolute difference to it (sRGB 0..1, frame shrunk to 160 px, canvas AND page
text).

Reports:
  floor        what is left once settled (ambient motion and grain)
  tWithin10    seconds after the hit from which the difference stays below 0.10
  tWithin05    ... stays below 0.05
  tSettled     ... stays below max(2 x floor, 0.02): the shot has landed
  curve        the difference every 0.1 s
Lower is faster. A cut that lands settles in roughly a second (the landing plus the
recoil); a slow fade or a camera move that eases in scores three seconds or more. If
the capture ends before the picture is at rest, the "final picture" is wrong and the
numbers flatter the build: capture longer.
"""
import argparse, json, os, sys
import numpy as np
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('manifest')
ap.add_argument('--quiet', action='store_true')
a = ap.parse_args()
m = json.load(open(a.manifest))
d = os.path.dirname(os.path.abspath(a.manifest))
fr = [f for f in m['frames'] if f.get('tHit') is not None and f['tHit'] >= 0]
if len(fr) < 12:
    sys.exit('need at least 12 frames after the hit (is there a hit mark? see --hit-class in capture.js)')

def load(f):
    im = Image.open(os.path.join(d, f['file'])).convert('RGB')
    w = 160; h = max(1, round(im.height * w / im.width))
    return np.asarray(im.resize((w, h), Image.BILINEAR), dtype=np.float32) / 255.0

imgs = [load(f) for f in fr]
ts = np.array([f['tHit'] for f in fr])
final = np.mean(imgs[-6:], axis=0)
diff = np.array([float(np.abs(i - final).mean()) for i in imgs])
floor = float(np.median(diff[-6:]))

def stays_below(th):
    idx = len(diff)
    for i in range(len(diff) - 1, -1, -1):
        if diff[i] < th: idx = i
        else: break
    return None if idx >= len(diff) else round(float(ts[idx]), 3)

res = {
    'framesAfterHit': len(fr), 'lastT': round(float(ts[-1]), 3), 'floor': round(floor, 4),
    'tWithin10': stays_below(0.10), 'tWithin05': stays_below(0.05),
    'tSettled': stays_below(max(2 * floor, 0.02)),
    'curve': [{'t': round(float(t), 2), 'diff': round(float(diff[int(np.argmin(np.abs(ts - t)))]), 4)}
              for t in np.arange(0.0, float(ts[-1]) + 1e-6, 0.1)],
}
if not a.quiet:
    for c in res['curve']:
        print('  H+%.1f  %.4f  %s' % (c['t'], c['diff'], '#' * int(round(c['diff'] * 150))))
print(json.dumps({k: v for k, v in res.items() if k != 'curve'} if not a.quiet else res, indent=1))
