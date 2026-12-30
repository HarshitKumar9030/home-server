"use client";
// Shared building blocks: brand icons, tooltip, chip, sliding tabs, custom select, dialogs
// (instead of the browser's prompt/confirm), skeleton bones, the scales hatch and a flat shader.
import {
  createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentProps, type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronDown } from "lucide-react";
import {
  siAdguard, siBitwarden, siCloudflare, siDocker, siGooglegemini, siHomeassistant, siImmich,
  siJellyfin, siNextcloud, siQbittorrent, siSyncthing, siTailscale, siUbuntu, siUptimekuma, siVscodium, siXfce,
  siGooglechrome, siOllama, siOpenai, siAnthropic, siMistralai, siHuggingface, siX,
} from "simple-icons";
import { ThinkingOrb, type OrbState } from "thinking-orbs";
import { cn } from "@/lib/utils";
import { ARRIVE, FAST, QUICK } from "../motion";
import { copyText } from "../api";
import { toast } from "./toast";

/* ---------------------------------------------------------------- Brand icons */

type SimpleIcon = { path: string; hex: string; title: string };
const BRANDS: Record<string, SimpleIcon> = {
  gemini: siGooglegemini, jellyfin: siJellyfin, nextcloud: siNextcloud, immich: siImmich,
  vaultwarden: siBitwarden, "uptime-kuma": siUptimekuma, adguard: siAdguard, "home-assistant": siHomeassistant,
  "code-server": siVscodium, qbittorrent: siQbittorrent, syncthing: siSyncthing, docker: siDocker,
  tailscale: siTailscale, cloudflare: siCloudflare, ubuntu: siUbuntu, xfce: siXfce, chrome: siGooglechrome,
  ollama: siOllama, openai: siOpenai, anthropic: siAnthropic, mistral: siMistralai, huggingface: siHuggingface, x: siX,
};

/** Minecraft has no entry in Simple Icons, so this is a hand-drawn pixel grass block. */
function GrassBlock({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden shapeRendering="crispEdges">
      <path d="M8 1 15 4.5 8 8 1 4.5Z" fill="#5fa83b" />
      <path d="M1 4.5 8 8v7l-7-3.5Z" fill="#8b5a2b" />
      <path d="M15 4.5 8 8v7l7-3.5Z" fill="#6e4521" />
      <path d="M1 4.5 8 8v2L1 6.5ZM15 4.5 8 8v2l7-3.5Z" fill="#4b8f2c" />
      <path d="M3 9h1v1H3ZM5 11h1v1H5ZM11 10h1v1h-1ZM13 8h1v1h-1Z" fill="#a8743f" />
    </svg>
  );
}

/** Gemini's real mark, filled with its blue-to-pink gradient. */
function GeminiMark({ size }: { size: number }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#1C7DFF" /><stop offset=".55" stopColor="#8E75B2" /><stop offset="1" stopColor="#EE4D5D" />
        </linearGradient>
      </defs>
      <path d={siGooglegemini.path} fill={`url(#${id})`} />
    </svg>
  );
}

export function BrandIcon({ name, size = 18, mono = false, className }: { name: string; size?: number; mono?: boolean; className?: string }) {
  if (name.startsWith("minecraft")) return <span className={cn("brand-icon", className)}><GrassBlock size={size} /></span>;
  if (name === "gemini" && !mono) return <span className={cn("brand-icon", className)}><GeminiMark size={size} /></span>;
  const icon = BRANDS[name];
  if (!icon) return null;
  // Brands whose colour is black or near-black follow the text colour so they show in dark mode.
  const dark = ["000000", "242424", "181717"].includes(icon.hex);
  return (
    <span className={cn("brand-icon", className)}>
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill={mono || dark ? "currentColor" : `#${icon.hex}`}>
        <path d={icon.path} />
      </svg>
    </span>
  );
}
export const hasBrand = (name: string) => name.startsWith("minecraft") || name in BRANDS;

/* ---------------------------------------------------------------- Activity orb */

/** Follows the theme so an effect is tuned for the surface it runs on. */
export function useDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === "dark");
    read();
    const m = new MutationObserver(read);
    m.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => m.disconnect();
  }, []);
  return dark;
}

