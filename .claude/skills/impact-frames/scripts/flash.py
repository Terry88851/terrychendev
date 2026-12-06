#!/usr/bin/env python3
"""
flash.py — is the sequence safe to show? Photosensitivity check of a capture, after
WCAG 2.3.1 ("three flashes or below threshold").

  python3 flash.py MANIFEST.json [--from-h S] [--to-h S] [--from-t S] [--to-t S]
                   [--cell PX] [--field WxH] [--map] [--map-png out.png]
                   [--csv out.csv] [--quiet]

MANIFEST.json comes from capture.js and has to hold EVERY frame of the window
(--every 1) at the display rate that matters; 60 fps is the reference. Give it the
whole sequence from the trigger on, wind-up included: a flash is counted in any one
second, and what moves before the hit shares that second with the cut. Also run it on a
phone-shaped capture (for example --size 234x506): a drawing that fills a tenth of a
desktop frame can fill half of a portrait one.

The definitions (WCAG 2.x):
  general flash  a pair of opposing changes in relative luminance of 0.10 or more
                 (10% of white) where the darker of the two states is below 0.80
  red flash      a pair of opposing transitions involving a saturated red:
                 R/(R+G+B) >= 0.8 with R, G, B in LINEAR light. (WCAG 2.0 and 2.1 add
                 "and (R-G-B)*320 changes by more than 20", WCAG 2.2 "and the two
                 states are more than 0.2 apart in the CIE 1976 u'v' diagram". This
                 tool uses the first, which is the stricter one for oranges.)
  the limit      no more than 3 general and no more than 3 red flashes in any one
                 second, UNLESS the flashing area is small: no more than 25% of any
                 10 degree field of view. WCAG's estimate of that field is a block of
                 341 x 256 px on a 1024 x 768 screen: a third of the screen each way.

Linear light matters. An orange like #ff7a1a looks nowhere near red in its bytes
(0.63) and IS a saturated red in linear light (0.83); #ff8a3a is not (0.77) and looks
the same in a flat field. Measuring the bytes hides the problem.

What is measured:
  1. the whole frame: its mean relative luminance, frame by frame, and the flashes in it
  2. every small cell of the frame (--cell pixels on a side, about 1/96 of the long
     side by default): how many flashes that spot sees in its worst second
  3. the small-area rule: a window the size of a 10 degree field is moved over the
     frame; the share of it that flashes more than 3 times in a second must stay at or
     under 25%. How large that field is on the frame depends on the screen, so two
     sizes are tried (--field overrides them with one, as fractions of the frame):
       landscape  0.33x0.33  the WCAG block: a 1024 x 768 screen, a laptop
                  0.20x0.25  the same page full screen on a 24 to 27 inch monitor
       portrait   0.80x0.28  a phone at 30 cm
                  0.55x0.20  a phone held close, 20 cm
  4. saturated red, cell by cell: a red transition is a cell of which half or more
     turns saturated red, or stops being it
  5. the bright plateau: how long the frame mean stays above 0.4. An impact cut should
     go up once and come down once, in about 0.2 s or less

Verdict PASS: no more than 3 full-frame flashes in any second, and in every field no
more than 25% of the area above 3 general flashes or above 3 red flashes.
Those are the limits, not the target. Aim for: one full-frame flash, no spot above 3
(then the size of the screen does not matter), no spot with more than one red flash.
Exit code 0 = PASS, 3 = FAIL. A PASS on a software-rendered capture is evidence, not a
medical clearance; say so when you report it.
"""
import argparse, json, os, sys
import numpy as np
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('manifest')
ap.add_argument('--from-h', type=float)
ap.add_argument('--to-h', type=float)
ap.add_argument('--from-t', type=float)
ap.add_argument('--to-t', type=float)
ap.add_argument('--cell', type=int, help='size of an analysis cell in px (default: long side / 96)')
ap.add_argument('--field', help='one 10 degree field as fractions of the frame, e.g. 0.33x0.33')
ap.add_argument('--grid', help=argparse.SUPPRESS)          # accepted for old command lines, ignored
ap.add_argument('--map', action='store_true', help='print the map of flashes per second')
ap.add_argument('--map-png', help='write the map as a picture: yellow = 3, red = more than 3')
ap.add_argument('--csv')
ap.add_argument('--quiet', action='store_true')
a = ap.parse_args()

