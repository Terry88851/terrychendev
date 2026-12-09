/*
 * Front page scene (WebGL 2). One HDR pipeline for everything:
 *
 *     scene (intro OR ray tracer)  ->  bloom chain  ->  film grade to screen
 *
 * The last pass can also throw the scene away and draw an impact frame instead:
 * a flat drawing in ink black, paper white and the accent orange, cut in hard
 * and held for a few film frames, the way a hand-animated action cut does it.
 *
 * The story, in order (B = seconds after the detonation, see CUT below):
 *
 *   1. Singularity — a tiny glowing point that keeps pulling in streaks of
 *      light and dust. Scrolling makes it shrink and pull harder.
 *   2. Implosion   — at the end of the scroll a front sweeps inward and
 *      swallows all the light into a pin point while letterbox bars close
 *      in. A beat of darkness.
 *   3. Detonation  — B+0.00: three impact frames, each a different drawing
 *      of the blast and each bigger than the last: a spark on black, a
 *      white-hot burst on black, then the negative, an ink blot on paper.
 *      Then the hit-stop lets go and a white-hot fireball races to the
 *      corners of the frame.
 *   4. Reveal      — B+0.25: the black hole first exists as a drawing. The
 *      ray tracer renders it once, framed as it is going to land, and that
 *      one picture is shown as three drawings: pen lines on paper, then
 *      inked (a negative), then painted white-hot on black. They have the
 *      true silhouette of the lensed disk because they are made from it.
 *   5. Landing     — B+0.45: hard cut to the ray-traced picture itself. The
 *      bars open to the full frame, the name lands with it, the camera is
 *      a little too close, rolled and running hot, and springs back within
 *      a few tenths of a second. The first drawings move on twos.
 *   6. Gargantua   — ray-traced Schwarzschild black hole with a blackbody
 *      disk, relativistic Doppler beaming and temporal accumulation, seen
 *      through a film grade (halation, lens streak, grain). Once the
 *      drawings on twos are over, the gas combs out into threads: strands
 *      along the orbit that curl where there are pixels enough to draw it,
 *      and a few loose ones drifting just off the disk (threads(), wisps()).
 *   7. Styles      — once it has landed, a picker restyles it (STYLES below):
 *      Gargantua (as filmed), Glacier, Doppler, Neon, Thermal and Ink. The
 *      intro always plays in amber; a switch glides, it never cuts.
 *   8. Explore     — a secret: up up down down left right left right A B
 *      (on a touch screen, swipe those and tap twice) fades the page away
 *      and hands over the black hole. Drag to turn it, scroll or pinch to
 *      zoom; a panel sets the colour (any colour), the threads, the loose
 *      strands, glow, brightness, Doppler and spin. Esc goes back.
 *
 * Everything after the trigger runs on a story clock that advances by at
 * most one film frame (1/24 s) per rendered frame, and every impact frame is
 * held longer than that, so a slow device plays the cut a little slower but
 * can never jump over a drawing. Holds are seconds, not frame counts.
 *
 * Debug / screenshot params (render one frozen frame; the frame is a pure
 * function of the story time):
 *   ?prog=0.5      singularity at 50% collapse
 *   ?charge=0.6    60% through the implosion
 *   ?boom=0.16     0.16 s after the detonation: the negative impact frame
 *                  (0.28 = the black hole as a drawing, 0.46 = the landing,
 *                  ?boom=9 = settled)
 *   ?still=6       time (seconds) to freeze at; combine with the above
 *   ?style=ink     land in that style (works live too): gargantua, glacier,
 *                  doppler, neon, thermal, ink
 *   ?ldr           force the 8-bit render-target path (works live too)
 *   ?explore       open explore mode once it has landed (works live too)
 */
(() => {
  'use strict';

  const root = document.documentElement;
  const canvas = document.getElementById('blackhole');
  const intro = document.querySelector('.intro');
  const skipBtn = document.querySelector('.skip');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const params = new URLSearchParams(location.search);
  const dbgStill = parseFloat(params.get('still'));
  const dbgProg = parseFloat(params.get('prog'));
  const dbgCharge = parseFloat(params.get('charge'));
  const dbgBoom = parseFloat(params.get('boom'));
  const debug = !isNaN(dbgStill) || !isNaN(dbgProg) || !isNaN(dbgCharge) || !isNaN(dbgBoom);

  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);

  const finishIntro = () => root.classList.add('is-charging', 'is-exploded', 'is-landed', 'intro-done');
  const fallback = (err) => {
    if (err) console.error(err);
    root.classList.add('no-webgl');
    finishIntro();
  };

  const gl = canvas.getContext('webgl2', {
    antialias: false, alpha: false, depth: false, stencil: false,
    powerPreference: 'high-performance'
  });
  if (!gl) return fallback();

  /* ---------- HDR render targets ---------- */
  let hdr = !params.has('ldr') &&
    !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

  function makeTarget(w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }
  const freeTarget = (t) => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); };

  if (hdr) {
    const t = makeTarget(4, 4);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) hdr = false;
    freeTarget(t);
  }

  /* ---------- Shaders ---------- */
  const VS = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\n' + (hdr ? '' : '#define LDR\n') + `
#define PI 3.14159265
#ifdef LDR
vec3 enc(vec3 c){ return sqrt(clamp(c / 16.0, 0.0, 1.0)); }
vec3 dec(vec3 c){ return c * c * 16.0; }
#else
vec3 enc(vec3 c){ return c; }
vec3 dec(vec3 c){ return c; }
#endif

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vn2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x),
             mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
}
`;

  /* ----- Acts 1-3: the singularity, its implosion and the fireball (2D, HDR) ----- */
  const INTRO = HEAD + `
out vec4 o;
uniform vec2  uRes;
uniform float uTime;    // seconds since load
uniform float uFlow;    // accumulated inward flow (integral of the pull speed)
uniform float uProg;    // 0..1 collapse, scroll driven
uniform float uCharge;  // 0..1 implosion, time driven
uniform float uBlast;   // seconds since the fireball broke out (negative: not yet)

float fbm2(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * vn2(p); p = m * p; a *= 0.5; }
  return v;
}

// A sparse scatter of stars
vec3 stars2D(vec2 q) {
  vec3 c = vec3(0.0);
  for (int l = 0; l < 2; l++) {
    float scale = l == 0 ? 18.0 : 40.0;
    vec2 g = q * scale + float(l) * 31.7;
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = hash21(id);
    if (h > 0.972) {
      vec2 o2 = vec2(hash21(id + 7.0), hash21(id + 13.0)) - 0.5;
      float b = (1.0 - smoothstep(0.0, 0.1, length(f - o2 * 0.7))) * (h - 0.972) * 30.0;
      b *= 0.65 + 0.35 * sin(uTime * 1.7 + h * 80.0);
      c += b * mix(vec3(1.0, 0.78, 0.55), vec3(0.85, 0.88, 1.0), hash21(id + 3.0));
    }
  }
  return c;
}

// Thin streaks travelling inward along spiral lanes.
float streaks(float ang, float lr, float d, float px, float arms, float twist, float rate, float seed) {
  float k = (ang + twist * lr) * arms / (2.0 * PI) + seed;
  float id = mod(floor(k), arms);           // wrap so lanes match across the atan seam
  float w = fract(k) - 0.5;
  float hId = hash21(vec2(id, seed));
  float lane = d * 2.0 * PI / arms / sqrt(1.0 + twist * twist);
  float line = exp(-pow(w * lane / (1.4 * px), 2.0));
  float t = lr * 2.2 + uFlow * rate * (0.7 + 0.6 * hId) + hId * 17.0;
  float frag = smoothstep(0.58, 0.82, vn2(vec2(t, id * 3.7 + seed)));
  return line * frag * step(0.35, hId);
}

// Act 3, between the two clusters of impact frames: the hit-stop lets go. The fireball
// only lives for a tenth of a second, so it is all front: a white-hot ball with a
// ragged edge that swallows the corners of the frame within three frames and whites it
// out. It starts three quarters of the way there: the drawing before it is paper white
// out to the edges, and one dark frame between two bright ones would be a blink.
vec3 fireball(vec2 p, float t) {
  float d = max(length(p), 1e-4);
  vec2 dir = p / d;
  float corner = length(0.5 * uRes) / min(uRes.x, uRes.y);  // how far out the frame reaches
  float Rf = corner * (0.6 + 1.4 * (1.0 - exp(-t * 13.0)));
  float edge = Rf * (0.84 + 0.16 * vn2(dir * 4.0 + 1.7) + 0.08 * vn2(dir * 13.0 + 5.2));
  float inside = 1.0 - smoothstep(edge - 0.012, edge, d);
  float out1 = max(d - edge, 0.0);
  vec3 hot = vec3(1.0, 0.90, 0.76);
  vec3 col = hot * 9.0 * inside;
  // its skin is cooler: orange where it thins out
  col += vec3(1.0, 0.42, 0.10) * 2.5 * exp(-out1 * 22.0) * (1.0 - inside);
  // rays breaking out ahead of the front
  float rays = pow(vn2(dir * 7.0 + 3.0), 3.0) + 0.6 * pow(vn2(dir * 19.0 + 9.0), 3.0);
  col += hot * rays * 2.2 * exp(-out1 * 5.0) * (1.0 - inside);
  return col;
}

void main(){
  float minRes = min(uRes.x, uRes.y);
  float px = 1.0 / minRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / minRes;

  if (uBlast >= 0.0) {
    o = vec4(enc(min(fireball(p, uBlast), vec3(48.0))), 1.0);
    return;
  }

  float e = uProg;
  float ee = e * e * (3.0 - 2.0 * e);
  float c = uCharge;

  // core radius: small, shrinking; the implosion crushes it to a pin point
  float s = mix(0.026, 0.0035, pow(e, 0.75));
  s *= 1.0 + 0.05 * sin(uTime * 2.6);
  s *= 1.0 - 0.94 * smoothstep(0.0, 0.8, c);

  // instability: builds up, then goes dead still right before the blast
  float shake = smoothstep(0.7, 1.0, e) * (1.0 + 2.5 * c) * (1.0 - smoothstep(0.6, 0.85, c));
  p += shake * 0.006 * vec2(sin(uTime * 53.0), cos(uTime * 47.0)) * (0.5 + 0.5 * sin(uTime * 7.0));

  float d = max(length(p), 1e-4);
  float ang = atan(p.y, p.x);
  float lr = log(d);

  // implosion: a front sweeps inward and swallows all the light
  float front = max(3.0 * (1.0 - smoothstep(0.0, 0.85, c)), 1e-3);
  float alive = 1.0 - smoothstep(front * 0.55, front, d);
  float ember = 1.0 - smoothstep(0.78, 0.88, c);   // the last glow dies: a held beat of darkness

  // gravitational lensing of the starfield, stronger as it collapses
  float rE = s * 2.6 + 0.045 * ee + 0.25 * c * c;
  vec2 q = p - p / d * (rE * rE / d);
  vec3 col = stars2D(q) * smoothstep(s, s * 4.0, d) * mix(1.0, 0.45, ee) * alive;

  // faint warm haze being pulled in
  float sw = lr * 1.5 + uTime * 0.25;
  vec2 dir = mat2(cos(sw), sin(sw), -sin(sw), cos(sw)) * (p / d);
  float hz = fbm2(dir * 2.2 + vec2(lr * 2.0 + uFlow * 0.4, 3.7));
  col += vec3(0.30, 0.08, 0.02) * pow(hz, 2.5) * exp(-d * 2.2) * 0.7 * alive;

  // light streaks spiralling inward
  float fadeFar = (1.0 - smoothstep(0.12, 0.85, d)) * smoothstep(s * 1.2, s * 2.5, d) * alive;
  float st = streaks(ang, lr, d, px, 9.0, 1.4, 1.0, 0.0)
           + 0.7 * streaks(ang, lr, d, px, 14.0, 2.3, 1.3, 5.0)
           + 0.5 * streaks(ang + 1.3, lr, d, px, 6.0, 0.8, 0.8, 11.0);
  col += mix(vec3(1.0, 0.45, 0.1), vec3(1.0, 0.8, 0.55), 1.0 - smoothstep(0.02, 0.3, d))
         * st * fadeFar * (0.9 + 1.4 * ee + 1.5 * c) * (1.0 + 0.04 / (d + 0.02));

  // dust motes spiralling in
  {
    float k = (ang + 1.8 * lr) * 40.0 / (2.0 * PI);
    float t = lr * 9.0 + uFlow * 2.5;
    vec2 g = vec2(k, t);
    vec2 id = floor(g);
    id.x = mod(id.x, 40.0);
    vec2 f = fract(g) - 0.5;
    float h = hash21(id + 91.0);
    float mote = (1.0 - smoothstep(0.0, 0.22, length(f))) * step(0.86, h);
    col += vec3(1.0, 0.6, 0.25) * mote * fadeFar * 0.9;
  }

  // the edge of the collapsing front: the last light being dragged in
  float fr = front * 0.75;
  col += vec3(1.0, 0.55, 0.2) * exp(-pow((d - fr) / (0.008 + 0.05 * fr), 2.0)) * c * 0.9 * ember;

  // the glowing rim and halo
  float ring = exp(-pow((d - s * 1.12) / (s * 0.2 + 0.8 * px), 2.0));
  col += vec3(1.0, 0.78, 0.5) * ring * (1.8 + 2.5 * ee) * (1.0 + 5.0 * c) * ember;
  col += vec3(1.0, 0.42, 0.08) * exp(-(d - s) / (s * 1.4)) * (0.7 + ee) * ember;
  col += vec3(1.0, 0.4, 0.08) * (s / d) * 0.12 * ember;

  // the dark core
  col *= smoothstep(s * 0.9, s * 1.02, d);

  // to linear HDR, so it blooms and tone-maps like everything else
  col = pow(max(col, 0.0), vec3(2.2));
  o = vec4(enc(min(col, vec3(48.0))), 1.0);
}`;

  /* ----- Acts 4-6: Gargantua, from the reveal on -----
     Units: Schwarzschild radius r_s = 1, c = 1. The disk lies in the y = 0 plane. */
  const TRACE = HEAD + `