/** A small orb beside a label that already says what is happening. Only for waits over about 2 seconds. */
export function Orb({ state = "working" }: { state?: OrbState }) {
  return <ThinkingOrb state={state} size={20} aria-hidden="true" className="orb" />;
}

/* ---------------------------------------------------------------- Tooltip */

export function Tooltip({ label, children, side = "top", className }: { label: ReactNode; children: ReactNode; side?: "top" | "bottom"; className?: string }) {
  const [pos, setPos] = useState<{ x: number; y: number; side: "top" | "bottom" } | null>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const timer = useRef(0);
  // Placed in a portal at the anchor's screen position, so cards, transforms and overflow can't cover it.
  const show = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const r = wrap.current?.getBoundingClientRect();
      if (!r) return;
      const s = side === "top" && r.top < 48 ? "bottom" : side;
      setPos({ x: r.left + r.width / 2, y: s === "top" ? r.top : r.bottom, side: s });
    }, 80);
  };
  const hide = () => { clearTimeout(timer.current); setPos(null); };
  useEffect(() => {
    if (!pos) return;
    addEventListener("scroll", hide, true);
    return () => removeEventListener("scroll", hide, true);
  }, [pos]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <span ref={wrap} className={cn("tip-wrap", className)} onPointerEnter={(e) => e.pointerType === "mouse" && show()} onPointerLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {pos && (
            <motion.span role="tooltip" className="tip" data-side={pos.side} style={{ left: pos.x, top: pos.y }}
              initial={{ opacity: 0, y: pos.side === "top" ? 4 : -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: QUICK, ease: "easeOut" }}>
              {label}
            </motion.span>
          )}
        </AnimatePresence>, document.body)}
    </span>
  );
}

/* ---------------------------------------------------------------- Chip */

export function Chip({ icon, children, tone, mono, className, ...props }: ComponentProps<"span"> & { icon?: ReactNode; tone?: "ok" | "bad" | "warn" | "accent"; mono?: boolean }) {
  return (
    <span className={cn("chip", mono && "chip-mono", className)} data-tone={tone} {...props}>
      {icon && <span className="chip-icon">{icon}</span>}
      <span className="chip-text">{children}</span>
    </span>
  );
}

/** A chip that copies its value, with a tooltip saying so. */
export function CopyChip({ value, icon, label }: { value: string; icon?: ReactNode; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Tooltip label={copied ? "Copied" : "Click to copy"}>
      <button type="button" className="chip chip-mono chip-button" aria-label={`Copy ${label ? `${label}: ` : ""}${value}`} onClick={async () => {
        if (await copyText(value)) { setCopied(true); setTimeout(() => setCopied(false), 1200); }
        else toast.error("Couldn’t copy", { description: value });
      }}>
        {icon && <span className="chip-icon">{copied ? <Check size={12} /> : icon}</span>}
        <span className="chip-text">{label ?? value}</span>
      </button>
    </Tooltip>
  );
}

/* ---------------------------------------------------------------- Sliding tabs */

