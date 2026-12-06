#!/usr/bin/env python3
"""
sheet.py — labelled contact sheets: the storyboard of what was really on screen.

  python3 sheet.py MANIFEST.json --out sheet.png [--cols 8] [--tile 250]
                   [--from-h S] [--to-h S]      # window, seconds relative to the hit
                   [--from-t S] [--to-t S]      # window, seconds after the trigger
                   [--every N] [--max 64]

  python3 sheet.py --images a.png b.png ... [--labels "a" "b" ...] --out sheet.png

MANIFEST.json is what capture.js wrote. Every tile is labelled with its frame number and
its story time:
  "H+0.117"  seconds after the hit (H-0.050 = just before it)
  "T+0.433"  seconds after the trigger, when the capture has no hit mark
With more than --max tiles the sheet is split into out_1.png, out_2.png, ...
Prints the files written. Look at them: this is the only way to see a 50 ms frame.
"""
import argparse, json, math, os, sys
from PIL import Image, ImageDraw, ImageFont

ap = argparse.ArgumentParser()
ap.add_argument('manifest', nargs='?')
ap.add_argument('--images', nargs='*')
ap.add_argument('--labels', nargs='*')
ap.add_argument('--out', required=True)
ap.add_argument('--cols', type=int, default=8)
ap.add_argument('--tile', type=int, default=250, help='tile width in px')
ap.add_argument('--from-h', type=float)
ap.add_argument('--to-h', type=float)
ap.add_argument('--from-t', type=float)
ap.add_argument('--to-t', type=float)
ap.add_argument('--every', type=int, default=1)
ap.add_argument('--max', type=int, default=64)
a = ap.parse_args()

items = []  # (path, label)
if a.images:
    labels = a.labels or [os.path.basename(p) for p in a.images]
    items = list(zip(a.images, labels))
else:
    if not a.manifest:
        sys.exit('need a manifest or --images')
    m = json.load(open(a.manifest))
    d = os.path.dirname(os.path.abspath(a.manifest))
    k = 0
    for f in m['frames']:
        t, h = f.get('tTrig'), f.get('tHit')
        if a.from_h is not None and (h is None or h < a.from_h - 1e-6): continue
        if a.to_h is not None and (h is None or h > a.to_h + 1e-6): continue
        if a.from_t is not None and (t is None or t < a.from_t - 1e-6): continue
        if a.to_t is not None and (t is None or t > a.to_t + 1e-6): continue
        k += 1
        if (k - 1) % a.every: continue
        if h is not None:
            lab = 'f%d H%+.3f' % (f['frame'], h)
        elif t is not None:
            lab = 'f%d T%+.3f' % (f['frame'], t)
        else:
            lab = 'f%d %.2fs' % (f['frame'], f['vt'])
        items.append((os.path.join(d, f['file']), lab))

if not items:
    sys.exit('no frames selected')

try:
    font = ImageFont.load_default(size=12)
except TypeError:
    font = ImageFont.load_default()

def build(chunk, out):
    first = Image.open(chunk[0][0])
    tw = a.tile
    th = round(first.height * tw / first.width)
    lab_h = 16
    cols = min(a.cols, len(chunk))
    rows = math.ceil(len(chunk) / cols)
    sheet = Image.new('RGB', (cols * tw + (cols + 1) * 2, rows * (th + lab_h) + (rows + 1) * 2), (40, 40, 44))
    dr = ImageDraw.Draw(sheet)
    for i, (p, lab) in enumerate(chunk):
        im = Image.open(p).convert('RGB').resize((tw, th), Image.LANCZOS)
        x = 2 + (i % cols) * (tw + 2)
        y = 2 + (i // cols) * (th + lab_h + 2)
        sheet.paste(im, (x, y))
        dr.rectangle([x, y + th, x + tw - 1, y + th + lab_h - 1], fill=(20, 20, 22))
        dr.text((x + 4, y + th + 1), lab, fill=(235, 235, 235), font=font)
    sheet.save(out)
    print(out, '%dx%d' % sheet.size, '%d tiles' % len(chunk))

if len(items) <= a.max:
    build(items, a.out)
else:
    stem, ext = os.path.splitext(a.out)
    for n, s in enumerate(range(0, len(items), a.max), 1):
        build(items[s:s + a.max], '%s_%d%s' % (stem, n, ext))
