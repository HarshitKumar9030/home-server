"use client";

// The shared surface under the shader backgrounds. A component hands it a `shade(vec2 frag)`
// function in GLSL that returns a linear-light colour; this file supplies the uniforms and helpers
// that function can use, draws it full-frame into a WebGL2 canvas, adds grain and converts to sRGB.
//
// Uniforms available to `shade`:
//   u_time        seconds of animation (scaled by speed, frozen when animate is off)
//   u_age         seconds since the surface first came into view (drives intros)
//   u_res, u_dpr  drawing-buffer size in px and its pixel ratio
//   u_pointer     the pointer in buffer px (origin bottom-left), eased by `follow`
//   u_pointerAmt  0..1, eases up while the pointer is over the surface
//   u_colors[6]   the palette in OKLab, darkest first; u_count of them are set
//   u_bg          the background in OKLab
// Helpers: hash12, snoise (3D simplex), oklabToLinear, paletteRamp, pointerDist.
//
// Without WebGL2, or before the first frame, a CSS gradient from `fallback` stands in. Under
// reduced motion it draws one settled frame and stops.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export type ShaderBackgroundProps = {
  /** Hex colours, 2 to 6, darkest first. */
  colors?: string[];
  /** Animation speed; 1 is the designed pace. */
  speed?: number;
  /** Draw a single still frame when false. */
  animate?: boolean;
  /** Follow the pointer. */
  interactive?: boolean;
  /** Film grain strength. */
  grain?: number;
  /** Colour behind everything. */
  background?: string;
  /** How closely the pointer is followed each frame, 0 (never) to 1 (exactly). */
  follow?: number;
  /** Highest pixel ratio drawn. */
  maxDpr?: number;
  /** Varies the hashes, so two surfaces with the same settings differ. */
  seed?: number;
  className?: string;
  style?: CSSProperties;
  /** Content shown on top of the background. */
  children?: ReactNode;
};

type SurfaceProps = ShaderBackgroundProps & {
  shader: string;
  uniforms?: Record<string, number>;
  /** CSS background used when WebGL is unavailable: gets the palette and the base colour. */
  fallback?: (palette: string[], base: string) => string;
};