m = json.load(open(a.manifest))
d = os.path.dirname(os.path.abspath(a.manifest))
frames = []
for f in m['frames']:
    t, h = f.get('tTrig'), f.get('tHit')
    if a.from_h is not None and (h is None or h < a.from_h - 1e-6): continue
    if a.to_h is not None and (h is None or h > a.to_h + 1e-6): continue
    if a.from_t is not None and (t is None or t < a.from_t - 1e-6): continue
    if a.to_t is not None and (t is None or t > a.to_t + 1e-6): continue
    frames.append(f)
if len(frames) < 2:
    sys.exit('need at least 2 frames')
base = 'tHit' if frames[0].get('tHit') is not None else ('tTrig' if frames[0].get('tTrig') is not None else 'vt')
lab = {'tHit': 'H', 'tTrig': 'T', 'vt': ''}[base]

def lin(c):
    c = c.astype(np.float32) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

times, mean_l, lum, red, red_share, pic = [], [], [], [], [], None
for f in frames:
    im = np.asarray(Image.open(os.path.join(d, f['file'])).convert('RGB'))
    r, g, b = lin(im[..., 0]), lin(im[..., 1]), lin(im[..., 2])
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    H, W = y.shape
    if pic is None:
        cell = a.cell or max(2, int(round(max(W, H) / 96.0)))
        GY, GX = H // cell, W // cell
        pic = np.zeros((H, W), np.float32)
    pic += y
    # saturated red as WCAG defines it, in linear light, and red enough that switching
    # it on or off changes (R-G-B)*320 by more than 20
    sat = ((r / (r + g + b + 1e-9) >= 0.8) & ((r - g - b) * 320.0 > 20.0)).astype(np.float32)
    box = lambda v: v[:GY * cell, :GX * cell].reshape(GY, cell, GX, cell).mean(axis=(1, 3)).ravel()
    times.append(f[base])
    mean_l.append(float(y.mean()))
    lum.append(box(y))
    red.append(box(sat))
    red_share.append(float(sat.mean()))
times = np.array(times, np.float64)
mean_l = np.array(mean_l); lum = np.array(lum); red = np.array(red); red_share = np.array(red_share)
N = len(times)

def transitions(series, amount=0.10, dark=0.80):
    """Opposing changes of `amount` or more in every column of `series` (frames x cells),
    found with a zig-zag scan; for luminance the darker of the two states has to be
    below `dark`. Returns a (frames x cells) array: +1 where a rise is complete, -1 a fall."""
    out = np.zeros(series.shape, np.int8)
    v0 = series[0].astype(np.float64)
    lo, hi, ext = v0.copy(), v0.copy(), v0.copy()
    direction = np.zeros(series.shape[1], np.int8)
    for i in range(1, series.shape[0]):
        v = series[i].astype(np.float64)
        idle, rising, falling = direction == 0, direction > 0, direction < 0
        hi = np.where(idle, np.maximum(hi, v), hi)
        lo = np.where(idle, np.minimum(lo, v), lo)
        up0 = idle & (v >= lo + amount) & (lo < dark)
        dn0 = idle & ~up0 & (v <= hi - amount) & (v < dark)
        ext = np.where(rising & (v > ext), v, ext)                 # still rising
        dn1 = rising & (v <= ext - amount) & (v < dark)
        ext = np.where(falling & (v < ext), v, ext)                # still falling
        up1 = falling & (v >= ext + amount) & (ext < dark)
        up, dn = up0 | up1, dn0 | dn1
        out[i][up] = 1
        out[i][dn] = -1
        direction = np.where(up, 1, np.where(dn, -1, direction)).astype(np.int8)
        ext = np.where(up | dn, v, ext)
    return out

