#!/usr/bin/env python3
"""
verify.py — the whole check of one build of an impact cut, in one command.

  python3 verify.py URL OUT --trigger "click:.go"
          [--trig-class is-windup] [--hit-class is-hit] [--landed-class is-landed]
          [--size 480x270] [--phone 234x506] [--pre 0.6] [--after 2.4]
          [--quick] [--native-gl]

URL is the page (serve it locally first), OUT a folder for the results. The page has to
put a class on <html> when the sequence starts, at the instant of the hit and when the
final picture lands (see "Marks" in references/engine.md); --trigger is how to start it
(click:<css>, key:<Key>, eval:<js>, scroll or none, as in capture.js).

What runs, each step on the software renderer and a virtual clock:
  1. smoke.json       real time, real clock: the sequence runs to the end, reduced motion skips it
  2. live60/          every frame a 60 Hz display shows, from the trigger to --after seconds
                      past the hit
       sheet_impact.png   every frame from 0.15 s before the hit to 0.65 s after it
       sheet_after*.png   every 3rd frame of the rest
       cadence.json       the pictures and their holds
       flash.json         photosensitivity, desktop shape, from the idle page before the
                          trigger to the end; flash_map.png shows where it flickers
       settle.json        how fast the final picture is there
  3. slow20/          the same on a 20 fps device: sheet_slow20.png, cadence_slow20.json.
                      Every drawing must still be there.
  4. fast144/         the same on a 144 Hz display: cadence_fast144.json
  5. phone/           a portrait capture: flash_phone.json, flash_map_phone.png, sheet_phone.png
  6. reduced/         prefers-reduced-motion: sheet_reduced.png, flash_reduced.json (no flash at all)
  summary.json        the numbers of all of the above, a list of problems and a list of warnings

Problems are things that are wrong: the sequence does not run, a drawing is skipped on a
slow device, a picture is shorter than a film frame, a flash limit is broken, reduced
motion still flashes. Warnings are inside the limits and short of the design targets
(more than one full-frame flash, a small part of the frame flickering, a long bright
stretch). Fix both in a new cut. In a cut its owner has signed off, tell the owner what
was found and what the fix would change before touching it.

--quick stops after step 2: use it while iterating. The full run is the definition of
done. Then LOOK at the sheets; the numbers cannot tell a confident drawing from a mess.
Exit code 0 when the list of problems is empty.
"""
import argparse, json, os, subprocess, sys

ap = argparse.ArgumentParser()
ap.add_argument('url')
ap.add_argument('out')
ap.add_argument('--trigger', default='none')
ap.add_argument('--trig-class', default='is-windup')
ap.add_argument('--hit-class', default='is-hit')
ap.add_argument('--landed-class', default='is-landed')
ap.add_argument('--size', default='480x270')
ap.add_argument('--phone', default='234x506')
ap.add_argument('--pre', type=float, default=0.6)
ap.add_argument('--after', type=float, default=2.4, help='seconds to capture past the hit')
ap.add_argument('--windup', type=float, default=3.0, help='upper bound for the wind-up, seconds; only used to find the hit')
ap.add_argument('--quick', action='store_true')
ap.add_argument('--native-gl', action='store_true')
a = ap.parse_args()

T = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(a.out)
os.makedirs(OUT, exist_ok=True)
gl = ['--native-gl'] if a.native_gl else []
marks = ['--trig-class', a.trig_class, '--hit-class', a.hit_class]
problems = []      # wrong: fix before calling it done
warnings = []      # inside the limits, short of the design targets

def log(msg):
    print('[verify] ' + msg, file=sys.stderr, flush=True)

def run(cmd, save=None):
    """Run a tool; keep its stdout in OUT/<save>. Returns (exit code, parsed JSON or None)."""
    r = subprocess.run(cmd, capture_output=True, text=True)
    if save:
        with open(os.path.join(OUT, save), 'w') as fh:
            fh.write(r.stdout)
    if r.returncode not in (0, 1, 3):
        log('failed: ' + ' '.join(cmd[:3]) + ' ... ' + r.stderr.strip()[-400:])
    try:
        return r.returncode, json.loads(r.stdout[r.stdout.index('{'):])
    except ValueError:
        return r.returncode, None

def capture(name, size, fps, after, extra=()):
    # stops `after` seconds past the hit; --windup only bounds a hit that never comes
    d = os.path.join(OUT, name)
    slow = max(1.0, 24.0 / fps)          # below 24 fps the story clock plays that much slower
    code, res = run(['node', os.path.join(T, 'capture.js'), '--url', a.url, '--out', d, '--name', name,
                     '--size', size, '--fps', str(fps), '--pre', str(a.pre), '--quiet',
                     '--dur', str(round(a.windup * slow + after, 3)), '--after-hit', str(after),
                     *marks, *gl, *extra], name + '.json')
    if res is None or res.get('errors'):
        problems.append('%s: the capture failed or the page logged errors: %s' % (name, (res or {}).get('errors')))
    return os.path.join(d, name + '.json')

