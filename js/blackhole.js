/*
 * Front page scene (WebGL 2). One HDR pipeline for everything:
 *
 *     scene (intro OR ray tracer)  ->  bloom chain  ->  tone map to screen
 *
 * The story, in order:
 *
 *   1. Singularity — a tiny glowing point that keeps pulling in streaks of
 *      light and dust. Scrolling makes it shrink and pull harder.
 *   2. Implosion   — at the end of the scroll a front sweeps inward and
 *      swallows all the light into a pin point. A beat of darkness.
 *   3. Detonation  — a white-hot fireball that cools to amber, rays, sparks,
 *      camera shake. The new world only exists behind the fireball front.
 *   4. Formation   — as the fire thins out the black hole is already there.
 *      A ring of fire races outward through the disk plane and ignites the
 *      accretion disk behind it, while the camera sweeps from a top-down
 *      view (the spiral of the intro) to the edge-on view and everything
 *      cools down.
 *   5. Gargantua   — ray-traced Schwarzschild black hole with a blackbody
 *      disk, relativistic Doppler beaming and temporal accumulation.
 *
 * Debug / screenshot params (render one frozen frame):
 *   ?prog=0.5      singularity at 50% collapse
 *   ?charge=0.6    60% through the implosion
 *   ?boom=0.4      0.4s after the detonation (?boom=9 = settled)
 *   ?still=6       time (seconds) to freeze at; combine with the above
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

  const finishIntro = () => root.classList.add('is-charging', 'is-exploded', 'intro-done');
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
  let hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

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
`;

  /* ----- Acts 1-2: the singularity and its implosion (2D, HDR) ----- */
  const INTRO = HEAD + `
out vec4 o;
uniform vec2  uRes;
uniform float uTime;    // seconds since load
uniform float uFlow;    // accumulated inward flow (integral of the pull speed)
uniform float uProg;    // 0..1 collapse, scroll driven
uniform float uCharge;  // 0..1 implosion, time driven

float vn2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x),
             mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
}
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

void main(){
  float minRes = min(uRes.x, uRes.y);
  float px = 1.0 / minRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / minRes;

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
  float ember = 1.0 - smoothstep(0.86, 0.97, c);   // the last glow dies: a beat of darkness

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

  /* ----- Acts 3-5: detonation, formation, Gargantua -----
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
uniform float uStep;
uniform int uMaxSteps;
uniform float uPix;
uniform float uBlend;
uniform float uShift;    // vertical framing offset
uniform float uBoom;     // seconds since the detonation
uniform float uWave;     // radius of the ignition wave in the disk plane
uniform float uWaveAmp;  // its strength (0 once everything has settled)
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

vec4 disk(vec3 p, vec3 rd){
  float r = length(p.xz);
  bool waveOn = uWaveAmp > 0.002;
  if (r < (waveOn ? 1.3 : RIN) || r > (waveOn ? max(ROUT, uWave + 5.0) : ROUT)) return vec4(0.0);

  // Relativistic Doppler + gravitational redshift of the orbiting gas.
  float rr = max(r, RIN);
  vec3 vel = vec3(p.z, 0.0, -p.x) / r;
  float beta = sqrt(0.5 / (rr - 1.0));
  float gam = inversesqrt(1.0 - beta * beta);
  float g = sqrt(1.0 - 1.0 / rr) / (gam * (1.0 - beta * dot(vel, -rd)));
  g = mix(1.0, g, uDoppler);
  float g2 = g * g;

  vec4 res = vec4(0.0);

  if (r >= RIN && r <= ROUT) {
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

    // Formation: the disk only exists behind the ignition wave, and is
    // still glowing hot where the wave has just passed.
    float lit = 1.0 - smoothstep(uWave - 0.8, uWave + 0.2, r);
    float heat = uWaveAmp * exp(-max(uWave - r, 0.0) / 2.5);
    Tl *= 1.0 + 0.35 * heat;
    I *= 1.0 + 0.7 * heat;
    alpha *= lit;

    res = vec4(blackbody(Tl * g) * I * alpha, alpha);
  }

  if (waveOn) {
    // The ignition wave itself: a ring of fire racing outward through the disk plane.
    float w = 0.25 + 0.03 * uWave;
    float band = exp(-pow((r - uWave) / w, 2.0));
    band *= 0.55 + 0.9 * vnoise(vec3(p.xz * 0.9, uTime * 0.3));
    float a2 = clamp(band * uWaveAmp, 0.0, 1.0) * 0.7;
    vec3 wc = blackbody(uTemp * 1.1 * g) * band * uWaveAmp * 4.0 * g2 * g2;
    res = vec4(wc + res.rgb * (1.0 - a2), 1.0 - (1.0 - a2) * (1.0 - res.a));
  }
  return res;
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

  for (int i = 0; i < uMaxSteps; i++) {
    float dt = uStep * sqrt(r2);
    vec3 vh = v + a * (0.5 * dt);
    vec3 xn = x + vh * dt;
    if (x.y * xn.y < 0.0) {
      float f = x.y / (x.y - xn.y);
      vec4 d = disk(mix(x, xn, f), normalize(vh));
      col += trans * d.rgb;
      trans *= 1.0 - d.a;
    }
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

/* ----- The detonation, in screen space, added in HDR so it blooms ----- */
vec3 detonate(vec3 col, vec2 p, float b){
  float px = 1.0 / min(uRes.x, uRes.y);
  float d = max(length(p), 1e-4);
  vec2 dir = p / d;
  vec3 hot = blackbody(mix(2500.0, 6000.0, exp(-b * 1.6)));    // warm white, cooling to amber

  // the fireball front races outward; the new world only exists behind it
  float Rf = 2.6 * (1.0 - exp(-b * 9.0));
  float inside = 1.0 - smoothstep(Rf - 0.3, Rf, d);
  col *= inside;

  // the fireball: blinding at first, then it thins out and the hole shows through
  float fire = 10.0 * exp(-b * 8.0) + 1.6 * exp(-b * 2.2);
  col += hot * fire * (0.25 + exp(-d * 3.2)) * inside;
  col += hot * 10.0 * exp(-pow((d - Rf) / 0.04, 2.0)) * exp(-b * 6.0);

  // rays of light breaking out of the core
  float rays = pow(vnoise(vec3(dir * 5.0, b * 1.5 + 3.0)), 3.0)
             + 0.5 * pow(vnoise(vec3(dir * 13.0, b * 2.0 + 9.0)), 3.0);
  col += hot * rays * smoothstep(0.08, 0.32, d) * exp(-d * 1.6) * 9.0 * exp(-b * 4.0) * inside;

  // pressure wave
  float R1 = 1.7 * (1.0 - exp(-b * 1.6));
  col += hot * exp(-pow((d - R1) / (0.006 + 0.03 * b), 2.0)) * 5.0 * exp(-b * 1.7);

  // sparks flung outward
  float ang = atan(p.y, p.x);
  for (int l = 0; l < 2; l++) {
    float bins = l == 0 ? 90.0 : 150.0;
    float k = (ang + PI) / (2.0 * PI) * bins;
    float id = floor(k);
    float w = fract(k) - 0.5;
    float hd = hash21(vec2(id, 3.1 + float(l) * 7.0));
    float head = (0.35 + 1.5 * hd) * (1.0 - exp(-b * (l == 0 ? 2.0 : 1.2)));
    float len = 0.02 + 0.14 * hd * exp(-b * 0.8);
    float lane = d * 2.0 * PI / bins;
    float line = exp(-pow(w * lane / (1.3 * px), 2.0));
    float seg = smoothstep(head - len, head, d) * step(d, head);
    col += blackbody(mix(2200.0, 5200.0, hd)) * line * seg * step(0.5, hd) * 9.0 * exp(-b * 1.2);
  }
  return col;
}

void main(){
  vec2 frag = gl_FragCoord.xy + uJitter;
  vec2 uv = (2.0 * frag - uRes) / uDen;
  uv.y -= uShift;
  vec3 rd = normalize(uCam * vec3(uv * uTanHalf, 1.0));
  vec3 col = trace(uCamPos, rd);
  if (!(col.r >= 0.0 && col.g >= 0.0 && col.b >= 0.0)) col = vec3(0.0);
  if (uBoom < 8.0) col = detonate(col, (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y), uBoom);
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

  const UP = HEAD + `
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
  o = vec4(enc(dec(texture(uHigh, vUv).rgb) + s / 12.0), 1.0);
}`;

  const COMP = HEAD + `