const MAX_COLORS = 6;

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** sRGB hex -> OKLab [L, a, b]. */
export function hexToOklab(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const VERT = `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const PRELUDE = `#version 300 es
precision highp float;
precision highp int;
uniform float u_time;
uniform float u_age;
uniform vec2 u_res;
uniform float u_dpr;
uniform vec2 u_pointer;
uniform vec2 u_pointerPrev;
uniform float u_pointerAmt;
uniform vec3 u_colors[${MAX_COLORS}];
uniform int u_count;
uniform vec3 u_bg;
uniform float u_grain;
uniform float u_seed;
out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031 + u_seed * 0.017);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec4 _perm(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
vec4 _tis(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod(i, 289.0);
  vec4 p = _perm(_perm(_perm(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = _tis(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

vec3 oklabToLinear(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.291485548 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return max(vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s), 0.0);
}

// the palette as eased blends between its stops, in OKLab; 0 the darkest, 1 the lightest
vec3 paletteRamp(float x) {
  float f = clamp(x, 0.0, 1.0) * float(u_count - 1);
  vec3 col = u_colors[0];
  for (int i = 0; i < ${MAX_COLORS - 1}; i++) {
    if (i >= u_count - 1) break;
    float s = clamp(f - float(i), 0.0, 1.0);
    col = mix(col, u_colors[i + 1], s * s * (3.0 - 2.0 * s));
  }
  return col;
}

// the palette ramp blended in LCh: lightness, chroma and hue each eased on their own, hue the short
// way round, so a blend between two hues stays vivid instead of greying through the middle
vec3 paletteRampLch(float x) {
  float f = clamp(x, 0.0, 1.0) * float(u_count - 1);
  vec3 a = u_colors[0];
  vec3 lch = vec3(a.x, length(a.yz), atan(a.z, a.y));
  for (int i = 0; i < ${MAX_COLORS - 1}; i++) {
    if (i >= u_count - 1) break;
    float s = clamp(f - float(i), 0.0, 1.0);
    s = s * s * (3.0 - 2.0 * s);
    vec3 b = u_colors[i + 1];
    vec3 nb = vec3(b.x, length(b.yz), atan(b.z, b.y));
    float dh = nb.z - lch.z;
    dh -= 6.2831853 * floor((dh + 3.14159265) / 6.2831853);
    lch = vec3(mix(lch.x, nb.x, s), mix(lch.y, nb.y, s), lch.z + dh * s);
  }
  return vec3(lch.x, lch.y * cos(lch.z), lch.y * sin(lch.z));
}

// distance from the pointer in px; smear stretches it back along the last move, so a moving
// pointer leaves a short comet
float pointerDist(vec2 frag, float smear) {
  vec2 a = u_pointer;
  vec2 b = mix(u_pointer, u_pointerPrev, clamp(smear, 0.0, 1.0) * 6.0);
  vec2 pa = frag - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
  return length(pa - ba * h);
}
`;

const MAIN = `
void main() {
  vec3 c = shade(gl_FragCoord.xy);
  vec3 srgb = mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float n = hash12(floor(gl_FragCoord.xy / u_dpr) + fract(u_time * 7.0) * 113.0) - 0.5;
  outColor = vec4(clamp(srgb + n * u_grain, 0.0, 1.0), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn("[ShaderSurface]", gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export function ShaderSurface({
  shader,
  uniforms,
  colors = ["#000000", "#ffffff"],
  speed = 1,
  animate = true,
  interactive = false,
  grain = 0.04,
  background,
  follow = 0.12,
  maxDpr = 1.5,
  seed = 0,
  fallback,
  className,
  style,
  children,
}: SurfaceProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  // Latest props, read by the render loop without restarting it
  const live = useRef({ uniforms, colors, speed, animate, interactive, grain, background, follow, seed });
  live.current = { uniforms, colors, speed, animate, interactive, grain, background, follow, seed };

  const palette = colors.filter(Boolean).slice(0, MAX_COLORS);
  const base = background ?? palette[0] ?? "#000";

  useEffect(() => {
    const el = canvas.current;
    const host = wrap.current;
    if (!el || !host) return;
    const gl = el.getContext("webgl2", { antialias: false, premultipliedAlpha: false, powerPreference: "low-power" });
    if (!gl) return;
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, PRELUDE + shader + MAIN);
    if (!vs || !fs) return;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(prog, n);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const r = host.getBoundingClientRect();
      el.width = Math.max(1, Math.round(r.width * dpr));
      el.height = Math.max(1, Math.round(r.height * dpr));
      gl.viewport(0, 0, el.width, el.height);
    };
    resize();
    const ro = new ResizeObserver(() => { resize(); if (!running) draw(performance.now()); });
    ro.observe(host);

    // pointer, in buffer px with the origin bottom-left
    const target = { x: el.width / 2, y: el.height / 2 };
    const ptr = { ...target };
    const prev = { ...target };
    let over = false;
    let amt = 0;
    const onMove = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      target.x = (e.clientX - r.left) * dpr;
      target.y = (r.height - (e.clientY - r.top)) * dpr;
      over = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    };
    const onLeave = () => { over = false; };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);

    let visible = false;
    let running = false;
    let raf = 0;
    let firstSeen = 0;
    let time = 0;
    let last = 0;

    function draw(now: number) {
      const p = live.current;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      if (p.animate && !reduced) time += dt * p.speed;
      const age = reduced ? 30 : firstSeen ? (now - firstSeen) / 1000 : 0;
      const k = Math.min(1, Math.max(0, p.follow));
      prev.x = ptr.x; prev.y = ptr.y;
      ptr.x += (target.x - ptr.x) * k;
      ptr.y += (target.y - ptr.y) * k;
      amt += ((p.interactive && over ? 1 : 0) - amt) * Math.min(1, dt * 4);

      gl!.uniform1f(U("u_time"), time + p.seed * 13.7);
      gl!.uniform1f(U("u_age"), age);
      gl!.uniform2f(U("u_res"), el!.width, el!.height);
      gl!.uniform1f(U("u_dpr"), dpr);
      gl!.uniform2f(U("u_pointer"), ptr.x, ptr.y);
      gl!.uniform2f(U("u_pointerPrev"), prev.x, prev.y);
      gl!.uniform1f(U("u_pointerAmt"), amt);
      gl!.uniform1f(U("u_grain"), p.grain);
      gl!.uniform1f(U("u_seed"), p.seed);
      const pal = p.colors.filter(Boolean).slice(0, MAX_COLORS);
      const flat = new Float32Array(MAX_COLORS * 3);
      pal.forEach((c, i) => flat.set(hexToOklab(c), i * 3));
      gl!.uniform3fv(U("u_colors"), flat);
      gl!.uniform1i(U("u_count"), Math.max(2, pal.length));
      gl!.uniform3fv(U("u_bg"), hexToOklab(p.background ?? pal[0] ?? "#000000"));
      for (const [name, v] of Object.entries(p.uniforms ?? {})) gl!.uniform1f(U(name), v);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }

    const loop = (now: number) => {
      draw(now);
      setReady(true);
      const p = live.current;
      // keep going while animating, while the intro plays, and while the pointer is easing
      const busy = (p.animate && !reduced) || (!reduced && (now - firstSeen) / 1000 < 3) || amt > 0.001 || over;
      if (visible && busy) raf = requestAnimationFrame(loop);
      else running = false;
    };
    const start = () => {
      if (running) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(loop);
    };

    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) {
        if (!firstSeen) firstSeen = performance.now();
        start();
      } else {
        cancelAnimationFrame(raf);
        running = false;
      }
    }, { rootMargin: "100px" });
    io.observe(host);
    const wake = () => { if (visible && live.current.interactive) start(); };
    host.addEventListener("pointerenter", wake);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerenter", wake);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buf);
    };
  }, [shader, maxDpr]);

  return (
    <div
      ref={wrap}
      className={className}
      style={{ position: "relative", overflow: "hidden", isolation: "isolate", background: fallback ? fallback(palette, base) : base, ...style }}
    >
      <canvas
        ref={canvas}
        aria-hidden
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", zIndex: -1, opacity: ready ? 1 : 0, transition: "opacity .6s ease" }}
      />
      {children}
    </div>
  );
}