def py(tool, *args, save=None):
    return run([sys.executable, os.path.join(T, tool), *args], save)

trig = ['--trigger', a.trigger]

log('1 smoke test (real time)')
code, smoke = run(['node', os.path.join(T, 'smoke.js'), '--url', a.url, '--trigger', a.trigger, *gl,
                   '--expect', ','.join([a.trig_class, a.hit_class, a.landed_class])], 'smoke.json')
if not smoke or not smoke.get('ok'):
    problems.append('smoke: ' + '; '.join(c['name'] for c in (smoke or {}).get('checks', []) if not c['ok']) if smoke else 'smoke: did not run')

log('2 every frame at 60 fps')
man = capture('live60', a.size, 60, a.after, [*trig, '--pre-every', '1'])   # the idle page counts for the flash check
m = json.load(open(man)) if os.path.exists(man) else {}
windup = m.get('windupSeconds')
if windup is None:
    problems.append('no hit mark: "%s" never appeared on <html>, so nothing can be timed against the hit' % a.hit_class)
    windup = 0.0
py('sheet.py', man, '--out', os.path.join(OUT, 'sheet_impact.png'), '--cols', '8', '--tile', '240',
   '--from-h', '-0.15', '--to-h', '0.65', '--max', '56')
py('sheet.py', man, '--out', os.path.join(OUT, 'sheet_after.png'), '--cols', '8', '--tile', '240',
   '--from-h', '0.65', '--to-h', str(a.after), '--every', '3', '--max', '48')
_, cad = py('cadence.py', man, '--quiet', save='cadence.json')
fcode, flash = py('flash.py', man, '--quiet', '--to-h', str(a.after), '--csv', os.path.join(OUT, 'flash.csv'),
                  '--map-png', os.path.join(OUT, 'flash_map.png'), save='flash.json')
_, settle = py('settle.py', man, '--quiet', save='settle.json')

def judge_flash(name, f, code):
    """Over a limit of WCAG 2.3.1: a problem. Inside the limits, short of the design targets: a warning."""
    if not f:
        problems.append(name + ': the flash analysis did not run'); return
    full, worst = f['fullFrame']['maxFlashesPerSecond'], f['cells']['worstCellFlashesPerSecond']
    bright = f['brightPlateau']['longestSeconds']
    field = max(f['smallArea']['fields'], key=lambda x: max(x['worstShareOver3'], x['worstShareOver3Red']))
    if full > 3:
        problems.append('%s: the whole frame flashes %d times in one second; the limit is 3' % (name, full))
    if not f['smallArea']['ok']:
        problems.append('%s: %.0f%% of a 10 degree field sees more than 3 flashes in one second (%s; worst spot %d, '
                        'red %.0f%%); the limit is 25%%. Whatever moves before the hit shares that second with the cut'
                        % (name, 100 * field['worstShareOver3'], field['screen'], worst, 100 * field['worstShareOver3Red']))
    elif worst > 3 or f['red']['shareOfAreaOver3'] > 0:
        warnings.append('%s: %.1f%% of the frame sees more than 3 flashes in one second (worst spot %d; at most %.0f%% '
                        'of a 10 degree field): a small area, inside the limit'
                        % (name, 100 * max(f['cells']['shareOfAreaOver3'], f['red']['shareOfAreaOver3']), worst,
                           100 * max(field['worstShareOver3'], field['worstShareOver3Red'])))
    if 1 < full <= 3:
        warnings.append('%s: the whole frame flashes %d times; an impact cut should go bright once' % (name, full))
    if bright > 0.25:
        warnings.append('%s: bright for %.2f s in one stretch; keep it near 0.2 s' % (name, bright))

def flash_brief(f):
    return f and {'verdict': f['verdict'], 'fullFrameFlashes': f['fullFrame']['maxFlashesPerSecond'],
                  'worstSpot': f['cells']['worstCellFlashesPerSecond'],
                  'areaOver3': f['cells']['shareOfAreaOver3'], 'areaAt3': f['cells']['shareOfAreaAt3'],
                  'worstFieldShareOver3': max(x['worstShareOver3'] for x in f['smallArea']['fields']),
                  'brightSeconds': f['brightPlateau']['longestSeconds'],
                  'redWorstSpot': f['red']['redFlashesPerSecond']}

judge_flash('desktop', flash, fcode)
if cad and cad.get('shortestHoldMs') is not None and cad['shortestHoldMs'] < 41:
    problems.append('a picture is on screen for only %d ms at 60 fps: shorter than a film frame' % cad['shortestHoldMs'])