out vec4 o;
uniform vec2 uRes;
uniform float uDen;
uniform vec2 uJitter;
uniform vec3 uCamPos;
uniform mat3 uCam;
uniform float uTanHalf;
uniform float uTime;
uniform float uDoppler;
uniform float uTemp;
uniform float uGk;       // how hard the Doppler shift tints the gas: 1 = as physics has it
uniform float uPal;      // 0 = blackbody colours, 1 = the style's own ramp (see STYLES)
uniform vec3 uCold;      // the ramp: cool gas ...
uniform vec3 uMid;       // ... warm gas ...
uniform vec3 uHot;       // ... the hottest
uniform float uStrands;  // 0..1 the gas combed out into threads (see threads(); 0 until after the landing)
uniform float uLoose;    // 0..1 the loose strands off the disk (see wisps(); 0 until after the landing)
uniform float uStep;
uniform int uMaxSteps;
uniform float uPix;
uniform float uBlend;
uniform vec2 uShift;     // framing: where the black hole sits, off the centre of the frame
uniform sampler2D uHistory;

const float RIN = 3.0;    // innermost stable circular orbit
const float ROUT = 12.0;

float hash13(vec3 p3){
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 hash33(vec3 p3){
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x),
        mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x),
        mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}

// Blackbody tint (linear RGB, max channel near 1) for a temperature in kelvin.
vec3 blackbody(float T){
  T = clamp(T, 1000.0, 40000.0) / 100.0;
  vec3 c;
  c.r = T <= 66.0 ? 1.0 : 1.29293618606 * pow(max(T - 60.0, 1.0), -0.1332047592);
  c.g = T <= 66.0 ? 0.390081578769 * log(T) - 0.631841443788
                  : 1.12989086089 * pow(max(T - 60.0, 1.0), -0.0755148492);
  c.b = T >= 66.0 ? 1.0 : (T <= 19.0 ? 0.0 : 0.543206789110 * log(max(T - 10.0, 1.0)) - 1.19625408914);
  return pow(clamp(c, 0.0, 1.0), vec3(2.2));
}

/* ----- Sky: a sparse scatter of stars, nothing else ----- */
vec3 starLayer(vec3 d, vec3 dx, vec3 dy, float N, float seed, float sigma, float boost, float keep){
  vec3 a = abs(d);
  vec3 q; float face;
  if (a.x >= a.y && a.x >= a.z) { q = vec3(d.y, d.z, d.x); face = 0.0; }
  else if (a.y >= a.z)          { q = vec3(d.z, d.x, d.y); face = 2.0; }
  else                          { q = d;                   face = 4.0; }
  float sg = q.z > 0.0 ? 1.0 : -1.0;
  face += sg * 0.5 + 0.5;
  vec2 uv = q.xy / abs(q.z);
  vec2 id = floor(uv * N);
  vec3 h  = hash33(vec3(id, face * 13.0 + seed));
  vec3 h2 = hash33(vec3(id + 91.7, face * 7.0 + seed + 3.1));
  if (h2.y > keep) return vec3(0.0);                   // most cells stay empty
  vec2 sp = (id + 0.15 + 0.7 * h.xy) / N;
  vec3 sq = normalize(vec3(sp, 1.0));
  sq.z *= sg;
  vec3 sd = face < 2.0 ? sq.zxy : (face < 4.0 ? sq.yzx : sq);
  vec3 dv = sd - d;
  // least-squares pixel offset of the star from this pixel, using the local lens Jacobian
  float eps = uPix * uPix * 0.001;
  float A = dot(dx, dx) + eps, B = dot(dx, dy), C = dot(dy, dy) + eps;
  float e = dot(dx, dv), f = dot(dy, dv);
  float det = A * C - B * B;
  vec2 px = vec2(C * e - B * f, A * f - B * e) / det;
  float I = exp(-dot(px, px) / (sigma * sigma));
  float pp = uPix * uPix;
  I *= smoothstep(900.0, 100.0, (A + C) / pp);        // drop the chaotic zone at the photon ring
  I *= clamp(pp / sqrt(det), 0.5, 4.0);               // lensing magnification brightens point sources
  float mag = (0.04 + 6.0 * pow(h.z, 10.0)) * boost;
  float T = mix(3500.0, 9000.0, h2.x * h2.x);
  return blackbody(T) * I * mag;
}
vec3 sky(vec3 d){
  vec3 col = vec3(0.0010, 0.0009, 0.0010);
  vec3 dx = dFdx(d), dy = dFdy(d);
  col += starLayer(d, dx, dy, 12.0, 1.0, 1.1, 0.9, 0.10);
  col += starLayer(d, dx, dy, 30.0, 23.0, 0.9, 0.25, 0.03);
  return col;
}

/* ----- Accretion disk ----- */
float diskNoise(float r, float ang, float seed){
  vec2 cs = vec2(cos(ang), sin(ang)) * sqrt(r);
  float f = 0.0, amp = 0.5, kr = 1.5, m = 1.4;
  for (int i = 0; i < 5; i++) {
    f += amp * vnoise(vec3(r * kr + seed, cs * m));
    kr *= 2.0; m *= 2.0; amp *= 0.5; seed += 5.3;
  }
  return f / 0.96875;
}

/* Threads: hair-fine strands that the shear combs the gas into. Each is one tooth of a
   comb laid across the flow, on a radius that slow noise bends, so the threads wander and
   bunch; where the bend folds back on itself they curl over into loops. Each thread is lit
   along stretches of its orbit only, some brighter than their neighbours. The dark between
   two teeth is exactly 0, so a thread can take its id from floor() without a seam.
   There are two combs: coarse threads 0.59 r_s apart, and fine ones 0.24 apart between
   them. foot is how much radius one pixel spans here (see footprint()): each comb, and the
   curls that crowd the teeth together, fade out where the pixels could not draw them and
   would only alias. Returns the threads' brightness minus its average, so a faded comb
   leaves the light where it was. */
float threads(float r, float ang, float seed, float foot){
  vec2 q = vec2(cos(ang), sin(ang)) * sqrt(r);
  float bend = vnoise(vec3(r * 0.8 + seed + 4.1, q * 1.4)) - 0.5;
  float roll = 1.0 - smoothstep(0.02, 0.05, foot);
  if (roll > 0.0) {
    float curly = smoothstep(0.45, 0.8, vnoise(vec3(r * 0.35 + seed, q * 0.8)));
    bend += roll * (0.1 + 0.6 * curly) * (vnoise(vec3(r * 2.4 + seed + 8.7, q * 3.4)) - 0.5) / 0.9;
  }
  float rb = r + 0.9 * bend;

  float u = 1.7 * rb, id = floor(u + 0.5);
  float tooth = 0.5 + 0.5 * cos(6.2831853 * u);
  float lit = smoothstep(0.35, 0.7, vnoise(vec3(id * 3.17 + seed, q)));
  float s = (tooth * tooth * lit * (0.4 + 0.6 * hash13(vec3(id, seed, 7.0))) - 0.1226)
          * (1.0 - smoothstep(0.147, 0.27, foot));

  float fine = 1.0 - smoothstep(0.061, 0.11, foot);
  if (fine > 0.0) {
    u = 4.1 * rb + 0.37; id = floor(u + 0.5);
    tooth = 0.5 + 0.5 * cos(6.2831853 * u);
    tooth *= tooth;
    lit = smoothstep(0.45, 0.75, vnoise(vec3(id * 2.31 + seed + 50.0, q * 1.6)));
    s += 0.6 * fine * (tooth * tooth * lit * (0.4 + 0.6 * hash13(vec3(id, seed + 3.0, 5.0))) - 0.0602);
  }
  return s;
}

// colour: the blackbody of the gas, seen through the Doppler shift g (uGk > 1 makes the
// shift louder than physics), or the style's own ramp, walked by the same heat
vec3 gasTint(float Tl, float flux, float g, float heat){
  float gc = uGk == 1.0 ? g : pow(g, uGk);
  vec3 tint = blackbody(Tl * gc * heat);
  if (uPal > 0.0) {
    float h = clamp((pow(flux, 0.25) * gc * heat - 0.4) / 0.85, 0.0, 1.0);
    vec3 ramp = h < 0.5 ? mix(uCold, uMid, h * 2.0) : mix(uMid, uHot, h * 2.0 - 1.0);
    tint = mix(tint, ramp, uPal);
  }
  return tint;
}

// Relativistic Doppler + gravitational redshift of gas orbiting at radius r.
float shift(vec3 p, vec3 rd, float r){
  vec3 vel = vec3(p.z, 0.0, -p.x) / r;
  float beta = sqrt(0.5 / (r - 1.0));
  float gam = inversesqrt(1.0 - beta * beta);
  float g = sqrt(1.0 - 1.0 / r) / (gam * (1.0 - beta * dot(vel, -rd)));
  return mix(1.0, g, uDoppler);
}

