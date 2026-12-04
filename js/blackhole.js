/*
 * Front page scene, in three acts (WebGL 2):
 *
 *   1. Singularity — a tiny glowing point at the center that keeps pulling in
 *      streaks of light and dust. Scrolling makes it shrink and pull harder.
 *      Drawn directly in the composite pass (cheap, 2D).
 *   2. Explosion   — at the end of the scroll it detonates: flash, shockwave,
 *      debris. The shockwave reveals...
 *   3. Gargantua   — a ray-traced Schwarzschild black hole with a blackbody
 *      accretion disk, relativistic Doppler beaming, HDR bloom and temporal
 *      accumulation. Every pixel follows a light ray backwards through curved
 *      spacetime until it hits the disk, the sky, or the horizon.
 *
 * Passes after the explosion: trace -> bloom (down/up chain) -> composite.
 *
 * Debug / screenshot params (render one frozen frame):
 *   ?prog=0.5          singularity at 50% collapse
 *   ?boom=0.4          0.4s after the explosion (?boom=6 = settled)
 *   ?still=6           time (seconds) to freeze at; combine with the above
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
  const dbgBoom = parseFloat(params.get('boom'));
  const debug = !isNaN(dbgStill) || !isNaN(dbgProg) || !isNaN(dbgBoom);

  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);

  const finishIntro = () => root.classList.add('is-exploded', 'intro-done');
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
#ifdef LDR
vec3 enc(vec3 c){ return sqrt(clamp(c / 16.0, 0.0, 1.0)); }
vec3 dec(vec3 c){ return c * c * 16.0; }
#else
vec3 enc(vec3 c){ return c; }
vec3 dec(vec3 c){ return c; }
#endif
`;

  /* Units: Schwarzschild radius r_s = 1, c = 1. The disk lies in the y = 0 plane. */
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
uniform float uROut;     // disk outer radius (grows after the explosion)
uniform float uShift;    // vertical framing offset
uniform sampler2D uHistory;

const float RIN = 3.0;   // innermost stable circular orbit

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
  if (r < RIN || r > uROut) return vec4(0.0);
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
  float outer = smoothstep(uROut, uROut - 5.0, r);
  float alpha = inner * clamp(outer * (0.45 + 1.5 * streak) * 1.5, 0.0, 1.0);

  // Thin-disk flux profile: zero at the inner edge, peak near 1.36 r_in, then r^-3 falloff.
  float x = RIN / r;
  float flux = x * x * x * (1.0 - sqrt(x)) / 0.05665;
  float Tl = uTemp * pow(flux, 0.25);

  // Relativistic Doppler + gravitational redshift of the orbiting gas.
  vec3 vel = vec3(p.z, 0.0, -p.x) / r;
  float beta = sqrt(0.5 / (r - 1.0));
  float gam = inversesqrt(1.0 - beta * beta);
  float g = sqrt(1.0 - 1.0 / r) / (gam * (1.0 - beta * dot(vel, -rd)));
  g = mix(1.0, g, uDoppler);
  float g2 = g * g;

  vec3 c = blackbody(Tl * g);
  float I = pow(flux, 0.7) * g2 * g2 * tex * 2.0;
  return vec4(c * I * alpha, alpha);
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