# the last frame that is still inside one second of each frame
last_in = np.searchsorted(times, times + 1.0 + 1e-9, side='right') - 1

def flashes_per_second(tr):
    """Most flashes (pairs of opposing transitions) inside any one second, per column."""
    c = np.cumsum(np.abs(tr).astype(np.int32), axis=0)
    before = np.vstack([np.zeros((1, tr.shape[1]), np.int32), c[:-1]])
    return ((c[last_in] - before).max(axis=0)) // 2

full_tr = transitions(mean_l[:, None])[:, 0]
full = int(flashes_per_second(full_tr[:, None])[0])
cell_fl = flashes_per_second(transitions(lum)).reshape(GY, GX)
red_fl = flashes_per_second(transitions(red, amount=0.5, dark=9.0)).reshape(GY, GX)

def worst_field(over, fw, fh):
    """Move a window of fw x fh (fractions of the frame) over the map `over` (bool) and
    return the largest share of it that is set, and where (left, top as fractions)."""
    ww, wh = max(1, min(GX, int(round(fw * GX)))), max(1, min(GY, int(round(fh * GY))))
    s = np.zeros((GY + 1, GX + 1), np.int32)
    s[1:, 1:] = np.cumsum(np.cumsum(over.astype(np.int32), axis=0), axis=1)
    win = s[wh:, ww:] - s[:-wh, ww:] - s[wh:, :-ww] + s[:-wh, :-ww]
    iy, ix = np.unravel_index(int(win.argmax()), win.shape)
    return float(win.max()) / (ww * wh), [round(ix / GX, 3), round(iy / GY, 3)], [ww, wh]

if a.field:
    fw, fh = [float(v) for v in a.field.lower().split('x')]
    fields = [('--field', fw, fh)]
elif W >= H:
    fields = [('a 1024 x 768 screen (the WCAG block)', 1 / 3, 1 / 3), ('full screen on a large monitor', 0.20, 0.25)]
else:
    fields = [('a phone at 30 cm', 0.80, 0.28), ('a phone held close', 0.55, 0.20)]
field_res, small_ok = [], True
for name, fw, fh in fields:
    g_share, g_at, cells_wh = worst_field(cell_fl > 3, fw, fh)
    r_share, r_at, _ = worst_field(red_fl > 3, fw, fh)
    field_res.append({'screen': name, 'field': [round(fw, 3), round(fh, 3)],
                      'worstShareOver3': round(g_share, 3), 'at': g_at,
                      'worstShareOver3Red': round(r_share, 3)})
    small_ok = small_ok and g_share <= 0.25 and r_share <= 0.25

# the bright plateau: runs of frames whose mean luminance is above 0.4
step = 1.0 / float(m.get('fps') or 60) * float(m.get('every') or 1)
runs, start = [], None
for i, v in enumerate(mean_l):
    if v > 0.4 and start is None: start = i
    if (v <= 0.4 or i == len(mean_l) - 1) and start is not None:
        end = i if v > 0.4 else i - 1
        runs.append({'from': round(float(times[start]), 3), 'seconds': round(float(times[end] - times[start]) + step, 3)})
        start = None

ok = full <= 3 and small_ok
idx = [i for i in range(N) if full_tr[i]]
def came_from(n):
    """The extreme the n-th full-frame transition started from."""
    seg = mean_l[(idx[n - 1] if n else 0):idx[n]]
    return float(seg.min() if full_tr[idx[n]] > 0 else seg.max())