export function Tabs<T extends string>({ items, value, onChange, className, size = "md" }: {
  items: { id: T; label: ReactNode; icon?: ReactNode; count?: number }[];
  value: T; onChange: (v: T) => void; className?: string; size?: "sm" | "md";
}) {
  const id = useId();
  const reduced = useReducedMotion();
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(value)}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [value, reduced]);
  return (
    <div ref={scroller} className={cn("tabs", className)} data-size={size} role="tablist">
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={on} data-tab={t.id} className="tabs-item" onClick={() => onChange(t.id)}>
            {on && <motion.span layoutId={`tabs-${id}`} className="tabs-pill" transition={reduced ? { duration: 0 } : { duration: FAST, ease: ARRIVE }} />}
            {t.icon && <span className="tabs-icon">{t.icon}</span>}
            <span>{t.label}</span>
            {t.count !== undefined && <span className="tabs-count">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- Select (custom dropdown) */

export type Option<T extends string> = { value: T; label: string; hint?: string; icon?: ReactNode };

export function Select<T extends string>({ options, value, onChange, placeholder = "Select", className, width, id }: {
  options: Option<T>[]; value: T; onChange: (v: T) => void; placeholder?: string; className?: string; width?: number; id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const cur = options.find((o) => o.value === value);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = root.current?.getBoundingClientRect();
      if (!r) return;
      const h = Math.min(options.length * 44 + 8, 320);
      const up = r.bottom + 6 + h > innerHeight && r.top - 6 - h > 0;
      setPos({ left: r.left, top: up ? r.top - 6 - h : r.bottom + 6, width: r.width, up });
    };
    place();
    addEventListener("resize", place); addEventListener("scroll", place, true);
    return () => { removeEventListener("resize", place); removeEventListener("scroll", place, true); };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    const out = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", out);
    return () => document.removeEventListener("pointerdown", out);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const key = (e: React.KeyboardEvent) => {
    if (!open && ["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); setOpen(true); return; }
    if (!open) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % options.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + options.length) % options.length); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onChange(options[active].value); setOpen(false); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  };

  return (
    <div ref={root} className={cn("select", className)} style={{ width }}>
      <button id={id} type="button" disabled={!options.length} className="select-trigger" aria-haspopup="listbox" aria-expanded={open} data-open={open || undefined} onClick={() => setOpen((o) => !o)} onKeyDown={key}>
        {cur?.icon && <span className="select-icon">{cur.icon}</span>}
        <span className="select-value">{cur?.label ?? placeholder}</span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ type: "spring", duration: 0.35, bounce: 0 }} className="select-chev"><ChevronDown size={14} /></motion.span>
      </button>
      {typeof document !== "undefined" && createPortal(<AnimatePresence>
        {open && pos && (
          <motion.ul ref={menu} role="listbox" className="select-menu" style={{ position: "fixed", left: pos.left, top: pos.top, width: Math.max(pos.width, 180), right: "auto", transformOrigin: pos.up ? "bottom center" : "top center" }}
            initial={{ opacity: 0, y: pos.up ? 6 : -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.99, transition: { duration: QUICK, ease: ARRIVE } }} transition={{ duration: FAST, ease: ARRIVE }}>
            {options.map((o, i) => (
              <li key={o.value} role="option" aria-selected={o.value === value} className="select-option"
                onPointerMove={() => setActive(i)} onClick={() => { onChange(o.value); setOpen(false); }}>
                {i === active && <motion.span layoutId={`sel-${className ?? ""}`} className="select-hl" transition={{ type: "spring", duration: 0.2, bounce: 0 }} />}
                {o.icon && <span className="select-icon">{o.icon}</span>}
                <span className="select-label">{o.label}{o.hint && <small>{o.hint}</small>}</span>
                {o.value === value && <Check size={14} className="select-check" />}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>, document.body)}
    </div>
  );
}

/* ---------------------------------------------------------------- Dialogs (no browser prompts) */

type DialogReq =
  | { kind: "confirm"; title: string; body?: ReactNode; confirm?: string; danger?: boolean; icon?: ReactNode; resolve: (v: boolean) => void }
  | { kind: "prompt"; title: string; body?: ReactNode; label?: string; value?: string; placeholder?: string; inputType?: "text" | "password"; confirm?: string; icon?: ReactNode; validate?: (v: string) => string | null; resolve: (v: string | null) => void };

let push: ((r: DialogReq) => void) | null = null;

export const dialog = {
  confirm: (o: Omit<Extract<DialogReq, { kind: "confirm" }>, "kind" | "resolve">) =>
    new Promise<boolean>((resolve) => push ? push({ kind: "confirm", ...o, resolve }) : resolve(false)),
  prompt: (o: Omit<Extract<DialogReq, { kind: "prompt" }>, "kind" | "resolve">) =>
    new Promise<string | null>((resolve) => push ? push({ kind: "prompt", ...o, resolve }) : resolve(null)),
};

export function DialogHost() {
  const [req, setReq] = useState<DialogReq | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const back = useRef<HTMLElement | null>(null);

  useEffect(() => {
    push = (r) => { back.current = document.activeElement as HTMLElement; setErr(null); setText(r.kind === "prompt" ? r.value ?? "" : ""); setReq(r); };
    return () => { push = null; };
  }, []);
  useLayoutEffect(() => {
    if (req?.kind === "prompt") { input.current?.focus(); input.current?.select(); }
    if (req?.kind === "confirm") cancel.current?.focus();
  }, [req]);

  const close = useCallback((ok: boolean) => {
    if (!req) return;
    if (req.kind === "confirm") req.resolve(ok);
    else {
      if (ok) {
        const v = req.inputType === "password" ? text : text.trim();
        const e = !v ? "This can't be empty" : req.validate?.(v) ?? null;
        if (e) { setErr(e); return; }
        req.resolve(v);
      } else req.resolve(null);
    }
    setReq(null);
    back.current?.focus?.();
  }, [req, text]);

  useEffect(() => {
    if (!req) return;
    const k = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close(false);
      }
      if (event.key === "Tab") {
        const controls = form.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), a[href]");
        if (!controls?.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (!form.current?.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [req, close]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {req && (
        <motion.div className="dlg-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: QUICK } }} transition={{ duration: FAST }} onPointerDown={(e) => e.target === e.currentTarget && close(false)}>
          <motion.form ref={form} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={req.body ? bodyId : undefined} className="dlg" onSubmit={(e) => { e.preventDefault(); close(true); }}
            initial={{ opacity: 0, y: 8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 4, scale: 0.98, transition: { duration: QUICK, ease: ARRIVE } }}
            transition={{ duration: FAST, ease: ARRIVE }}>
            {req.icon && <span className="dlg-icon" data-danger={req.kind === "confirm" && req.danger || undefined}>{req.icon}</span>}
            <div id={titleId} className="dlg-title">{req.title}</div>
            {req.body && <div id={bodyId} className="dlg-body">{req.body}</div>}
            {req.kind === "prompt" && (
              <label className="dlg-field">
                {req.label && <span>{req.label}</span>}
                <input ref={input} className="input" type={req.inputType ?? "text"} autoComplete={req.inputType === "password" ? "new-password" : undefined} value={text} placeholder={req.placeholder} onChange={(e) => { setText(e.target.value); setErr(null); }} />
                <AnimatePresence>{err && <motion.small className="err" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>{err}</motion.small>}</AnimatePresence>
              </label>
            )}
            <div className="dlg-actions">
              <button ref={cancel} type="button" className="btn ghost" onClick={() => close(false)}>Cancel</button>
              <motion.button whileTap={{ scale: 0.97 }} className={cn("btn", req.kind === "confirm" && req.danger ? "danger-solid" : "primary")} type="submit">
                {req.confirm ?? (req.kind === "prompt" ? "Save" : "Continue")}
              </motion.button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ---------------------------------------------------------------- Skeleton bones */

export function Bone({ w = "100%", h = 10, r = 6, className, style }: { w?: number | string; h?: number; r?: number; className?: string; style?: React.CSSProperties }) {
  return <span className={cn("bone", className)} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden />;
}

export function CardSkeleton({ lines = 2, big = true }: { lines?: number; big?: boolean }) {
  return (
    <div className="card sk-card" aria-busy>
      <div className="row-gap" style={{ marginBottom: 14 }}><Bone w={16} h={16} r={5} /><Bone w={90} /></div>
      {big && <Bone w={110} h={24} r={7} style={{ marginBottom: 12 }} />}
      {Array.from({ length: lines }, (_, i) => <Bone key={i} w={["72%", "54%", "64%"][i % 3]} h={8} style={{ marginTop: 8 }} />)}
    </div>
  );
}

export function RowsSkeleton({ rows = 6, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="card card-flush" aria-busy>
      <div className="sk-row sk-head">{Array.from({ length: cols }, (_, c) => <Bone key={c} w={c === 0 ? 80 : 50} h={7} />)}</div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="sk-row" style={{ gridTemplateColumns: `2fr repeat(${cols - 1}, 1fr)` }}>
          <span className="row-gap" style={{ flexWrap: "nowrap" }}><Bone w={28} h={28} r={8} /><Bone w={["60%", "44%", "52%", "70%"][r % 4]} /></span>
          {Array.from({ length: cols - 1 }, (_, c) => <Bone key={c} w={["50%", "36%", "44%"][(r + c) % 3]} h={8} />)}
        </div>
      ))}
    </div>
  );
}

export function GridSkeleton({ count = 6, className = "grid g3" }: { count?: number; className?: string }) {
  return <div className={className}>{Array.from({ length: count }, (_, i) => <CardSkeleton key={i} lines={2} big={false} />)}</div>;
}

/* ---------------------------------------------------------------- Scales hatch */

export function Scales({ size = 10, className, orientation = "diagonal" }: { size?: number; className?: string; orientation?: "diagonal" | "vertical" | "horizontal" }) {
  return <span aria-hidden className={cn("scales", className)} data-o={orientation} style={{ ["--scales-size" as string]: `${size}px` }} />;
}

/* ---------------------------------------------------------------- Flat shader (pink tide) */

const TIDE = `
precision mediump float;
uniform vec2 u_res; uniform float u_time; uniform vec2 u_mouse; uniform float u_dpr;
uniform vec3 u_paper; uniform vec3 u_soft; uniform vec3 u_brand;
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float t = u_time * 0.18;
  float m = (u_mouse.x - 0.5) * 0.06;
  float w1 = 0.62 + m + 0.07 * sin(uv.x * 5.5 + t * 2.0) + 0.035 * sin(uv.x * 12.0 - t * 3.1);
  float w2 = 0.36 - m + 0.06 * sin(uv.x * 4.2 - t * 1.7 + 1.3) + 0.03 * sin(uv.x * 10.0 + t * 2.6);
  float w3 = 0.14 + 0.04 * sin(uv.x * 7.0 + t * 2.4 + 2.0);
  vec3 c = u_paper;
  vec2 p = gl_FragCoord.xy / u_dpr;
  float hatch = step(mod(p.x + p.y, 10.0), 1.0);
  if (uv.y < w1) c = mix(u_soft, u_brand, hatch * 0.35);
  if (uv.y < w2) c = u_brand;
  if (uv.y < w3) c = mix(u_brand, u_paper, hatch * 0.5);
  gl_FragColor = vec4(c, 1.0);
}`;

const hex = (v: string): [number, number, number] => {
  const h = v.trim().replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export function ShaderCanvas({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl", { antialias: false, premultipliedAlpha: false });
    if (!canvas || !gl) return;
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}"));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, TIDE));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const mouse = [0.5, 0.5];
    const onMove = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); mouse[0] = (e.clientX - r.left) / r.width; mouse[1] = 1 - (e.clientY - r.top) / r.height; };
    canvas.parentElement?.addEventListener("pointermove", onMove);

    let raf = 0, visible = true;
    const start = performance.now();
    const draw = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = canvas.clientWidth * dpr, h = canvas.clientHeight * dpr;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      const css = getComputedStyle(document.documentElement);
      gl.uniform3fv(u("u_paper"), hex(css.getPropertyValue("--shader-paper") || "#f4ebd9"));
      gl.uniform3fv(u("u_soft"), hex(css.getPropertyValue("--shader-soft") || "#ffd3e4"));
      gl.uniform3fv(u("u_brand"), hex(css.getPropertyValue("--shader-brand") || "#ff5fa2"));
      gl.uniform2f(u("u_res"), w, h);
      gl.uniform1f(u("u_time"), reduced ? 4 : (performance.now() - start) / 1000);
      gl.uniform2f(u("u_mouse"), mouse[0], mouse[1]);
      gl.uniform1f(u("u_dpr"), dpr);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      setReady(true);
      if (!reduced && visible) raf = requestAnimationFrame(draw);
    };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; cancelAnimationFrame(raf); if (visible) draw(); });
    io.observe(canvas);
    draw();
    const theme = new MutationObserver(() => { if (reduced || !visible) draw(); });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-accent"] });
    return () => { cancelAnimationFrame(raf); io.disconnect(); theme.disconnect(); canvas.parentElement?.removeEventListener("pointermove", onMove); };
  }, [reduced]);

  return <canvas ref={ref} className={cn("shader", className)} data-ready={ready || undefined} aria-hidden />;
}

/** Best brand mark for an AI provider, matched by its id, name or URL. */
export function providerBrand(hint: string): string | null {
  const h = hint.toLowerCase();
  if (h.includes("gemini") || h.includes("google")) return "gemini";
  for (const [key, brand] of [["ollama", "ollama"], ["openai", "openai"], ["anthropic", "anthropic"], ["claude", "anthropic"], ["mistral", "mistral"], ["huggingface", "huggingface"], ["hf.co", "huggingface"], ["grok", "x"], ["x.ai", "x"], ["xai", "x"]] as const) {
    if (h.includes(key)) return brand;
  }
  return null;
}