void main(){
  vec2 frag = gl_FragCoord.xy + uJitter;
  vec2 uv = (2.0 * frag - uRes) / uDen;
  uv.y -= uShift;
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

  /* Composite: tone-mapped Gargantua, plus the 2D intro / explosion effects. */
  const COMP = HEAD + `
in vec2 vUv; out vec4 o;
uniform sampler2D uScene;
uniform sampler2D uBloomTex;
uniform float uBloomAmt;
uniform float uExposure;
uniform float uSeed;
uniform vec2  uRes;      // canvas size in device pixels
uniform float uDpr;      // device pixels per CSS pixel
uniform float uTime;     // seconds since load
uniform float uProg;     // 0..1 intro collapse
uniform float uBoom;     // seconds since explosion, < 0 before it

#define PI 3.14159265

float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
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
float fbm2(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * vn2(p); p = m * p; a *= 0.5; }
  return v;
}
vec3 aces(vec3 x){
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

// Sparse 2D stars for the intro (kept deliberately few)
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
      float b = smoothstep(0.1, 0.0, length(f - o2 * 0.7)) * (h - 0.972) * 30.0;
      b *= 0.65 + 0.35 * sin(uTime * 1.7 + h * 80.0);
      c += b * mix(vec3(1.0, 0.78, 0.55), vec3(0.85, 0.88, 1.0), hash21(id + 3.0));
    }
  }
  return c;
}

// Thin streaks travelling inward along spiral lanes.
float streaks(float ang, float lr, float d, float px, float arms, float twist, float speed, float seed) {
  float k = (ang + twist * lr) * arms / (2.0 * PI) + seed;
  float id = mod(floor(k), arms);           // wrap so lanes match across the atan seam
  float w = fract(k) - 0.5;
  float hId = hash21(vec2(id, seed));
  float lane = d * 2.0 * PI / arms / sqrt(1.0 + twist * twist);
  float line = exp(-pow(w * lane / (1.4 * px), 2.0));
  float t = lr * 2.2 + uTime * speed * (0.7 + 0.6 * hId) + hId * 17.0;
  float frag = smoothstep(0.58, 0.82, vn2(vec2(t, id * 3.7 + seed)));
  return line * frag * step(0.35, hId);
}

vec3 singularity(vec2 p, float px) {
  float e = uProg;
  float ee = e * e * (3.0 - 2.0 * e);

  float s = mix(0.026, 0.0035, pow(e, 0.75));
  s *= 1.0 + 0.05 * sin(uTime * 2.6);

  float shake = smoothstep(0.7, 1.0, e);
  p += shake * 0.006 * vec2(sin(uTime * 53.0), cos(uTime * 47.0)) * (0.5 + 0.5 * sin(uTime * 7.0));

  float d = max(length(p), 1e-4);
  float ang = atan(p.y, p.x);
  float lr = log(d);

  float rE = s * 2.6 + 0.045 * ee;
  vec2 q = p - p / d * (rE * rE / d);
  vec3 col = stars2D(q) * smoothstep(s, s * 4.0, d) * mix(1.0, 0.45, ee);

  float sw = lr * 1.5 + uTime * 0.25;      // swirl, without an angle seam
  vec2 dir = mat2(cos(sw), sin(sw), -sin(sw), cos(sw)) * (p / d);
  float hz = fbm2(dir * 2.2 + vec2(lr * 2.0 + uTime * 0.6, 3.7));
  col += vec3(0.30, 0.08, 0.02) * pow(hz, 2.5) * exp(-d * 2.2) * 0.7;

  float speed = 0.5 + 2.2 * ee;
  float fadeFar = smoothstep(0.85, 0.12, d) * smoothstep(s * 1.2, s * 2.5, d);
  float st = streaks(ang, lr, d, px, 9.0, 1.4, speed, 0.0)
           + 0.7 * streaks(ang, lr, d, px, 14.0, 2.3, speed * 1.3, 5.0)
           + 0.5 * streaks(ang + 1.3, lr, d, px, 6.0, 0.8, speed * 0.8, 11.0);
  col += mix(vec3(1.0, 0.45, 0.1), vec3(1.0, 0.8, 0.55), smoothstep(0.3, 0.02, d))
         * st * fadeFar * (0.9 + 1.4 * ee) * (1.0 + 0.04 / (d + 0.02));

  {
    float k = (ang + 1.8 * lr) * 40.0 / (2.0 * PI);
    float t = lr * 9.0 + uTime * speed * 2.5;
    vec2 g = vec2(k, t);
    vec2 id = floor(g);
    id.x = mod(id.x, 40.0);                 // wrap around the circle
    vec2 f = fract(g) - 0.5;
    float h = hash21(id + 91.0);
    float mote = smoothstep(0.22, 0.0, length(f)) * step(0.86, h);
    col += vec3(1.0, 0.6, 0.25) * mote * fadeFar * 0.9;
  }

  float ring = exp(-pow((d - s * 1.12) / (s * 0.2 + 0.8 * px), 2.0));
  col += vec3(1.0, 0.78, 0.5) * ring * (1.8 + 2.5 * ee);
  col += vec3(1.0, 0.42, 0.08) * exp(-(d - s) / (s * 1.4)) * (0.7 + ee);
  col += vec3(1.0, 0.4, 0.08) * (s / d) * 0.12;

  col *= smoothstep(s * 0.9, s * 1.02, d);
  return col;
}

void main(){
  float minRes = min(uRes.x, uRes.y);
  float px = uDpr / minRes;                  // one CSS pixel, in uv units
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / minRes;
  vec3 c;

  if (uBoom < 0.0) {
    c = 1.0 - exp(-singularity(uv, px) * 1.35);
    c *= 1.0 - 0.45 * dot(uv, uv);
  } else {
    // Gargantua: bloom, exposure, vignette, ACES, gamma
    vec3 g = dec(texture(uScene, vUv).rgb) + dec(texture(uBloomTex, vUv).rgb) * uBloomAmt;
    g *= uExposure;
    vec2 q = vUv - 0.5;
    g *= 1.0 - 0.55 * dot(q, q);
    g = pow(aces(g), vec3(1.0 / 2.2));

    // the shockwave reveals it
    float tb = uBoom;
    float d = length(uv);
    float R = 1.9 * (1.0 - exp(-tb * 2.4));
    float reveal = smoothstep(R, R - 0.18, d);
    vec3 outside = 1.0 - exp(-stars2D(uv) * 0.45);
    c = mix(outside, g, reveal);

    // explosion light, added in tone-mapped space
    vec3 E = vec3(0.0);
    float ringW = 0.012 + 0.06 * tb;
    E += vec3(1.0, 0.6, 0.25) * exp(-pow((d - R) / ringW, 2.0)) * exp(-tb * 1.4) * 1.6;

    float ang = atan(uv.y, uv.x);
    float bins = 110.0;
    float k = (ang + PI) / (2.0 * PI) * bins;
    float id = floor(k);
    float w = fract(k) - 0.5;
    float hd = hash21(vec2(id, 3.1));
    float head = (0.5 + 1.3 * hd) * (1.0 - exp(-tb * 2.2));
    float len = 0.03 + 0.12 * hd;
    float lane = d * 2.0 * PI / bins;
    float line = exp(-pow(w * lane / (1.4 * px), 2.0));
    float seg = smoothstep(head - len, head, d) * step(d, head);
    E += vec3(1.0, 0.65, 0.3) * line * seg * step(0.45, hd) * exp(-tb * 1.3) * 1.5;

    E += vec3(1.0, 0.72, 0.45) * exp(-tb * 5.5) * (0.8 + 2.5 * exp(-d * 5.0));

    c = 1.0 - (1.0 - c) * exp(-E * 1.35);
  }

  c *= smoothstep(0.0, 1.2, uTime);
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

  let pTrace, pDown, pUp, pComp;
  try {
    vsObj = compile(gl.VERTEX_SHADER, VS);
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
  const BIRTH_DIST = 140;          // Gargantua is born far away (a dot) and rushes in
  let autoScale = 1.0;

  /* ---------- Render targets ---------- */
  let scene = [], down = [], up = [];
  let fresh = true;
  let settle = 0;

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

  /* ---------- Scroll -> collapse progress ---------- */
  let progTarget = 0;
  let prog = 0;
  let boomAt = null;   // performance.now() of the explosion (null = not yet)

  function readScroll() {
    if (boomAt !== null) return;
    const max = intro.offsetHeight - window.innerHeight;
    progTarget = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 1;
  }
  window.addEventListener('scroll', readScroll, { passive: true });

  function explode(now) {
    if (boomAt !== null) return;
    boomAt = now;
    prog = progTarget = 1;
    fresh = true;
    root.classList.add('is-exploded');
    // Hidden behind the flash: drop the tall scroll area so the page starts at the hero
    setTimeout(() => {
      root.classList.add('intro-done');
      window.scrollTo(0, 0);
    }, 120);
  }
  skipBtn.addEventListener('click', () => explode(performance.now()));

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
    boomAt = start - 10000;   // skip straight to the settled black hole
    finishIntro();
  }
  if (debug) {
    const t0 = isNaN(dbgStill) ? 6 : dbgStill;
    start = performance.now() - t0 * 1000;
    simTime = t0 * 2.6;
    if (!isNaN(dbgProg)) prog = progTarget = dbgProg;
    if (!isNaN(dbgBoom)) {
      boomAt = performance.now() - dbgBoom * 1000;
      finishIntro();
    }
  }

  new ResizeObserver(() => { pendingResize = true; }).observe(canvas);
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running && !debug) {
      last = performance.now();
      requestAnimationFrame(frame);
    }
  });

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

    if (!debug) {
      prog += (progTarget - prog) * 0.07;
      if (boomAt === null && prog > 0.985) explode(now);
      simTime += dt * (reduceMotion ? 0.4 : 2.6);
      if (!reduceMotion) orbitYaw += dt * 0.022;
      const k = 1 - Math.exp(-dt * (reduceMotion ? 0.6 : 2.0));
      const driftX = Math.sin(t * 0.13) * 0.25;
      const driftY = Math.sin(t * 0.09) * 0.2;
      mouse.x += (target.x + driftX - mouse.x) * k;
      mouse.y += (target.y + driftY - mouse.y) * k;
    }

    const p = Math.round(prog * 1000) / 1000;
    if (p !== lastP) { root.style.setProperty('--p', p); lastP = p; }

    const boom = boomAt === null ? -1 : (debug && !isNaN(dbgBoom) ? dbgBoom : (now - boomAt) / 1000);
    let lowTex = null, bloomLevels = 1;
    const S = scene[cur], H = scene[1 - cur];

    if (boom >= 0) {
      /* camera: born far away, rushes in, then drifts */
      const grow = 1 - Math.exp(-boom * 1.8);
      const settleIn = 1 - Math.pow(1 - Math.min(1, boom / 3), 3);
      const cam = {
        yaw: HOME.yaw + orbitYaw + mouse.x * 0.25,
        pitch: HOME.pitch + mouse.y * 0.05,
        dist: BIRTH_DIST + (HOME.dist - BIRTH_DIST) * grow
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
      // no history while it is being born (everything is moving fast)
      const blend = (fresh || boom < 3.2) ? 1.0 : (motion > 0.002 ? 0.9 : (motion > 0.0001 ? 0.62 : 0.4));
      fresh = false;

      /* 1. trace */
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.fbo);
      gl.viewport(0, 0, S.w, S.h);
      gl.useProgram(pTrace.p);
      let U = pTrace.u;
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
      gl.uniform1f(U.uTemp, LOOK.temp);
      gl.uniform1f(U.uStep, LOOK.step);
      gl.uniform1i(U.uMaxSteps, LOOK.maxSteps);
      gl.uniform1f(U.uPix, 2 * tanHalf / den);
      gl.uniform1f(U.uBlend, blend);
      gl.uniform1f(U.uROut, 3.6 + (12.0 - 3.6) * (1 - Math.exp(-boom * 1.4)));
      gl.uniform1f(U.uShift, 0.14 * settleIn);
      bindTex(0, H.tex, U.uHistory);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      /* 2. bloom: downsample chain, then upsample and accumulate */
      gl.useProgram(pDown.p);
      U = pDown.u;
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
      lowTex = low.tex;
      bloomLevels = down.length;
      cur = 1 - cur;
    }

    /* 3. composite to screen */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(pComp.p);
    const U = pComp.u;
    bindTex(0, S.tex, U.uScene);
    bindTex(1, lowTex || H.tex, U.uBloomTex);
    gl.uniform1f(U.uBloomAmt, LOOK.glow * 0.5 / Math.max(1, bloomLevels));
    // newborn Gargantua is overexposed, then settles
    const boost = boom >= 0 ? 1 + 3 * Math.exp(-boom * 1.8) : 1;
    gl.uniform1f(U.uExposure, Math.pow(2, LOOK.ev) * boost);
    gl.uniform1f(U.uSeed, (frameNo % 64) * 7.31);
    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform1f(U.uDpr, canvas.width / Math.max(1, canvas.clientWidth));
    gl.uniform1f(U.uTime, reduceMotion ? t * 0.15 : t);
    gl.uniform1f(U.uProg, prog);
    gl.uniform1f(U.uBoom, boom);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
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