res = {
    'frames': N, 'timeBase': base, 'window': [float(times[0]), float(times[-1])],
    'size': m.get('size'), 'fps': m.get('fps'),
    'fullFrame': {
        'transitions': [{'t': round(float(times[i]), 3), 'dir': 'up' if full_tr[i] > 0 else 'down',
                         'from': round(came_from(n), 3), 'to': round(float(mean_l[i]), 3)}
                        for n, i in enumerate(idx)],
        'maxFlashesPerSecond': full,
        'minLuminance': round(float(mean_l.min()), 3), 'maxLuminance': round(float(mean_l.max()), 3),
    },
    'brightPlateau': {'above': 0.4, 'runs': runs,
                      'longestSeconds': max([r['seconds'] for r in runs], default=0.0)},
    'cells': {'grid': [GX, GY], 'cellPx': cell,
              'worstCellFlashesPerSecond': int(cell_fl.max()),
              'shareOfAreaOver3': round(float((cell_fl > 3).mean()), 4),
              'shareOfAreaAt3': round(float((cell_fl == 3).mean()), 4)},
    'smallArea': {'limit': 0.25, 'fields': field_res, 'ok': bool(small_ok)},
    'red': {'peakShareOfSaturatedRedPixels': round(float(red_share.max()), 3),
            'redFlashesPerSecond': int(red_fl.max()),
            'shareOfAreaWithARedFlash': round(float((red_fl >= 1).mean()), 4),
            'shareOfAreaOver3': round(float((red_fl > 3).mean()), 4)},
    'verdict': 'PASS' if ok else 'FAIL',
}
if a.csv:
    with open(a.csv, 'w') as fh:
        fh.write('t,mean_relative_luminance,share_saturated_red\n')
        for t, l, r in zip(times, mean_l, red_share):
            fh.write('%.4f,%.4f,%.4f\n' % (t, l, r))
if a.map_png:
    # the average picture in grey, cells at 3 in yellow, above 3 in red, the worst field outlined
    from PIL import ImageDraw
    grey = np.clip((pic / N) ** (1 / 2.2), 0, 1)
    rgb = np.stack([grey, grey, grey], axis=-1) * 0.55 + 0.1
    up = lambda v: np.kron(v, np.ones((cell, cell), bool))
    at3, over3 = up(cell_fl == 3), up(cell_fl > 3)
    view = rgb[:GY * cell, :GX * cell]
    view[at3] = view[at3] * 0.4 + np.array([0.95, 0.80, 0.10]) * 0.6
    view[over3] = view[over3] * 0.3 + np.array([1.0, 0.15, 0.10]) * 0.7
    img = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))
    k = max(1, int(round(960 / W)))
    img = img.resize((W * k, H * k), Image.NEAREST)
    dr = ImageDraw.Draw(img)
    for fr in field_res:
        x0, y0 = fr['at'][0] * GX * cell * k, fr['at'][1] * GY * cell * k
        x1 = x0 + round(fr['field'][0] * GX) * cell * k
        y1 = y0 + round(fr['field'][1] * GY) * cell * k
        dr.rectangle([x0, y0, x1 - 1, y1 - 1], outline=(255, 255, 255) if fr['worstShareOver3'] <= 0.25 else (255, 60, 40))
    img.save(a.map_png)
if not a.quiet:
    print('   time    mean relative luminance')
    for t, l in zip(times, mean_l):
        print('  %s%+7.3f  %.3f  %s' % (lab, t, l, '#' * int(round(l * 60))))
if a.map:
    # at most 48 columns: every printed digit is the worst cell of its block
    k = int(np.ceil(GX / 48.0))
    pad = np.zeros((int(np.ceil(GY / k)) * k, int(np.ceil(GX / k)) * k), cell_fl.dtype)
    pad[:GY, :GX] = cell_fl
    small = pad.reshape(pad.shape[0] // k, k, pad.shape[1] // k, k).max(axis=(1, 3))
    print('flashes in the worst second, spot by spot (rows top to bottom, . = none):')
    for row in small:
        print('  ' + ''.join('.' if v == 0 else str(min(9, int(v))) for v in row))
print(json.dumps(res, indent=1))
sys.exit(0 if ok else 3)