in vec2 vUv; out vec4 o;
uniform sampler2D uScene;
uniform sampler2D uBloomTex;
uniform float uBloomAmt;
uniform float uExposure;
uniform float uSeed;
uniform float uFade;     // fade in on load
uniform vec2  uShake;    // camera shake from the blast
float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 aces(vec3 x){
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main(){
  vec2 uv = vUv + uShake;
  vec3 c = dec(texture(uScene, uv).rgb) + dec(texture(uBloomTex, uv).rgb) * uBloomAmt;
  c *= uExposure;
  vec2 q = vUv - 0.5;
  c *= 1.0 - 0.55 * dot(q, q);
  c = pow(aces(c), vec3(1.0 / 2.2));
  c *= uFade;
  c += (hash12(gl_FragCoord.xy + uSeed) - 0.5) * (2.0 / 255.0);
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
  const HOME = { yaw: 0.55, pitch: 0.105, dist: 19 };
  const IMPLODE = 0.9;             // seconds from the end of the scroll to the blast
  let autoScale = 1.0;

  /* ---------- Render targets ---------- */
  let scene = [], down = [], up = [];
  let fresh = true;
  let settle = 0;
  let warmed = false;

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
  }

  /* ---------- Scroll -> collapse -> implosion -> detonation ---------- */
  let progTarget = 0;
  let prog = 0;
  let flow = 0;         // accumulated inward flow for the intro streaks
  let trigAt = null;    // performance.now() when the implosion started (null = not yet)
  let exploded = false;

  function readScroll() {
    if (trigAt !== null) return;
    const max = intro.offsetHeight - window.innerHeight;
    progTarget = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 1;
  }
  window.addEventListener('scroll', readScroll, { passive: true });

  function trigger(now) {
    if (trigAt !== null) return;
    trigAt = now;
    progTarget = 1;
    root.classList.add('is-charging');
  }
  skipBtn.addEventListener('click', () => trigger(performance.now()));

  function onDetonate() {
    exploded = true;
    fresh = true;
    root.classList.add('is-exploded');
    // Hidden behind the flash: drop the tall scroll area so the page starts at the hero
    setTimeout(() => {
      root.classList.add('intro-done');
      window.scrollTo(0, 0);
    }, 120);
  }

  /* ---------- Mouse parallax ---------- */
  const target = { x: 0, y: 0 };
  const mouse = { x: 0, y: 0 };
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    target.x = (e.clientX / window.innerWidth) * 2 - 1;
    target.y = -((e.clientY / window.innerHeight) * 2 - 1);
  });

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
  let lastP = -1;
  let running = true;
  let pendingResize = true;
  const prevCam = { yaw: 0, pitch: 0, dist: 0 };

  if (reduceMotion) {
    trigAt = start - 60000;   // skip straight to the settled black hole
    exploded = true;
    prog = progTarget = 1;
    finishIntro();
  }
  if (debug) {
    const t0 = isNaN(dbgStill) ? 6 : dbgStill;
    start = performance.now() - t0 * 1000;
    simTime = t0 * 2.6;
    if (!isNaN(dbgProg)) prog = progTarget = dbgProg;
    if (!isNaN(dbgCharge)) { prog = progTarget = 1; root.classList.add('is-charging'); }
    if (!isNaN(dbgBoom)) { prog = progTarget = 1; exploded = true; finishIntro(); }
    flow = t0 * pullSpeed(prog, 0) + (isNaN(dbgCharge) ? 0 : 5 * dbgCharge * dbgCharge * dbgCharge);
    // freeze the CSS animations (name, nav, ...) at the same moment as the canvas
    const cssAt = (isNaN(dbgBoom) ? t0 : Math.max(0, dbgBoom)) * 1000;
    requestAnimationFrame(() => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = cssAt; }));
  }

  new ResizeObserver(() => { pendingResize = true; }).observe(canvas);
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running && !debug) {
      last = performance.now();
      requestAnimationFrame(frame);
    }
  });

  // Ray-trace the scene into S. boom = seconds since the detonation.
  function drawTrace(S, H, boom, t) {
    const k = Math.exp(-boom * 0.9);        // 1 at the blast, easing to 0
    const cam = {
      yaw: HOME.yaw + orbitYaw + mouse.x * 0.25 - 0.7 * Math.exp(-boom * 0.7),
      pitch: Math.min(1.45, HOME.pitch + mouse.y * 0.05 + 0.85 * k),   // sweeps down from above
      dist: HOME.dist + 9 * k
    };
    const motion = Math.abs(cam.yaw - prevCam.yaw) + Math.abs(cam.pitch - prevCam.pitch) +
      Math.abs(cam.dist - prevCam.dist) / cam.dist;
    Object.assign(prevCam, cam);

    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const pos = [cam.dist * cp * cy, cam.dist * sp, cam.dist * cp * sy];
    const f = [-cp * cy, -sp, -cp * sy];
    let r = [-f[2], 0, f[0]];
    const rl = Math.hypot(r[0], r[2]) || 1;
    r = [r[0] / rl, 0, r[2] / rl];
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];

    const den = Math.min(S.h, S.w / 1.4);
    const tanHalf = Math.tan(22.5 * Math.PI / 180);
    // no history while the blast is changing every pixel
    const blend = (fresh || boom < 2.2) ? 1.0 : (motion > 0.002 ? 0.9 : (motion > 0.0001 ? 0.62 : 0.4));
    fresh = false;
    // the ignition wave: crosses the disk, then dies out as it leaves it
    const waveR = 1.6 + 6.0 * Math.max(boom - 0.25, 0);
    const wq = Math.min(1, Math.max(0, (waveR - 8) / 7));
    const waveAmp = Math.exp(-Math.max(boom - 1.0, 0) * 1.1) * (1 - wq * wq * (3 - 2 * wq));
    const waveOn = waveAmp > 0.003;

    gl.bindFramebuffer(gl.FRAMEBUFFER, S.fbo);
    gl.viewport(0, 0, S.w, S.h);
    gl.useProgram(pTrace.p);
    const U = pTrace.u;
    gl.uniform2f(U.uRes, S.w, S.h);
    gl.uniform1f(U.uDen, den);
    const j = (frameNo % 8) + 1;
    if (blend < 1) gl.uniform2f(U.uJitter, halton(j, 2) - 0.5, halton(j, 3) - 0.5);
    else gl.uniform2f(U.uJitter, 0, 0);
    gl.uniform3f(U.uCamPos, pos[0], pos[1], pos[2]);
    gl.uniformMatrix3fv(U.uCam, false, [r[0], r[1], r[2], u[0], u[1], u[2], f[0], f[1], f[2]]);
    gl.uniform1f(U.uTanHalf, tanHalf);
    gl.uniform1f(U.uTime, simTime);
    gl.uniform1f(U.uDoppler, LOOK.doppler);
    gl.uniform1f(U.uTemp, LOOK.temp * (1 + 0.35 * k));          // born hotter, cools to amber
    gl.uniform1f(U.uStep, LOOK.step);
    gl.uniform1i(U.uMaxSteps, LOOK.maxSteps);
    gl.uniform1f(U.uPix, 2 * tanHalf / den);
    gl.uniform1f(U.uBlend, blend);
    gl.uniform1f(U.uShift, 0.14 * (1 - k));
    gl.uniform1f(U.uBoom, boom);
    gl.uniform1f(U.uWave, waveOn ? waveR : 1e3);
    gl.uniform1f(U.uWaveAmp, waveOn ? waveAmp : 0);
    bindTex(0, H.tex, U.uHistory);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function frame(now) {
    if (!running) return;
    if (!debug) requestAnimationFrame(frame);

    const rawDt = (now - last) / 1000;
    last = now;
    const dt = Math.min(rawDt, 0.1);
    const t = (now - start) / 1000;

    if (pendingResize) {
      pendingResize = false;
      rebuild();
    }

    /* where are we in the story? */
    let charge = 0, boom = -1;
    if (trigAt !== null) {
      const ts = (now - trigAt) / 1000;
      charge = Math.min(1, ts / IMPLODE);
      boom = ts - IMPLODE;
    }
    if (debug) {
      if (!isNaN(dbgCharge)) charge = dbgCharge;
      if (!isNaN(dbgBoom)) { charge = 1; boom = dbgBoom; }
    } else {
      prog += (progTarget - prog) * (1 - Math.exp(-dt * 4.5));
      if (trigAt === null && prog > 0.985) trigger(now);
      flow += dt * pullSpeed(prog, charge);
      // the newborn disk spins fast, then settles
      const spin = boom >= 0 ? 1 + 4 * Math.exp(-boom) : 1;
      simTime += dt * (reduceMotion ? 0.4 : 2.6 * spin);
      if (!reduceMotion) orbitYaw += dt * 0.022;
      const k = 1 - Math.exp(-dt * (reduceMotion ? 0.6 : 2.0));
      mouse.x += (target.x + Math.sin(t * 0.13) * 0.25 - mouse.x) * k;
      mouse.y += (target.y + Math.sin(t * 0.09) * 0.2 - mouse.y) * k;
    }
    if (boom >= 0 && !exploded) onDetonate();

    const p = Math.round(prog * 1000) / 1000;
    if (p !== lastP) { root.style.setProperty('--p', p); lastP = p; }

    const S = scene[cur], H = scene[1 - cur];

    /* warm up the ray tracer on a few pixels so the blast doesn't stall on a shader compile */
    if (!warmed) {
      warmed = true;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, 2, 2);
      drawTrace(S, H, 1000, t);
      gl.disable(gl.SCISSOR_TEST);
      fresh = true;
    }

    /* 1. scene */
    if (boom >= 0) {
      drawTrace(S, H, boom, t);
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

    /* 3. tone map to screen */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(pComp.p);
    U = pComp.u;
    bindTex(0, S.tex, U.uScene);
    bindTex(1, low.tex, U.uBloomTex);
    gl.uniform1f(U.uBloomAmt, LOOK.glow * 0.5 / Math.max(1, down.length));
    const boost = boom >= 0 ? 1 + 0.3 * Math.exp(-boom * 2) : 1;
    gl.uniform1f(U.uExposure, Math.pow(2, LOOK.ev) * boost);
    gl.uniform1f(U.uSeed, (frameNo % 64) * 7.31);
    gl.uniform1f(U.uFade, Math.min(1, Math.max(0, t / 1.2)));
    const sh = boom >= 0 && boom < 2.5 && !reduceMotion ? 0.009 * Math.exp(-boom * 3.2) : 0;
    gl.uniform2f(U.uShake,
      sh * (Math.sin(boom * 61) + 0.5 * Math.sin(boom * 23)),
      sh * (Math.cos(boom * 47) + 0.5 * Math.sin(boom * 31)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    cur = 1 - cur;
    frameNo++;

    /* adaptive resolution for the ray tracer */
    if (boom >= 0 && rawDt < 0.25) {
      if (settle > 0) settle--;
      else { acc += rawDt; accN++; }
    }
    if (accN >= 45) {
      const ms = acc / accN * 1000;
      acc = 0; accN = 0;
      if (ms > 22 && autoScale > 0.45) {
        autoScale = Math.max(0.45, autoScale * (ms > 40 ? 0.7 : 0.85));
        rebuild();
      }
    }
  }
  requestAnimationFrame(frame);
})();