summary = {'url': a.url, 'trigger': a.trigger, 'windupSeconds': m.get('windupSeconds'),
           'smoke': smoke and {'ok': smoke.get('ok'), 'failed': [c for c in smoke.get('checks', []) if not c['ok']]},
           'cadence60': cad, 'flash': flash, 'settle': settle and {k: settle.get(k) for k in ('tWithin10', 'tWithin05', 'tSettled', 'floor', 'lastT')}}

if not a.quick:
    log('3 a slow device, 20 fps')
    man20 = capture('slow20', a.size, 20, 1.6, trig)        # the story clock plays slower there
    py('sheet.py', man20, '--out', os.path.join(OUT, 'sheet_slow20.png'), '--cols', '8', '--tile', '240',
       '--from-h', '-0.15', '--to-h', '1.2', '--max', '48')
    _, cad20 = py('cadence.py', man20, '--quiet', save='cadence_slow20.json')
    summary['cadence20'] = cad20
    if cad and cad20 and cad20['heldPictures'] < cad['heldPictures']:
        problems.append('slow device: %d held pictures at 20 fps, %d at 60 fps: a drawing was skipped'
                        % (cad20['heldPictures'], cad['heldPictures']))

    log('4 a fast display, 144 fps')
    man144 = capture('fast144', a.size, 144, 1.2, trig)
    _, cad144 = py('cadence.py', man144, '--quiet', save='cadence_fast144.json')
    summary['cadence144'] = cad144
    if cad and cad144 and cad144['heldPictures'] < cad['heldPictures']:
        problems.append('144 fps: %d held pictures, %d at 60 fps: a drawing was skipped'
                        % (cad144['heldPictures'], cad['heldPictures']))
    if cad144 and cad144.get('shortestHoldMs') is not None and cad144['shortestHoldMs'] < 41:
        problems.append('a picture is on screen for only %d ms at 144 fps: shorter than a film frame' % cad144['shortestHoldMs'])

    log('5 a phone, portrait')
    manp = capture('phone', a.phone, 60, a.after, [*trig, '--pre-every', '1'])
    py('sheet.py', manp, '--out', os.path.join(OUT, 'sheet_phone.png'), '--cols', '12', '--tile', '120',
       '--from-h', '-0.05', '--to-h', '0.6', '--max', '48')
    pcode, pflash = py('flash.py', manp, '--quiet', '--to-h', str(a.after),
                       '--map-png', os.path.join(OUT, 'flash_map_phone.png'), save='flash_phone.json')
    summary['flashPhone'] = pflash
    judge_flash('phone', pflash, pcode)

    log('6 reduced motion')
    manr = capture('reduced', a.size, 60, 1.0, ['--trigger', 'none', '--reduced', '--pre-every', '6', '--every', '6'])
    py('sheet.py', manr, '--out', os.path.join(OUT, 'sheet_reduced.png'), '--cols', '6', '--tile', '320')
    _, rflash = py('flash.py', manr, '--quiet', save='flash_reduced.json')
    summary['flashReduced'] = rflash and {'transitions': rflash['fullFrame']['transitions'],
                                          'fullFrameFlashes': rflash['fullFrame']['maxFlashesPerSecond'],
                                          'worstCell': rflash['cells']['worstCellFlashesPerSecond']}
    # a flash is a PAIR of opposing changes. One change (the page fading in once at load)
    # is not one; brightness going up and coming back down is.
    if rflash and (rflash['fullFrame']['maxFlashesPerSecond'] > 0 or rflash['cells']['worstCellFlashesPerSecond'] > 0):
        problems.append('reduced motion still flashes: it must show the calm end state only')
    elif rflash is None:
        problems.append('reduced motion: the flash analysis did not run')

summary['problems'] = problems
summary['warnings'] = warnings
summary['sheets'] = sorted(f for f in os.listdir(OUT) if f.endswith('.png'))
with open(os.path.join(OUT, 'summary.json'), 'w') as fh:
    json.dump(summary, fh, indent=1)
brief = {
    'windupSeconds': summary['windupSeconds'],
    'pictures60': cad and ['H%+.3f  %s%d ms  %s' % (p['at'], '>' if p['openEnded'] else '', p['holdMs'], p['kind'])
                           for p in cad['pictures']],
    'flash': flash_brief(flash),
    'flashPhone': flash_brief(summary.get('flashPhone')),
    'tSettled': settle and settle.get('tSettled'),
    'problems': problems, 'warnings': warnings, 'sheets': summary['sheets'],
    'summary': os.path.join(OUT, 'summary.json'),
}
print(json.dumps(brief, indent=1))
sys.exit(1 if problems else 0)