vec4 disk(vec3 p, vec3 rd, float foot){
  float r = length(p.xz);
  if (r < RIN || r > ROUT) return vec4(0.0);

  float g = shift(p, rd, r);
  float g2 = g * g;

  float phi = atan(p.z, p.x);
  float om = sqrt(0.5 / (r * r * r));              // Keplerian angular velocity

  // Two cross-faded phases so differential rotation never winds the texture up forever.
  const float T = 48.0;
  float ta = mod(uTime, T), tb = mod(uTime + 0.5 * T, T);
  float wa = 1.0 - abs(2.0 * ta / T - 1.0), wb = 1.0 - wa;
  float na = diskNoise(r, phi + om * (ta + 26.0), 0.0);
  float nb = diskNoise(r, phi + om * (tb + 26.0) + 2.1, 31.7);
  float n = (na * wa + nb * wb - 0.5) / sqrt(wa * wa + wb * wb) + 0.5;

  float bands = 0.6 * vnoise(vec3(r * 2.1, 7.1, 3.3)) + 0.4 * vnoise(vec3(r * 5.7, 1.7, 9.2));
  float streak = smoothstep(0.22, 0.82, n);
  float tex = (0.30 + 1.25 * streak * streak) * (0.55 + 0.9 * bands);

  float inner = smoothstep(RIN, RIN + 0.55, r);
  float outer = smoothstep(ROUT, ROUT - 5.0, r);
  float alpha = inner * clamp(outer * (0.45 + 1.5 * streak) * 1.5, 0.0, 1.0);

  // Thin-disk flux profile: zero at the inner edge, peak near 1.36 r_in, then r^-3 falloff.
  float x = RIN / r;
  float flux = x * x * x * (1.0 - sqrt(x)) / 0.05665;
  float Tl = uTemp * pow(flux, 0.25);
  float I = pow(flux, 0.7) * g2 * g2 * tex * 2.0;

  // threads: the gas gathered into them, darker between, plus a little light of their own
  // that reaches past the glow at the outer edge. They turn in the same two cross-faded
  // phases as the gas (crossed about their average, so they never fade or crowd), and
  // glow a little hotter than the gas around them.
  float th = 0.0, heat = 1.0;
  if (uStrands > 0.0) {
    const float M = 0.1226;                     // the coarse comb's average
    float dev = 0.0;
    if (foot < 0.27) {
      float sa = threads(r, phi + om * (ta + 26.0), 0.0, foot);
      float sb = threads(r, phi + om * (tb + 26.0) + 2.1, 31.7, foot);
      dev = (sa * wa + sb * wb) / sqrt(wa * wa + wb * wb);
    }
    th = uStrands * max(0.0, M + dev);
    I *= 1.0 + 0.5 * uStrands * dev / M;
    heat = 1.0 + 0.25 * min(th, 1.0);
  }

  vec3 tint = gasTint(Tl, flux, g, heat);
  vec3 c = tint * I * alpha;
  if (uStrands > 0.0) {
    c += tint * pow(flux, 0.45) * g2 * g2 * th * inner * smoothstep(ROUT, ROUT - 3.0, r) * 0.5;
    alpha += (1.0 - alpha) * clamp(0.4 * th, 0.0, 1.0);
  }
  return vec4(c, alpha);
}

/* Loose strands: a few threads lifted off the disk, orbiting with the gas a little above
   and below it (on the planes y = +-WISP). Seen from here they drift just off the disk, in
   front of the hole and past the edges of the ring. Mostly empty: only rare stretches of rare threads are
   lit, and each comes and goes over the cross-fade of the two phases (about 9 s). */
const float WISP = 0.8;
float loose(float r, float ang, float seed){
  vec2 q = vec2(cos(ang), sin(ang)) * sqrt(r);
  float bend = vnoise(vec3(r * 0.7 + seed, q * 1.6)) - 0.5;
  float u = 1.4 * (r + 1.6 * bend), id = floor(u + 0.5);
  float tooth = 0.5 + 0.5 * cos(6.2831853 * u);
  tooth *= tooth;
  return tooth * tooth * smoothstep(0.64, 0.84, vnoise(vec3(id * 5.3 + seed, q * 0.9)));
}
vec3 wisps(vec3 p, vec3 rd, float foot, float side){
  float r = length(p.xz);
  if (r < 3.6 || r > 10.0 || foot > 0.2) return vec3(0.0);
  float phi = atan(p.z, p.x) + side * 2.6;
  float om = sqrt(0.5 / (r * r * r));
  const float T = 48.0;
  float ta = mod(uTime, T), tb = mod(uTime + 0.5 * T, T);
  float wa = 1.0 - abs(2.0 * ta / T - 1.0);
  float s = loose(r, phi + om * (ta + 26.0), 11.0 + side * 7.0) * wa
          + loose(r, phi + om * (tb + 26.0) + 2.1, 43.0 + side * 7.0) * (1.0 - wa);
  s *= (1.0 - smoothstep(0.1, 0.2, foot)) * smoothstep(3.6, 4.6, r) * smoothstep(10.0, 7.5, r);
  if (s <= 0.0) return vec3(0.0);
  float g = shift(p, rd, r), g2 = g * g;
  float x = RIN / r;
  float flux = x * x * x * (1.0 - sqrt(x)) / 0.05665;
  return gasTint(uTemp * pow(flux, 0.25), flux, g, 1.2) * pow(flux, 0.45) * g2 * g2 * s * uLoose;
}

// How much radius one pixel spans where a ray (sent out along rd, now heading dn after a
// length l) meets a level plane at p, for the threads: the pixel's angle times l, stretched
// where the ray grazes the plane along the radius. The lens squeezes images more than
// that: up to twice for rays the hole has turned (measured against the true footprint),
// and far more again (squeeze) for images that wrapped round it.
float footprint(vec3 p, vec3 dn, float l, vec3 rd, float squeeze){
  vec2 e1 = normalize(dn.xz + 1e-6);
  float c1 = dot(p.xz, e1) / max(length(p.xz), 1e-3);
  return l * uPix * squeeze * (1.0 + smoothstep(0.1, 0.5, 1.0 - dot(rd, dn)))
       * sqrt(1.0 + c1 * c1 * (1.0 / max(dn.y * dn.y, 1e-4) - 1.0));
}

/* ----- Geodesic integration -----
   A photon in Schwarzschild spacetime follows u'' + u = (3/2) u^2 (u = 1/r, r_s = 1).
   That is the same path as a particle under the acceleration a = -(3/2) h^2 x / r^5,
   with h = |x cross v| conserved, so we can integrate in plain Cartesian space. */
vec3 trace(vec3 ro, vec3 rd){
  vec3 x = ro, v = rd;
  vec3 hv = cross(x, v);
  float h2 = dot(hv, hv);
  float r2 = dot(x, x);
  float rEsc = max(length(ro) * 1.05 + 2.0, 36.0);
  float rEsc2 = rEsc * rEsc;
  vec3 a = -1.5 * h2 * x / (r2 * r2 * sqrt(r2));
  vec3 col = vec3(0.0);
  float trans = 1.0;
  bool escaped = false;
  float len = 0.0, squeeze = 1.0;

  for (int i = 0; i < uMaxSteps; i++) {
    float dt = uStep * sqrt(r2);
    vec3 vh = v + a * (0.5 * dt);
    vec3 xn = x + vh * dt;
    // the loose strands on the planes y = +-WISP; the ones the disk hides (crossed after it
    // within this step) wait until the disk has been laid
    vec3 late = vec3(0.0);
    float fd = x.y * xn.y < 0.0 ? x.y / (x.y - xn.y) : 2.0;
    if (uLoose > 0.0) {
      for (float sd = -1.0; sd < 2.0; sd += 2.0) {
        float hy = sd * WISP;
        if ((x.y - hy) * (xn.y - hy) < 0.0) {
          float f = (x.y - hy) / (x.y - xn.y);
          vec3 ph = mix(x, xn, f), dn = normalize(vh);
          vec3 w = wisps(ph, dn, footprint(ph, dn, len + f * dt, rd, squeeze), sd);
          if (f < fd) col += trans * w; else late += w;
        }
      }
    }
    if (fd < 2.0) {
      vec3 ph = mix(x, xn, fd), dn = normalize(vh);
      vec4 d = disk(ph, dn, footprint(ph, dn, len + fd * dt, rd, squeeze));
      col += trans * d.rgb;
      trans *= 1.0 - d.a;
      squeeze *= 4.0;
    }
    col += trans * late;
    len += dt;
    x = xn;
    r2 = dot(x, x);
    if (r2 < 1.0) break;                       // crossed the event horizon
    a = -1.5 * h2 * x / (r2 * r2 * sqrt(r2));
    v = vh + a * (0.5 * dt);
    if (r2 > rEsc2) { escaped = true; break; }
    if (trans < 0.01) break;
  }
  if (escaped) col += trans * sky(normalize(v));
  return col;
}

void main(){
  vec2 frag = gl_FragCoord.xy + uJitter;
  vec2 uv = (2.0 * frag - uRes) / uDen - uShift;
  vec3 rd = normalize(uCam * vec3(uv * uTanHalf, 1.0));
  vec3 col = trace(uCamPos, rd);
  if (!(col.r >= 0.0 && col.g >= 0.0 && col.b >= 0.0)) col = vec3(0.0);
  col = min(col, vec3(48.0));
  vec3 hist = dec(texture(uHistory, gl_FragCoord.xy / uRes).rgb);
  if (!(hist.r >= 0.0 && hist.g >= 0.0 && hist.b >= 0.0)) hist = col;
  col = mix(hist, col, uBlend);
  o = vec4(enc(col), 1.0);
}`;

  const DOWN = HEAD + `
in vec2 vUv; out vec4 o;
uniform sampler2D uTex;
uniform vec2 uTexel;
void main(){
  vec3 s = dec(texture(uTex, vUv).rgb) * 4.0;
  s += dec(texture(uTex, vUv + uTexel * vec2( 1.0,  1.0)).rgb);
  s += dec(texture(uTex, vUv + uTexel * vec2(-1.0,  1.0)).rgb);
  s += dec(texture(uTex, vUv + uTexel * vec2( 1.0, -1.0)).rgb);
  s += dec(texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb);
  o = vec4(enc(s / 8.0), 1.0);
}`;

  const SPREAD = 0.8;
  const UP = HEAD + '#define SPREAD ' + SPREAD.toFixed(2) + `
in vec2 vUv; out vec4 o;
uniform sampler2D uLow;
uniform sampler2D uHigh;
uniform vec2 uTexel;
void main(){
  vec2 h = uTexel * 0.5;
  vec3 s = vec3(0.0);
  s += dec(texture(uLow, vUv + vec2(-2.0 * h.x, 0.0)).rgb);
  s += dec(texture(uLow, vUv + vec2( 2.0 * h.x, 0.0)).rgb);
  s += dec(texture(uLow, vUv + vec2(0.0, -2.0 * h.y)).rgb);
  s += dec(texture(uLow, vUv + vec2(0.0,  2.0 * h.y)).rgb);
  s += dec(texture(uLow, vUv + vec2(-h.x,  h.y)).rgb) * 2.0;
  s += dec(texture(uLow, vUv + vec2( h.x,  h.y)).rgb) * 2.0;
  s += dec(texture(uLow, vUv + vec2(-h.x, -h.y)).rgb) * 2.0;
  s += dec(texture(uLow, vUv + vec2( h.x, -h.y)).rgb) * 2.0;
  // every wider level counts a little less: the glow hugs the highlights and the
  // far field stays black
  o = vec4(enc(dec(texture(uHigh, vUv).rgb) + s / 12.0 * SPREAD), 1.0);
}`;

  /* ----- Last pass: the film grade, or an impact frame -----
     An impact frame is a flat drawing in three inks that replaces the graded picture
     for a few film frames. It skips exposure, bloom and the tone curve on purpose: the
     jump between the drawing and the smooth render is the effect, so nothing here fades. */
  const COMP = HEAD + `
in vec2 vUv; out vec4 o;
uniform sampler2D uScene;
uniform sampler2D uBloomTex;   // the whole bloom chain
uniform sampler2D uGlowTex;    // only its wide levels: halation and the lens streak
uniform vec2  uGlowTexel;
uniform vec2  uRes;
uniform float uBloomAmt;
uniform float uGlowAmt;
uniform float uExposure;
uniform float uSeed;
uniform float uFade;     // fade in on load
uniform vec2  uShake;    // camera shake after the landing
uniform float uBars;     // letterbox: share of the frame height under each bar
uniform float uKick;     // 1..0 right after the landing: the lens is still taking the hit
uniform int   uCut;      // 0 = the render, 1-3 = the detonation drawings, 4-6 = the reveal drawings
uniform vec2  uFocus;    // centre of the black hole on screen, in the units of p below
// the style of the landed black hole (see STYLES)
uniform vec3  uHalo;     // colour of the halation
uniform vec3  uStreak;   // colour of the lens streak
uniform float uCA;       // chromatic aberration at rest
uniform float uMap;      // 0..1 heat camera: false colour by brightness
uniform float uInk;      // 0..1 the black hole as a living drawing, in the inks of the impact frames
uniform float uScan;     // 0..1 scanlines

const vec3 INK    = vec3(0.010, 0.008, 0.007);
const vec3 PAPER  = vec3(0.957, 0.929, 0.902);   // the text colour of the page
// The accent, printed a shade lighter (#ff8a3a). Large flat fields of the page's own
// #ff7a1a count as saturated red under the flash-safety rules (R/(R+G+B) = 0.83 in
// linear light, the limit is 0.8); this one does not (0.77) and looks the same.
const vec3 ACCENT = vec3(1.0, 0.541, 0.227);

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 aces(vec3 x){
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

/* ----- The graded picture ----- */
vec3 film(vec2 uv){
  vec2 q = uv - 0.5;
  vec3 c = dec(texture(uScene, uv).rgb);
  float ab = max(uKick, uCA);
  if (ab > 0.004) {
    // chromatic aberration while the lens is taking the hit (and in some styles, always)
    vec2 ca = q * 0.012 * ab;
    c.r = dec(texture(uScene, uv - ca).rgb).r;
    c.b = dec(texture(uScene, uv + ca).rgb).b;
  }
  c += dec(texture(uBloomTex, uv).rgb) * uBloomAmt;
  // halation: the wide glow comes back through the film base red-orange
  c += dec(texture(uGlowTex, uv).rgb) * uGlowAmt * uHalo * 0.14;
  // anamorphic streak: the same glow smeared sideways (it stays level when the camera
  // rolls). The taps are a texel and a half apart, so the smear has no gaps.
  vec3 streak = vec3(0.0);
  float reach = uGlowTexel.x * 1.5 * (1.0 + uKick);
  for (int i = 1; i <= 6; i++) {
    float x = float(i) * reach;
    streak += (dec(texture(uGlowTex, uv + vec2(x, 0.0)).rgb) +
               dec(texture(uGlowTex, uv - vec2(x, 0.0)).rgb)) * (1.0 - float(i) / 7.0);
  }
  c += streak * uGlowAmt * uStreak * (0.035 + 0.03 * uKick);
  c *= uExposure;
  c *= 1.0 - 0.62 * dot(q, q);                     // vignette
  c = pow(aces(c), vec3(1.0 / 2.2));
  // print contrast: a toe that takes the haze out of the blacks and leaves the highlights alone
  return c - 0.5 * c * pow(1.0 - c, vec3(4.0));
}

/* ----- Impact frames ----- */

// Speed lines: one wedge of ink per angular bin, its tip pointing at the origin.
//   keep  share of the bins that get a wedge     tip  how close the tips come
//   fat   width at the frame edge, in bins       seed redraws the lot
float wedges(vec2 p, float bins, float seed, float keep, float tip, float fat){
  float d = length(p);
  float k = (atan(p.y, p.x) / (2.0 * PI) + 0.5) * bins;
  float id = mod(floor(k), bins);
  if (hash21(vec2(id + 91.0, seed + 2.0)) > keep) return 0.0;
  float w = abs(fract(k) - 0.5) * 2.0;             // 0 on the axis of the wedge, 1 between two
  float r0 = tip * (0.6 + 0.9 * hash21(vec2(id + 37.0, seed + 5.0)));
  float grow = clamp((d - r0) / (1.25 - r0), 0.0, 1.0);
  float fray = 0.7 + 0.6 * vn2(vec2(d * 26.0, id * 7.3 + seed));     // dry brush: the stroke frays
  float hw = fat * (0.25 + 0.75 * hash21(vec2(id, seed))) * grow * fray;
  float aa = bins / (PI * max(d, 1e-3) * min(uRes.x, uRes.y));       // one pixel, in bin units
  return (1.0 - smoothstep(hw - aa, hw + aa, w)) * step(1e-4, grow);
}

// A spiky star around the origin: how far it reaches in the direction of p.
float star(vec2 p, float bins, float seed, float r, float spike){
  float k = (atan(p.y, p.x) / (2.0 * PI) + 0.5) * bins;
  float id = mod(floor(k), bins);
  float w = 1.0 - abs(fract(k) - 0.5) * 2.0;       // 1 on the axis of a spike
  return r * (1.0 + spike * (0.25 + 0.75 * hash21(vec2(id, seed))) * w * w);
}

// Ink inside the radius R, with a brush edge instead of a clean one.
float blot(vec2 p, float R){
  float px = 1.0 / min(uRes.x, uRes.y);
  float d = length(p) * (0.93 + 0.14 * vn2(p * 38.0));
  return 1.0 - smoothstep(R - px, R + px, d);
}

// The traced picture as ink: its luminance, with a threshold that wanders like a brush edge.
// (rough = 1: a dry brush, rough = 0: a pen)
float tone(vec2 p, float rough){
  vec2 uv = p * min(uRes.x, uRes.y) / uRes + 0.5;
  float l = dot(dec(texture(uScene, uv).rgb), vec3(0.2126, 0.7152, 0.0722)) * uExposure;
  return l * (1.0 + rough * (0.6 * vn2(p * 36.0) + 0.3 * vn2(p * 120.0) - 0.45));
}

// A pen line where the tone crosses the level lv (t0 = the tone at p, wd = half its width).
float contour(float t0, vec2 p, float wd, float lv){
  float m = step(lv, t0);
  float e = abs(step(lv, tone(p + vec2(wd, 0.0), 0.25)) - m);
  e = max(e, abs(step(lv, tone(p - vec2(wd, 0.0), 0.25)) - m));
  e = max(e, abs(step(lv, tone(p + vec2(0.0, wd), 0.25)) - m));
  return max(e, abs(step(lv, tone(p - vec2(0.0, wd), 0.25)) - m));
}

vec3 drawing(vec2 p){
  float px = 1.0 / min(uRes.x, uRes.y);
  vec2 f = p - uFocus;
  vec3 col;
  if (uCut == 1) {
    // the pin point catches: black, one white spark, every line rushing in on it
    col = INK;
    col = mix(col, PAPER, wedges(p, 56.0, 1.0, 0.5, 0.2, 0.42));
    col = mix(col, PAPER, blot(p, max(star(p, 8.0, 1.0, 0.03, 6.0), star(p, 13.0, 2.0, 0.026, 3.0))));
  } else if (uCut == 2) {
    // the burst: still black, the spark is now a white-hot blot with an orange skin.
    // The speed lines are the ones of the frame before, blown back from the centre:
    // lines that jumped to new places would flicker at the edges of the frame.
    col = INK;
    col = mix(col, PAPER, wedges(p, 56.0, 1.0, 0.5, 0.45, 0.42));
    float R = max(star(p, 13.0, 7.0, 0.25, 1.5), star(p, 19.0, 8.0, 0.22, 1.2));
    col = mix(col, ACCENT, blot(p, R * 1.2));
    col = mix(col, PAPER, blot(p, R * 0.78));
  } else if (uCut == 3) {
    // the peak, as a negative: paper white, the blast is a blot of ink, bigger again
    col = PAPER;
    col = mix(col, ACCENT, wedges(p, 23.0, 3.0, 0.4, 0.42, 0.6));
    col = mix(col, INK, wedges(p, 37.0, 2.0, 0.6, 0.34, 0.7));
    float R = max(star(p, 11.0, 3.0, 0.21, 1.8), star(p, 17.0, 4.0, 0.18, 1.4));
    col = mix(col, ACCENT, blot(p, R * 1.22));
    col = mix(col, INK, blot(p, R));
    col = mix(col, PAPER, blot(p, star(p, 7.0, 5.0, 0.035, 2.8)));
  } else if (uCut == 4) {
    // the black hole exists, first as a pen drawing on paper: contours and hatching
    float wd = max(2.2 * px, 0.005);
    float t0 = tone(p, 0.25);
    float e = contour(t0, p, wd, 0.10);
    e = max(e, contour(t0, p, wd, 0.85));
    float hatch = step(0.62, fract((p.x + p.y) * 46.0 + 0.6 * vn2(p * 9.0)));
    col = PAPER;
    col = mix(col, ACCENT, wedges(f, 23.0, 13.0, 0.35, 0.46, 0.3));
    col = mix(col, INK, wedges(f, 43.0, 14.0, 0.55, 0.40, 0.3));
    col = mix(col, PAPER, step(0.10, t0));                 // the speed lines stop at the drawing
    col = mix(col, INK, hatch * step(0.85, t0));
    col = mix(col, INK, e);
  } else if (uCut == 5) {
    // then inked, over the same pen lines: a negative. The hottest gas is the blackest,
    // the rest takes the accent. (The speed lines are the same ones too, only fatter.
    // Nothing that was inked a frame ago turns back into paper, so the two paper frames
    // do not flicker against each other.)
    float wd = max(2.2 * px, 0.005);
    float t0 = tone(p, 0.25);
    float l = tone(p, 1.0);
    col = PAPER;
    col = mix(col, ACCENT, wedges(f, 23.0, 13.0, 0.35, 0.46, 0.55));
    col = mix(col, INK, wedges(f, 43.0, 14.0, 0.55, 0.40, 0.6));
    col = mix(col, ACCENT, smoothstep(0.045, 0.055, l));
    col = mix(col, INK, smoothstep(0.26, 0.30, l));
    col = mix(col, INK, max(contour(t0, p, wd, 0.10), contour(t0, p, wd, 0.85)));
  } else {
    // then painted: the positive. White-hot on black, orange where it cools.
    float l = tone(p, 1.0);
    col = INK;
    col = mix(col, PAPER, wedges(f, 61.0, 15.0, 0.5, 0.5, 0.5));
    col = mix(col, ACCENT, smoothstep(0.06, 0.072, l));
    col = mix(col, PAPER, smoothstep(0.36, 0.42, l));
  }
  return col;
}

/* ----- Styles of the landed black hole ----- */

// A heat camera: false colour by brightness, with a hint of the bands (isotherms) of one.
vec3 thermal(float l){
  l = clamp(l, 0.0, 1.0);
  l = mix(l, (floor(l * 14.0) + 0.5) / 14.0, 0.35);
  vec3 k[8] = vec3[8](vec3(0.00, 0.00, 0.02), vec3(0.06, 0.02, 0.32), vec3(0.00, 0.33, 0.86),
                      vec3(0.00, 0.78, 0.74), vec3(0.38, 0.90, 0.20), vec3(1.00, 0.84, 0.10),
                      vec3(1.00, 0.30, 0.06), vec3(1.00, 1.00, 1.00));
  float x = l * 7.0;
  int i = int(min(floor(x), 6.0));
  return mix(k[i], k[i + 1], x - float(i));
}

// The black hole as a drawing that never stops: the inks of the impact frames, painted
// on black, outlined with a pen, hatched in the cooler gas, in a manga panel of speed
// lines. The lines and the hatching are fixed to the screen; only the gas moves.
vec3 inked(vec2 p){
  float px = 1.0 / min(uRes.x, uRes.y);
  vec2 f = p - uFocus;
  float l = tone(p, 1.0);
  float t0 = tone(p, 0.25);
  float wd = max(1.5 * px, 0.003);
  vec3 col = INK;
  col = mix(col, vec3(0.13, 0.12, 0.115), wedges(f, 61.0, 15.0, 0.5, 0.62, 0.22));
  col = mix(col, ACCENT, smoothstep(0.045, 0.055, l));
  float hatch = step(0.62, fract((p.x - p.y) * 64.0 + 0.6 * vn2(p * 9.0)));
  col = mix(col, INK, hatch * step(0.05, l) * (1.0 - step(0.13, l)));
  col = mix(col, PAPER, smoothstep(0.30, 0.36, l));
  col = mix(col, INK, max(contour(t0, p, wd, 0.05), contour(t0, p, wd, 0.33)));
  return col;
}

void main(){
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 c;
  if (uCut != 0) c = drawing(p);
  else {
    c = film(vUv + uShake);
    if (uMap > 0.0) c = mix(c, thermal(dot(c, vec3(0.2126, 0.7152, 0.0722))), uMap);
    if (uInk > 0.0) c = mix(c, inked(p + uShake * uRes / min(uRes.x, uRes.y)), uInk);
    if (uScan > 0.0) c *= 1.0 - uScan * 0.45 * step(2.0, mod(gl_FragCoord.y, 3.0));
  }
  c *= uFade;
  // film grain: strongest in the mid tones, a trace of it left in the blacks as dither
  float l = clamp(dot(c, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
  float g = hash12(gl_FragCoord.xy + uSeed) + hash12(gl_FragCoord.xy * 1.31 + uSeed + 17.0) - 1.0;
  c += g * (0.006 + 0.075 * l * (1.0 - l));
  // letterbox
  c *= step(abs(vUv.y - 0.5), 0.5 - uBars);
  o = vec4(c, 1.0);
}`;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader compile failed');
    return s;
  }
  let vsObj;
  function program(fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, vsObj);
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'program link failed');
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      u[info.name] = gl.getUniformLocation(p, info.name);
    }
    return { p, u };
  }

  let pIntro, pTrace, pDown, pUp, pComp;
  try {
    vsObj = compile(gl.VERTEX_SHADER, VS);
    pIntro = program(INTRO);
    pTrace = program(TRACE);
    pDown = program(DOWN);
    pUp = program(UP);
    pComp = program(COMP);
  } catch (err) {
    return fallback(err);
  }
  gl.bindVertexArray(gl.createVertexArray());
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);

  /* ---------- Settings ---------- */
  const LOOK = { doppler: 0.5, temp: 4500, glow: 1, ev: 0, step: 0.06, maxSteps: 300 };
  // Resting camera: close and rolled, so the disk runs diagonally through the frame.
  const HOME = { yaw: 0.55, pitch: 0.105, dist: 16.5, roll: 0.23 };
  const IMPLODE = 0.9;             // seconds from the end of the scroll to the blast

  /* The cut list: seconds after the detonation, on the story clock. The clock advances by
     MAX_STEP per rendered frame at most and every hold is longer than that, so no drawing
     can fall between two frames, however slow the device is. */
  const MAX_STEP = 1 / 24;
  const CUT = {
    blast: [0, 0.058, 0.125],        // detonation: three drawings (black, black, negative)
    fire: 0.192,                     // the hit-stop lets go: the fireball, kept short
    reveal: [0.250, 0.317, 0.383],   // the black hole as three drawings (pen, inked, painted)
    land: 0.450,                     // hard cut to the ray-traced picture ...
    twos: 4                          // ... whose first drawings move on twos
  };
  const TWOS = 1 / 12;
  const BARS = 0.45;               // seconds the letterbox bars take to close in after the trigger
  const beat = (list, b) => { let i = 0; while (i + 1 < list.length && b >= list[i + 1]) i++; return i; };
  let autoScale = 1.0;

  /* ---------- Styles of the landed black hole ----------
     The intro always plays in the signature amber. Once the black hole has landed, a
     picker under the nav changes how it looks. A style is only a set of numbers, so a
     switch glides from one to the next in about half a second: no cut, because a style
     switch must never become a flash, however fast someone clicks.
       temp, doppler    the gas: blackbody temperature, share of the physical Doppler shift
       gk               how hard the Doppler shift tints the gas (1 = physics)
       pal, cold..hot   0..1 the style's own colour ramp instead of the blackbody
       halo, streak     colours of the halation and of the lens streak
       glow, ev         bloom amount, exposure in stops
       ca               lens fringes at rest
       map, ink, scan   heat camera, living drawing (moves on twos), scanlines
       strands, loose   how much of the gas is combed out into threads; the loose strands
     ?style=<id> lands in that style (also in frozen frames: ?boom=9&style=glacier). */
  const BASE = {
    temp: LOOK.temp, doppler: LOOK.doppler, gk: 1, pal: 0,
    // the ramp the blackbody walks at this temperature: a glide into a ramp style starts
    // from the same colours, so the brightness only ever moves one way during a switch
    cold: [1.0, 0.22, 0.03], mid: [1.0, 0.58, 0.32], hot: [1.0, 0.86, 0.75],
    halo: [1.0, 0.40, 0.14], streak: [1.0, 0.70, 0.45], glow: LOOK.glow, ev: LOOK.ev,
    ca: 0, map: 0, ink: 0, scan: 0, strands: 1, loose: 1
  };
  const STYLES = [
    { id: 'gargantua', name: 'Gargantua', note: 'amber, as filmed', accent: '#ff7a1a', v: {},
      swatch: 'radial-gradient(circle, #000 0 30%, #ffe2b0 36%, #ff7a1a 52%, #4a1800 70%)' },
    { id: 'glacier', name: 'Glacier', note: 'ice-blue plasma', accent: '#62c6ff',
      v: { pal: 1, cold: [0.004, 0.04, 0.20], mid: [0.03, 0.26, 0.70], hot: [0.85, 0.96, 1.0],
           halo: [0.05, 0.34, 0.85], streak: [0.55, 0.80, 1.0], glow: 1.7, ev: 0.3 },
      swatch: 'radial-gradient(circle, #000 0 30%, #effaff 36%, #3aa0ff 52%, #04205a 70%)' },
    { id: 'doppler', name: 'Doppler', note: 'blue coming, red going', accent: '#8ea2ff',
      v: { pal: 1, doppler: 0.6, gk: 4, cold: [1.0, 0.06, 0.02], mid: [1.0, 0.80, 0.62], hot: [0.18, 0.40, 1.0],
           halo: [0.70, 0.55, 1.0], streak: [0.80, 0.80, 1.0], ev: -0.25 },
      swatch: 'radial-gradient(circle, #000 0 30%, transparent 31%), conic-gradient(from 200deg, #8aa8ff, #fff 25%, #ff8a4a 50%, #c0200a 75%, #8aa8ff)' },
    { id: 'neon', name: 'Neon', note: 'synthwave', accent: '#ff4fb4',
      v: { pal: 1, gk: 3.5, cold: [0.30, 0.02, 1.0], mid: [1.0, 0.05, 0.55], hot: [0.05, 0.90, 1.0],
           halo: [1.0, 0.12, 0.75], streak: [0.30, 0.85, 1.0], glow: 1.4, ev: -0.1, ca: 0.35, scan: 0.7 },
      swatch: 'radial-gradient(circle, #000 0 30%, #a8fdff 36%, #ff2a9a 54%, #4b0bc4 72%)' },
    { id: 'thermal', name: 'Thermal', note: 'through a heat camera', accent: '#ffd21a',
      v: { halo: [1, 1, 1], streak: [1, 1, 1], map: 1 },
      swatch: 'radial-gradient(circle, #000 0 30%, transparent 31%), conic-gradient(#1a0a50, #0057db, #00c7bd, #61e633, #ffd61a, #ff4d0f, #fff, #1a0a50)' },
    { id: 'ink', name: 'Ink', note: 'a living impact frame', accent: '#ff8a3a', v: { ink: 1 },
      swatch: 'radial-gradient(circle, #000 0 30%, #f4ede6 34% 46%, #ff8a3a 48% 66%, #0a0807 68%)' }
  ];
  const copy = (o) => JSON.parse(JSON.stringify(o));
  const styleOf = (s) => Object.assign(copy(BASE), copy(s.v));
  let chosen = Math.max(0, STYLES.findIndex((s) => s.id === params.get('style')));
  const look = copy(BASE);          // what is on screen: the intro always looks like BASE
  let styled = false;               // has the landed black hole taken its style yet?

  /* The settings of explore mode (see the end of the file) sit on top of the style, so a
     new style keeps them: switches for the threads and the loose strands, and factors on
     the glow, the exposure (in stops), the Doppler shift and the speed of the gas. */
  const TWEAK = { strands: true, loose: true, glow: 1, ev: 0, doppler: 1, spin: 1, orbit: false };
  let tweak = copy(TWEAK);
  let custom = null;                // '#rrggbb' while the colour is the visitor's own

  // A style of one colour, built the way Glacier is built from its blue: the ramp runs
  // from a deep shade of it through the colour to near white, the halo and streak in it.
  function colourStyle(hex) {
    const n = parseInt(hex.slice(1), 16);
    let c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.pow(v / 255, 2.2));
    const m = Math.max(...c);
    c = m < 0.002 ? [1, 1, 1] : c.map((v) => v / m);
    return Object.assign(copy(BASE), {
      pal: 1,
      cold: c.map((v) => 0.2 * Math.pow(v, 2.5)),
      mid: c.map((v) => 0.7 * Math.pow(v, 1.6)),
      hot: c.map((v) => 0.85 + 0.15 * v),
      halo: c.map((v) => 0.85 * Math.pow(v, 1.3)),
      streak: c.map((v) => 0.55 + 0.45 * v),
      glow: 1.5, ev: 0.2
    });
  }
  // what the look glides to: the style (or the visitor's colour) with the settings on top
  function compose() {
    const g = custom ? colourStyle(custom) : styleOf(STYLES[chosen]);
    g.strands = tweak.strands ? 1 : 0;
    g.loose = tweak.loose ? 1 : 0;
    g.glow *= tweak.glow;
    g.ev += tweak.ev;
    g.doppler = Math.min(1, g.doppler * tweak.doppler);
    return g;
  }
  let goal = compose();

  // move every number of the look a step towards the goal; snap when it is close
  function glide(dt) {
    const k = 1 - Math.exp(-dt * 7);
    let far = 0;
    for (const key in goal) {
      const g = goal[key];
      if (Array.isArray(g)) {
        for (let i = 0; i < g.length; i++) {
          const d = g[i] - look[key][i];
          look[key][i] += d * k;
          far = Math.max(far, Math.abs(d));
        }
      } else {
        const d = g - look[key];
        look[key] += d * k;
        far = Math.max(far, Math.abs(d) / (key === 'temp' ? 1000 : 1));
      }
    }
    if (far < 0.002) Object.assign(look, copy(goal));
  }

  /* ---------- Render targets ---------- */
  let scene = [], down = [], up = [];
  let fresh = true;
  let settle = 0;
  let warmed = false;
  let shown = null;                // the scene target that holds the picture on screen
  let heldKind = -1, heldAt = 0;   // what that picture is (see frame); -1 = nothing yet

  function rebuild() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cw = Math.max(1, canvas.clientWidth), ch = Math.max(1, canvas.clientHeight);
    canvas.width = Math.max(2, Math.round(cw * dpr));
    canvas.height = Math.max(2, Math.round(ch * dpr));
    const maxDim = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096);
    const sw = Math.min(maxDim, Math.max(8, Math.round(cw * autoScale)));
    const sh = Math.min(maxDim, Math.max(8, Math.round(ch * autoScale)));

    [...scene, ...down, ...up].forEach(freeTarget);
    scene = [makeTarget(sw, sh), makeTarget(sw, sh)];
    down = []; up = [];
    let w = sw, h = sh;
    for (let i = 0; i < 8; i++) {
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
      if (Math.min(w, h) < 3) break;
      down.push(makeTarget(w, h));
    }
    for (let i = 0; i < down.length - 1; i++) up.push(makeTarget(down[i].w, down[i].h));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    fresh = true;
    settle = 30;
    // a held picture is gone with the old targets: have it drawn again
    shown = scene[0];
    heldKind = -1;
  }

  /* ---------- Scroll -> collapse -> implosion -> detonation ---------- */
  let progTarget = 0;
  let prog = 0;
  let flow = 0;         // accumulated inward flow for the intro streaks
  let story = null;     // seconds since the implosion started, on the story clock (null = not yet)
  let exploded = false;
  let landed = false;

  function readScroll() {
    if (story !== null) return;
    const max = intro.offsetHeight - window.innerHeight;
    progTarget = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 1;
  }
  window.addEventListener('scroll', readScroll, { passive: true });

  function trigger() {
    if (story !== null) return;
    story = 0;
    progTarget = 1;
    root.classList.add('is-charging');
  }
  skipBtn.addEventListener('click', () => trigger());

  function onDetonate() {
    exploded = true;
    root.classList.add('is-exploded');
    // Hidden behind the impact frames: drop the tall scroll area so the page starts at the hero
    setTimeout(() => {
      root.classList.add('intro-done');
      window.scrollTo(0, 0);
    }, 120);
  }

  // The cut to the ray-traced picture: the name lands in the same frame.
  function onLand() {
    landed = true;
    root.classList.add('is-landed');
  }

  /* ---------- Mouse parallax ---------- */
  const target = { x: 0, y: 0 };
  const mouse = { x: 0, y: 0 };
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || exploring) return;
    target.x = (e.clientX / window.innerWidth) * 2 - 1;
    target.y = -((e.clientY / window.innerHeight) * 2 - 1);
  });

  /* ---------- Explore mode: the camera (the way in and the panel are at the end) ----------
     view is the visitor's camera; it eases towards its targets (t*) so a drag or a zoom
     glides. ex runs 0..1 into explore mode and back, and blends the page's camera and
     framing into the visitor's (see drawTrace). */
  const VIEW = { pitchMax: 1.4, near: 7, far: 40 };
  const view = { yaw: 0, pitch: 0, dist: HOME.dist, ty: 0, tp: 0, td: HOME.dist };
  const pan = { x: 0, y: 0, tx: 0, ty: 0 };   // the hole's place on screen, in fractions of the frame
  let exploring = false, exploreAsked = false, ex = 0;
  const exEase = () => ex * ex * (3 - 2 * ex);
  function moveView(dt) {
    if (exploring && tweak.orbit) view.ty += dt * 0.12;
    const k = reduceMotion || debug ? 1 : 1 - Math.exp(-dt * 12);
    view.yaw += (view.ty - view.yaw) * k;
    view.pitch += (view.tp - view.pitch) * k;
    view.dist += (view.td - view.dist) * k;
    pan.x += (pan.tx - pan.x) * k;
    pan.y += (pan.ty - pan.y) * k;
    const to = exploring ? 1 : 0;
    ex = reduceMotion || debug ? to : ex + (to - ex) * (1 - Math.exp(-dt * 3.5));
    if (Math.abs(ex - to) < 0.001) ex = to;
  }

  /* ---------- Frame loop ---------- */
  const halton = (i, b) => {
    let f = 1, r = 0;
    while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
    return r;
  };
  function bindTex(unit, tex, loc) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc, unit);
  }
  const pullSpeed = (p, c) => 0.5 + 2.2 * p * p * (3 - 2 * p) + 16 * c * c;

  let start = performance.now();
  let last = start;
  let simTime = 0;
  let orbitYaw = 0;
  let frameNo = 0;
  let cur = 0;
  let acc = 0, accN = 0;
  let wasTraced = false;
  let lastP = -1;
  let running = true;
  let raf = 0;                     // the pending frame request
  let pendingResize = true;
  const prevCam = { yaw: 0, pitch: 0, dist: 0, roll: 0 };
  const prevShift = { x: 0, y: 0 };

  if (reduceMotion) {
    story = 60;               // skip straight to the settled black hole
    exploded = landed = true;
    prog = progTarget = 1;
    finishIntro();
  }
  if (debug) {
    const t0 = isNaN(dbgStill) ? 6 : dbgStill;
    start = performance.now() - t0 * 1000;
    simTime = t0 * 2.6;
    if (!isNaN(dbgProg)) prog = progTarget = dbgProg;
    if (!isNaN(dbgCharge)) { prog = progTarget = 1; root.classList.add('is-charging'); }
    if (!isNaN(dbgBoom)) {
      prog = progTarget = 1;
      exploded = true;
      landed = dbgBoom >= CUT.land;
      finishIntro();
      if (!landed) root.classList.remove('is-landed');
    }
    flow = t0 * pullSpeed(prog, 0) + (isNaN(dbgCharge) ? 0 : 5 * dbgCharge * dbgCharge * dbgCharge);
    // freeze the CSS animations at the same moment as the canvas: the name and the nav
    // start theirs at the landing, everything else at load
    const cssAt = (isNaN(dbgBoom) ? t0 : Math.max(0, dbgBoom - CUT.land)) * 1000;
    requestAnimationFrame(() => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = cssAt; }));
  }

  new ResizeObserver(() => { pendingResize = true; }).observe(canvas);
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running && !debug) {
      last = performance.now();
      // the request that was pending when the tab was hidden is still alive: replace it,
      // or every return to the tab would leave one more frame loop running
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    }
  });

  // Where the black hole sits in a w x h frame, in the uv units of the ray tracer (1 = den / 2
  // pixels). Wide screens get it off-axis, right of the centre, which leaves the lower left
  // empty for the name. On a phone it stays centred, sits higher and is rolled further, so
  // the disk still runs corner to corner.
  function framing(w, h) {
    const wide = Math.min(1, Math.max(0, (w / h - 1) / 0.6));
    return {
      den: Math.min(h, w / 1.4),
      x: 0.42 * wide,
      y: 0.5 - 0.42 * wide,
      roll: HOME.roll + 0.2 * (1 - wide)
    };
  }
  // The shift (in framing units) that puts the black hole where it goes in a w x h frame:
  // the page's framing, or in explore mode the middle of whatever the panel leaves free.
  function shiftOf(w, h, fr) {
    const e = exEase();
    return {
      x: fr.x * (1 - e) + e * 2 * pan.x * w / fr.den,
      y: fr.y * (1 - e) + e * 2 * pan.y * h / fr.den
    };
  }

  // Ray-trace the black hole into S for story time b (seconds after the detonation).
  // The camera is at its resting place from the first frame on: the arrival is sold by the
  // cut and by the recoil, not by a move. It lands a little too close, rolled and hot,
  // and springs back within a few tenths of a second.
  function drawTrace(S, H, b) {
    const tau = Math.max(0, b - CUT.land);
    const hit = Math.exp(-tau * 9) * Math.cos(tau * 14);    // 1 at the cut, one small rebound, then rest
    const fr = framing(S.w, S.h);
    let cam = {
      yaw: HOME.yaw + orbitYaw + mouse.x * 0.25,
      pitch: Math.min(1.45, HOME.pitch + mouse.y * 0.05),
      dist: HOME.dist * (1 - 0.06 * hit),
      roll: fr.roll + 0.035 * hit
    };
    // explore mode: from the page's camera to the visitor's, level, the black hole centred.
    // The yaw goes the short way round, however far the visitor has spun it.
    const e = exEase();
    if (e > 0) {
      let dy = view.yaw - cam.yaw;
      dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
      cam = {
        yaw: cam.yaw + dy * e,
        pitch: cam.pitch + (view.pitch - cam.pitch) * e,
        dist: cam.dist + (view.dist - cam.dist) * e,
        roll: cam.roll * (1 - e)
      };
    }
    // the framing moves the picture too (explore mode slides it out from under the panel)
    const sh = shiftOf(S.w, S.h, fr);
    const motion = Math.abs(cam.yaw - prevCam.yaw) + Math.abs(cam.pitch - prevCam.pitch) +
      Math.abs(cam.roll - prevCam.roll) + Math.abs(cam.dist - prevCam.dist) / cam.dist +
      Math.abs(sh.x - prevShift.x) + Math.abs(sh.y - prevShift.y);
    Object.assign(prevCam, cam);
    Object.assign(prevShift, sh);

    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const pos = [cam.dist * cp * cy, cam.dist * sp, cam.dist * cp * sy];
    const f = [-cp * cy, -sp, -cp * sy];
    let r = [-f[2], 0, f[0]];
    const rl = Math.hypot(r[0], r[2]) || 1;
    r = [r[0] / rl, 0, r[2] / rl];
    let u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    // Dutch tilt: roll the basis about the view axis
    const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
    [r, u] = [r.map((v, i) => v * cr + u[i] * sr), u.map((v, i) => v * cr - r[i] * sr)];

    const tanHalf = Math.tan(22.5 * Math.PI / 180);
    // no history while the landing is changing every pixel
    const blend = (fresh || b < CUT.land + 1.3) ? 1.0 : (motion > 0.002 ? 0.9 : (motion > 0.0001 ? 0.62 : 0.4));
    fresh = false;

    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fbo);
    gl.viewport(0, 0, S.w, S.h);
    gl.useProgram(pTrace.p);
    const U = pTrace.u;
    gl.uniform2f(U.uRes, S.w, S.h);
    gl.uniform1f(U.uDen, fr.den);
    const j = (frameNo % 8) + 1;
    if (blend < 1) gl.uniform2f(U.uJitter, halton(j, 2) - 0.5, halton(j, 3) - 0.5);
    else gl.uniform2f(U.uJitter, 0, 0);
    gl.uniform3f(U.uCamPos, pos[0], pos[1], pos[2]);
    gl.uniformMatrix3fv(U.uCam, false, [r[0], r[1], r[2], u[0], u[1], u[2], f[0], f[1], f[2]]);
    gl.uniform1f(U.uTanHalf, tanHalf);
    gl.uniform1f(U.uTime, simTime);
    gl.uniform1f(U.uDoppler, look.doppler);
    gl.uniform1f(U.uTemp, look.temp * (1 + 0.1 * Math.exp(-tau * 5)));    // born hotter, cools to amber
    gl.uniform1f(U.uGk, look.gk);
    gl.uniform1f(U.uPal, look.pal);
    gl.uniform3fv(U.uCold, look.cold);
    gl.uniform3fv(U.uMid, look.mid);
    gl.uniform3fv(U.uHot, look.hot);
    // the threads comb out of the gas once the landing has settled: the reveal drawings,
    // made of the picture at the landing, never have them
    const comb = Math.min(1, Math.max(0, (tau - 0.35) / 1.25));
    gl.uniform1f(U.uStrands, look.strands * comb * comb * (3 - 2 * comb));
    gl.uniform1f(U.uLoose, look.loose * comb * comb * (3 - 2 * comb));
    gl.uniform1f(U.uStep, LOOK.step);
    gl.uniform1i(U.uMaxSteps, LOOK.maxSteps);
    gl.uniform1f(U.uPix, 2 * tanHalf / fr.den);
    gl.uniform1f(U.uBlend, blend);
    gl.uniform2f(U.uShift, sh.x, sh.y);
    bindTex(0, H.tex, U.uHistory);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function frame(now) {
    if (!running) return;
    if (!debug) raf = requestAnimationFrame(frame);

    const rawDt = (now - last) / 1000;
    last = now;
    const dt = Math.min(rawDt, 0.1);
    const t = (now - start) / 1000;

    if (pendingResize) {
      pendingResize = false;
      rebuild();
    }

    /* where are we in the story? After the trigger the story clock advances by one film
       frame per rendered frame at most: a slow or stalling device plays the cut a little
       slower instead of jumping over an impact frame. */
    if (story !== null && !debug) story += Math.min(Math.max(rawDt, 0), MAX_STEP);
    let charge = 0, boom = -1;
    if (story !== null) {
      charge = Math.min(1, story / IMPLODE);
      boom = story - IMPLODE;
    }
    if (debug) {
      if (!isNaN(dbgCharge)) charge = dbgCharge;
      if (!isNaN(dbgBoom)) { charge = 1; boom = dbgBoom; }
    } else {
      prog += (progTarget - prog) * (1 - Math.exp(-dt * 4.5));
      if (story === null && prog > 0.985) trigger();
      flow += dt * pullSpeed(prog, charge);
      // the newborn disk spins fast, then settles
      const spin = boom >= CUT.land ? 1 + 4 * Math.exp(-(boom - CUT.land) * 3) : 1;
      simTime += dt * (reduceMotion ? 0.4 : 2.6 * spin) * tweak.spin;
      if (!reduceMotion) orbitYaw += dt * 0.022;
      const k = 1 - Math.exp(-dt * (reduceMotion ? 0.6 : 2.0));
      mouse.x += (target.x + Math.sin(t * 0.13) * 0.25 - mouse.x) * k;
      mouse.y += (target.y + Math.sin(t * 0.09) * 0.2 - mouse.y) * k;
    }
    if (boom >= 0 && !exploded) onDetonate();
    if (boom >= CUT.land && !landed) onLand();
    if (exploreAsked && landed && boom >= CUT.land + 0.5) { exploreAsked = false; enterExplore(); }
    moveView(dt);

    // the style: taken in one go at the landing (it is part of the cut), glided after that
    if (landed && !styled) {
      styled = true;
      Object.assign(look, copy(goal));
      root.style.setProperty('--accent', accent());
    } else if (styled) glide(dt);

    const p = Math.round(prog * 1000) / 1000;
    if (p !== lastP) { root.style.setProperty('--p', p); lastP = p; }

    /* warm up the ray tracer on a few pixels so the reveal doesn't stall on a shader compile */
    if (!warmed) {
      warmed = true;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, 2, 2);
      drawTrace(scene[cur], scene[1 - cur], 1000);
      gl.disable(gl.SCISSOR_TEST);
      fresh = true;
    }

    /* What is on screen: the render, or a drawing (cut 1-6)? And which picture do the
       scene targets have to hold for it (kind, at)?
         0  the singularity, redrawn every frame
         1  nothing: the detonation drawings do not look at the scene
         2  the fireball
         3  the ray-traced black hole at story time `at`. During the reveal that is one
            picture, traced once for the moment of the landing and held (hit-stop) while
            three drawings are made of it; after the landing it moves on twos for a few
            drawings, then runs free. */
    let cut = 0, kind = 0, at = t;
    if (boom >= CUT.land) {
      const n = Math.floor((boom - CUT.land) / TWOS);
      // the living drawing moves on twos for as long as it is on screen
      kind = 3; at = n < CUT.twos || goal.ink > 0.5 ? CUT.land + n * TWOS : boom;
    } else if (boom >= CUT.reveal[0]) {
      kind = 3; at = CUT.land; cut = 4 + beat(CUT.reveal, boom);
    } else if (boom >= CUT.fire) {
      kind = 2; at = boom - CUT.fire;
    } else if (boom >= 0) {
      kind = 1; at = 0; cut = 1 + beat(CUT.blast, boom);
    }
    const redraw = kind !== 1 && (kind !== heldKind || at !== heldAt);
    heldKind = kind; heldAt = at;

    if (redraw) {
      const S = scene[cur], H = scene[1 - cur];

      /* 1. scene */
      if (kind === 3) {
        drawTrace(S, H, at);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, S.fbo);
        gl.viewport(0, 0, S.w, S.h);
        gl.useProgram(pIntro.p);
        const U = pIntro.u;
        gl.uniform2f(U.uRes, S.w, S.h);
        gl.uniform1f(U.uTime, t);
        gl.uniform1f(U.uFlow, flow);
        gl.uniform1f(U.uProg, prog);
        gl.uniform1f(U.uCharge, charge);
        gl.uniform1f(U.uBlast, kind === 2 ? at : -1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      /* 2. bloom: downsample chain, then upsample and accumulate */
      gl.useProgram(pDown.p);
      let U = pDown.u;
      let src = S;
      for (let i = 0; i < down.length; i++) {
        const d = down[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, d.fbo);
        gl.viewport(0, 0, d.w, d.h);
        bindTex(0, src.tex, U.uTex);
        gl.uniform2f(U.uTexel, 1 / src.w, 1 / src.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        src = d;
      }
      gl.useProgram(pUp.p);
      U = pUp.u;
      let low = down[down.length - 1];
      for (let i = down.length - 2; i >= 0; i--) {
        const tt = up[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, tt.fbo);
        gl.viewport(0, 0, tt.w, tt.h);
        bindTex(0, low.tex, U.uLow);
        bindTex(1, down[i].tex, U.uHigh);
        gl.uniform2f(U.uTexel, 1 / low.w, 1 / low.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        low = tt;
      }

      shown = S;
      cur = 1 - cur;
    }

    /* 3. film grade to screen, or an impact frame. Runs every frame, also while the scene
       is held: the drawings, the shake and the grain are made here. */
    const bloomTop = up.length ? up[0] : down[0];
    const gi = Math.max(0, Math.min(3, up.length - 1));  // the wide glow starts four levels down
    const glowTex = up.length ? up[gi] : down[0];
    const chain = (n) => (1 - Math.pow(SPREAD, n)) / (1 - SPREAD);   // total weight of n bloom levels
    const tau = boom - CUT.land;                        // seconds since the landing
    const fr = framing(canvas.width, canvas.height);
    const toP = fr.den / (2 * Math.min(canvas.width, canvas.height));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(pComp.p);
    const U = pComp.u;
    bindTex(0, shown.tex, U.uScene);
    bindTex(1, bloomTop.tex, U.uBloomTex);
    bindTex(2, glowTex.tex, U.uGlowTex);
    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform2f(U.uGlowTexel, 1 / glowTex.w, 1 / glowTex.h);
    gl.uniform1f(U.uBloomAmt, look.glow * 0.5 / chain(down.length));
    gl.uniform1f(U.uGlowAmt, look.glow / chain(up.length ? down.length - gi : 1));
    gl.uniform1f(U.uExposure, Math.pow(2, look.ev));
    gl.uniform3fv(U.uHalo, look.halo);
    gl.uniform3fv(U.uStreak, look.streak);
    gl.uniform1f(U.uCA, look.ca);
    gl.uniform1f(U.uMap, look.map);
    gl.uniform1f(U.uInk, look.ink);
    gl.uniform1f(U.uScan, look.scan);
    gl.uniform1f(U.uSeed, reduceMotion ? 0 : (frameNo % 64) * 7.31);
    gl.uniform1f(U.uFade, Math.min(1, Math.max(0, t / 1.2)));
    gl.uniform1i(U.uCut, cut);
    const holeAt = shiftOf(canvas.width, canvas.height, fr);
    gl.uniform2f(U.uFocus, holeAt.x * toP, holeAt.y * toP);
    gl.uniform1f(U.uKick, tau >= 0 ? Math.exp(-tau * 6) : 0);
    // letterbox: 2.39:1 where the screen allows it, closing in during the implosion and
    // gone, in one cut, when the black hole lands
    const barMax = Math.min(0.125, Math.max(0, (1 - canvas.width / canvas.height / 2.39) / 2));
    const bq = Math.min(1, (boom >= 0 ? IMPLODE + boom : charge * IMPLODE) / BARS);
    gl.uniform1f(U.uBars, boom < CUT.land ? barMax * bq * bq * (3 - 2 * bq) : 0);
    // shake: a wobble after the landing that dies within a few drawings. It follows the
    // time of the picture, not of the frame, so it moves on twos with it: every drawing
    // sits still while it is held.
    const ta = kind === 3 && cut === 0 ? at - CUT.land : 0;
    const sh = 0.012 * Math.exp(-ta * 7);
    gl.uniform2f(U.uShake, sh * Math.sin(ta * 26), sh * Math.sin(ta * 19));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    frameNo++;

    /* adaptive resolution for the ray tracer: only frames that follow a traced frame say
       anything about its cost */
    if (boom >= 0 && rawDt < 0.25) {
      if (settle > 0) settle--;
      else if (wasTraced) { acc += rawDt; accN++; }
    }
    wasTraced = redraw && kind === 3;
    if (accN >= 45) {
      const ms = acc / accN * 1000;
      acc = 0; accN = 0;
      if (ms > 22 && autoScale > 0.45) {
        autoScale = Math.max(0.45, autoScale * (ms > 40 ? 0.7 : 0.85));
        rebuild();
      }
    }
  }

  /* ---------- The style picker: a row of swatches that arrives after the nav ---------- */
  const picker = document.createElement('div');
  picker.className = 'styles';
  picker.setAttribute('role', 'radiogroup');
  picker.setAttribute('aria-label', 'Style of the black hole');
  const label = document.createElement('p');
  label.className = 'styles__label';
  label.setAttribute('aria-hidden', 'true');
  const labelName = document.createElement('b');
  const labelNote = document.createElement('span');
  label.append(labelName, labelNote);
  const row = document.createElement('div');
  row.className = 'styles__row';
  const preview = (i) => {
    labelName.textContent = i < 0 ? 'Your colour' : STYLES[i].name;
    labelNote.textContent = i < 0 ? custom : STYLES[i].note;
  };
  const accent = () => custom || STYLES[chosen].accent;
  // a style (i >= 0) or the visitor's own colour (i = -1, hex): the picker under the name
  // and the swatches in the explore panel show the same choice
  function choose(i, hex) {
    if (i >= 0) { chosen = i; custom = null; } else custom = hex;
    goal = compose();
    if (styled) root.style.setProperty('--accent', accent());
    const on = custom ? -1 : chosen;
    [buttons, panelSwatches].forEach((set) => set.forEach((b, j) => {
      b.setAttribute('aria-checked', String(j === on));
      b.tabIndex = j === (on < 0 ? chosen : on) ? 0 : -1;
    }));
    preview(on);
    syncPanel();
  }
  const buttons = STYLES.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'styles__swatch';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', s.name + ': ' + s.note);
    b.title = s.name;
    b.style.setProperty('--sw', s.swatch);
    b.style.setProperty('--ac', s.accent);
    b.addEventListener('click', () => choose(i));
    b.addEventListener('pointerenter', () => preview(i));
    b.addEventListener('pointerleave', () => preview(custom ? -1 : chosen));
    row.appendChild(b);
    return b;
  });
  picker.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const i = (chosen + d + STYLES.length) % STYLES.length;
    choose(i);
    buttons[i].focus();
  });
  picker.append(label, row);
  document.querySelector('.stage').appendChild(picker);

  /* ---------- Explore mode: the way in, and the panel ----------
     Up up down down left right left right A B (or B A; on a touch screen, swipe the eight
     arrows and tap twice) hides the page and hands the black hole over: drag to turn it,
     wheel or pinch to zoom, arrow keys and + - as well, a double click puts the camera
     back. A panel sets the colour, the threads and the gas; H hides it, Esc leaves.
     Typed before the landing, the code skips the intro and opens once it has landed. */
  const CODE = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight'];
  const ENDS = ['a b', 'b a', 'tap tap'];
  let heard = [];
  function hear(token) {
    heard = heard.concat(token).slice(-10);
    if (heard.length === 10 && heard.slice(0, 8).join() === CODE.join() && ENDS.includes(heard.slice(8).join(' '))) {
      heard = [];
      if (landed) enterExplore();
      else { exploreAsked = true; trigger(); }
    }
  }

  const el = (tag, cls, attrs) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    for (const k in attrs || {}) n.setAttribute(k, attrs[k]);
    return n;
  };
  const shell = el('div', 'explore');            // the surface that takes the drags
  shell.hidden = true;
  const panel = el('section', 'explore__panel', { 'aria-label': 'Black hole settings', tabindex: '-1' });
  const head = el('div', 'explore__head');
  const title = el('h2', 'explore__title');
  title.textContent = 'Black hole';
  const hideBtn = el('button', 'explore__icon', { type: 'button', 'aria-label': 'Hide the settings (H)', title: 'Hide (H)' });
  hideBtn.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10"/></svg>';
  const closeBtn = el('button', 'explore__icon', { type: 'button', 'aria-label': 'Back to the page (Esc)', title: 'Back to the page (Esc)' });
  closeBtn.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  head.append(title, hideBtn, closeBtn);

  // colour: the six styles, and a well for the visitor's own
  const colours = el('div', 'explore__colours', { role: 'radiogroup', 'aria-label': 'Colour' });
  const panelSwatches = STYLES.map((st, i) => {
    const b = el('button', 'styles__swatch', { type: 'button', role: 'radio', 'aria-label': st.name + ': ' + st.note, title: st.name });
    b.style.setProperty('--sw', st.swatch);
    b.style.setProperty('--ac', st.accent);
    b.addEventListener('click', () => choose(i));
    colours.appendChild(b);
    return b;
  });
  colours.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const i = (chosen + d + STYLES.length) % STYLES.length;
    choose(i);
    panelSwatches[i].focus();
  });
  const well = el('label', 'explore__well', { title: 'Your own colour' });
  const wellInput = el('input', '', { type: 'color', 'aria-label': 'Your own colour' });
  wellInput.addEventListener('input', () => choose(-1, wellInput.value));
  well.appendChild(wellInput);
  colours.appendChild(well);
  const colourRow = el('div', 'explore__row explore__row--colour');
  const colourName = el('span');
  colourName.textContent = 'Colour';
  colourRow.append(colourName, colours);

  const syncs = [];
  function toggle(name, key) {
    const row = el('label', 'explore__row explore__switch');
    const t = el('span');
    t.textContent = name;
    const i = el('input', '', { type: 'checkbox', role: 'switch' });
    i.addEventListener('change', () => { tweak[key] = i.checked; goal = compose(); });
    row.append(t, i);
    syncs.push(() => { i.checked = tweak[key]; });
    return row;
  }
  function slider(name, key, min, max, step, fmt) {
    const row = el('label', 'explore__row explore__slider');
    const t = el('span');
    t.textContent = name;
    const out = el('output', '', { 'aria-hidden': 'true' });
    const i = el('input', '', { type: 'range', min, max, step });
    const show = () => {
      out.textContent = fmt(tweak[key]);
      i.setAttribute('aria-valuetext', fmt(tweak[key]));
    };
    i.addEventListener('input', () => { tweak[key] = parseFloat(i.value); goal = compose(); show(); });
    row.append(t, out, i);
    syncs.push(() => { i.value = tweak[key]; show(); });
    return row;
  }
  const pct = (v) => Math.round(v * 100) + '%';

  const resetViewBtn = el('button', 'explore__button', { type: 'button' });
  resetViewBtn.textContent = 'Reset view';
  const resetAllBtn = el('button', 'explore__button', { type: 'button' });
  resetAllBtn.textContent = 'Reset all';
  const buttonsRow = el('div', 'explore__buttons');
  buttonsRow.append(resetViewBtn, resetAllBtn);
  const help = el('p', 'explore__help');
  help.textContent = window.matchMedia('(pointer: coarse)').matches
    ? 'Drag to turn it, pinch to zoom, double-tap to reset. \u00d7 takes you back.'
    : 'Drag to turn it, scroll to zoom, double-click to reset. H hides this panel, Esc leaves.';

  panel.append(head, colourRow,
    toggle('Threads', 'strands'),
    toggle('Loose strands', 'loose'),
    slider('Glow', 'glow', 0, 2.5, 0.05, pct),
    slider('Brightness', 'ev', -2, 2, 0.1, (v) => (v > 0.04 ? '+' : '') + v.toFixed(1)),
    slider('Doppler', 'doppler', 0, 2, 0.05, pct),
    slider('Spin', 'spin', 0, 3, 0.05, (v) => v.toFixed(1) + '\u00d7'),
    toggle('Auto-orbit', 'orbit'),
    buttonsRow, help);
  const gear = el('button', 'explore__gear', { type: 'button', 'aria-label': 'Show the settings (H)', title: 'Settings (H)' });
  gear.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>';
  shell.append(panel, gear);
  document.body.appendChild(shell);

  function syncPanel() {
    syncs.forEach((f) => f());
    wellInput.value = accent();
    well.classList.toggle('is-on', !!custom);
    if (custom) well.style.setProperty('--mine', custom);
  }
  function showPanel(on) {
    const back = !on && panel.contains(document.activeElement);
    panel.hidden = !on;
    gear.hidden = on;
    shell.classList.toggle('has-panel', on);
    if (back) gear.focus({ preventScroll: true });
    aim();
    wake();
  }
  // move the black hole out from under the panel: into the space beside it, or above it on
  // a phone, where the panel is a sheet along the bottom
  function aim() {
    pan.tx = pan.ty = 0;
    if (!exploring || panel.hidden) return;
    const r = panel.getBoundingClientRect(), w = window.innerWidth, h = window.innerHeight;
    if (r.top > h * 0.3) pan.ty = (h - r.top) / (2 * h);
    else if (r.left > w * 0.3) pan.tx = -(w - r.left) / (2 * w);
  }
  window.addEventListener('resize', aim);

  function enterExplore() {
    if (exploring) return;
    exploring = true;
    // start from where the page's camera is, so nothing jumps
    view.yaw = view.ty = HOME.yaw + orbitYaw + mouse.x * 0.25;
    view.pitch = view.tp = Math.min(VIEW.pitchMax, HOME.pitch + mouse.y * 0.05);
    view.dist = view.td = HOME.dist;
    root.classList.remove('is-returned');
    root.classList.add('is-explore');
    shell.hidden = false;
    showPanel(true);
    panel.focus({ preventScroll: true });
  }
  function leaveExplore() {
    if (!exploring) return;
    exploring = false;
    pointers.clear();
    shell.classList.remove('is-dragging');
    if (shell.contains(document.activeElement)) document.activeElement.blur();
    shell.hidden = true;
    root.classList.remove('is-explore');
    root.classList.add('is-returned');
  }
  const clampPitch = (p) => Math.max(-VIEW.pitchMax, Math.min(VIEW.pitchMax, p));
  const zoomBy = (f) => { view.td = Math.max(VIEW.near, Math.min(VIEW.far, view.td * f)); };
  function resetView() {
    const home = HOME.yaw + orbitYaw;
    view.ty += home - view.ty - Math.round((home - view.ty) / (2 * Math.PI)) * 2 * Math.PI;
    view.tp = HOME.pitch;
    view.td = HOME.dist;
  }
  hideBtn.addEventListener('click', () => showPanel(false));
  gear.addEventListener('click', () => { showPanel(true); panel.focus({ preventScroll: true }); });
  closeBtn.addEventListener('click', leaveExplore);
  resetViewBtn.addEventListener('click', resetView);
  resetAllBtn.addEventListener('click', () => { tweak = copy(TWEAK); choose(0); resetView(); });

  // drag to turn, wheel or pinch to zoom; only on the open surface, not on the panel
  const pointers = new Map();
  let pinch = 0;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  shell.addEventListener('pointerdown', (e) => {
    if (e.target !== shell) return;
    shell.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch = pointers.size === 2 ? spread() : 0;
    shell.classList.add('is-dragging');
  });
  shell.addEventListener('pointermove', (e) => {
    wake();
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 1) {
      const k = Math.PI / Math.min(window.innerWidth, window.innerHeight);   // across the short side: half a turn
      view.ty += dx * k;
      view.tp = clampPitch(view.tp + dy * k);
    } else if (pointers.size === 2) {
      const d = spread();
      if (pinch > 0 && d > 0) zoomBy(pinch / d);
      pinch = d;
    }
  });
  let lastTap = { at: -1e9, x: 0, y: 0 }, tapFrom = null;
  shell.addEventListener('pointerdown', (e) => {
    if (e.target === shell) tapFrom = { x: e.clientX, y: e.clientY, at: e.timeStamp };
  });
  const lift = (e) => {
    if (e.type === 'pointerup' && e.pointerType !== 'mouse' && tapFrom && pointers.size === 1 &&
        e.timeStamp - tapFrom.at < 300 && Math.hypot(e.clientX - tapFrom.x, e.clientY - tapFrom.y) < 12) {
      if (e.timeStamp - lastTap.at < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
        resetView();
        lastTap.at = -1e9;
      } else lastTap = { at: e.timeStamp, x: e.clientX, y: e.clientY };
    }
    pointers.delete(e.pointerId);
    pinch = pointers.size === 2 ? spread() : 0;
    if (!pointers.size) shell.classList.remove('is-dragging');
  };
  shell.addEventListener('pointerup', lift);
  shell.addEventListener('pointercancel', lift);
  shell.addEventListener('wheel', (e) => {
    if (e.target !== shell) return;
    e.preventDefault();
    zoomBy(Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)));
  }, { passive: false });
  shell.addEventListener('dblclick', (e) => { if (e.target === shell) resetView(); });

  // with the panel hidden, the gear and the cursor get out of the way when nothing moves
  let idle = 0;
  function wake() {
    shell.classList.remove('is-idle');
    clearTimeout(idle);
    idle = setTimeout(() => shell.classList.add('is-idle'), 2500);
  }

  window.addEventListener('keydown', (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!e.repeat) hear(k);
    if (!exploring) return;
    if (k === 'Escape') { leaveExplore(); return; }
    if (k === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      showPanel(panel.hidden);
      if (!panel.hidden) panel.focus({ preventScroll: true });
      return;
    }
    const t = e.target;
    if (t instanceof HTMLInputElement || (t instanceof HTMLElement && t.closest('[role=radiogroup]'))) return;
    const turn = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[k];
    if (turn) {
      e.preventDefault();
      view.ty += turn[0] * 0.15;
      view.tp = clampPitch(view.tp + turn[1] * 0.1);
    }
    if (k === '+' || k === '=') zoomBy(1 / 1.15);
    if (k === '-' || k === '_') zoomBy(1.15);
  });
  // the code on a touch screen: a swipe is an arrow, a short touch that stays put a tap.
  // Timed by the events' own time stamps (when the finger moved, not when a busy page got
  // round to it).
  let touch0 = null;
  window.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    touch0 = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: e.timeStamp } : null;
  }, { passive: true });
  window.addEventListener('touchend', (e) => {
    if (!touch0 || exploring || e.touches.length) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch0.x, dy = t.clientY - touch0.y, far = Math.hypot(dx, dy);
    if (far > 40) hear(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : (dy > 0 ? 'ArrowDown' : 'ArrowUp'));
    else if (far < 12 && e.timeStamp - touch0.at < 350) hear('tap');
    touch0 = null;
  }, { passive: true });
  window.addEventListener('touchcancel', () => { touch0 = null; }, { passive: true });
  if (params.has('explore')) exploreAsked = true;

  choose(chosen);

  raf = requestAnimationFrame(frame);
})();
