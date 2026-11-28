"use client";
// Remote browser: headless Chromium sessions on the server that keep running when this tab
// (or the dashboard) closes. The viewer speaks CDP through /ws/browser/:id: it streams
// screencast frames into an <img> and sends mouse, wheel and key input back.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Globe, Lock, Play, Plus, RotateCw, Trash2 } from "lucide-react";
import { api, wsUrl } from "./api";
import { AnimatePresence, motion, ARRIVE } from "./motion";
import { Empty } from "./Illustrations";

type S = { id: string; name: string; created: number; running: boolean; title: string | null; url: string | null };
const W = 1280, H = 800;

function BrowserIllo() {
  return (
    <svg width="220" height="120" viewBox="0 0 220 120" aria-hidden="true" className="illo">
      <rect x="30" y="14" width="160" height="96" rx="10" fill="var(--ss-surface)" stroke="var(--ss-ink-4)" />
      <rect x="30" y="14" width="160" height="20" rx="10" fill="var(--ss-ink-2)" />
      <rect x="62" y="20" width="96" height="8" rx="4" fill="var(--ss-surface)" />
      <motion.rect x="44" y="46" height="8" rx="4" fill="var(--ss-accent)" initial={{ width: 0 }}
        animate={{ width: [0, 90, 90, 0] }} transition={{ duration: 3.6, times: [0, 0.3, 0.9, 1], ease: ARRIVE, repeat: Infinity, repeatDelay: 1.4 }} />
      {[62, 76, 90].map((y, i) => (
        <motion.rect key={y} x="44" y={y} height="6" rx="3" fill="var(--ss-ink-3)" initial={{ width: 0 }}
          animate={{ width: [0, [130, 110, 120][i], [130, 110, 120][i], 0] }} transition={{ duration: 3.6, times: [0.15 + i * 0.08, 0.45 + i * 0.08, 0.9, 1], ease: ARRIVE, repeat: Infinity, repeatDelay: 1.4 }} />
      ))}
    </svg>
  );
}

function Viewer({ s, onGone }: { s: S; onGone: () => void }) {
  const img = useRef<HTMLImageElement>(null);
  const ws = useRef<WebSocket | null>(null);
  const seq = useRef(1);
  const [url, setUrl] = useState(s.url ?? "");
  const [editing, setEditing] = useState(false);
  const [state, setState] = useState<"connecting" | "live" | "closed">("connecting");

  const send = useCallback((method: string, params: object = {}) => {
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify({ id: seq.current++, method, params }));
  }, []);

  useEffect(() => {
    const sock = new WebSocket(wsUrl(`/ws/browser/${s.id}`));
    ws.current = sock;
    sock.onopen = () => {
      setState("live");
      send("Page.enable");
      send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
      send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
    };
    sock.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.method === "Page.screencastFrame") {
        if (img.current) img.current.src = `data:image/jpeg;base64,${m.params.data}`;
        send("Page.screencastFrameAck", { sessionId: m.params.sessionId });
      } else if (m.method === "Page.frameNavigated" && !m.params.frame.parentId) {
        if (!editing) setUrl(m.params.frame.url);
      }
    };
    sock.onclose = () => { setState("closed"); onGone(); };
    // Closing the viewer stops streaming only; the browser itself keeps running on the server.
    return () => { try { sock.send(JSON.stringify({ id: 0, method: "Page.stopScreencast" })); } catch {} sock.close(); };
  }, [s.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const point = (e: React.MouseEvent | React.WheelEvent) => {
    const r = img.current!.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / r.width) * W), y: Math.round(((e.clientY - r.top) / r.height) * H) };
  };
  const mouse = (type: string, e: React.MouseEvent) =>
    send("Input.dispatchMouseEvent", { type, ...point(e), button: ["left", "middle", "right"][e.button] ?? "left", buttons: e.buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
  const key = (e: React.KeyboardEvent) => {
    e.preventDefault();
    const mods = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { send("Input.insertText", { text: e.key }); return; }
    const base = { key: e.key, code: e.code, windowsVirtualKeyCode: e.keyCode, modifiers: mods };
    send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
    send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  };
  const go = (u: string) => {
    const target = /^[a-z]+:\/\//i.test(u) ? u : u.includes(".") && !u.includes(" ") ? `https://${u}` : `https://www.google.com/search?q=${encodeURIComponent(u)}`;
    send("Page.navigate", { url: target });
    setEditing(false);
  };

  return (
    <div className="card card-flush browser">
      <div className="browser-bar">
        <button className="btn ghost icon" title="Back" onClick={() => send("Runtime.evaluate", { expression: "history.back()" })}><ArrowLeft size={15} /></button>
        <button className="btn ghost icon" title="Forward" onClick={() => send("Runtime.evaluate", { expression: "history.forward()" })}><ArrowRight size={15} /></button>
        <button className="btn ghost icon" title="Reload" onClick={() => send("Page.reload")}><RotateCw size={14} /></button>
        <form className="url-pill" onSubmit={(e) => { e.preventDefault(); go(url); }}>
          {url.startsWith("https") ? <Lock size={12} /> : <Globe size={12} />}
          <input value={url} onFocus={(e) => { setEditing(true); e.target.select(); }} onBlur={() => setEditing(false)} onChange={(e) => setUrl(e.target.value)} />
        </form>
        <span className="badge" data-tone={state === "live" ? "ok" : undefined}>{state === "live" ? "Live" : state === "connecting" ? "Connecting" : "Closed"}</span>
      </div>
      <div className="browser-view" tabIndex={0} onKeyDown={key}>
        <img ref={img} alt="" draggable={false}
          onMouseDown={(e) => { (e.currentTarget.parentElement as HTMLElement).focus(); mouse("mousePressed", e); }}
          onMouseUp={(e) => mouse("mouseReleased", e)}
          onMouseMove={(e) => e.buttons ? mouse("mouseMoved", e) : undefined}
          onWheel={(e) => send("Input.dispatchMouseEvent", { type: "mouseWheel", ...point(e), deltaX: e.deltaX, deltaY: e.deltaY })}
          onContextMenu={(e) => e.preventDefault()} />
      </div>
    </div>
  );
}

export default function Browser() {
  const [data, setData] = useState<{ available: boolean; sessions: S[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(() => api<{ available: boolean; sessions: S[] }>("/api/browsers").then((d) => {
    setData(d);
    setOpen((o) => o ?? d.sessions.find((x) => x.running)?.id ?? null);
  }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const create = async () => {
    setErr("");
    try {
      const r = await api<{ id: string }>("/api/browsers", { method: "POST", body: JSON.stringify({}) });
      setTimeout(async () => { await load(); setOpen(r.id); }, 1500);
    } catch (e) { setErr((e as Error).message); }
  };

  if (!data) return <div className="faint">Loading browsers…</div>;
  const cur = data.sessions.find((x) => x.id === open && x.running);

  return (
    <div className="grid" style={{ gridTemplateColumns: "minmax(0, 240px) minmax(0, 1fr)", alignItems: "start" }}>
      <div className="stack">
        <button className="btn primary" onClick={create} disabled={!data.available}><Plus size={14} /> New browser</button>
        {err && <div className="err">{err}</div>}
        {!data.available && <div className="faint" style={{ fontSize: 12.5 }}>Install Chromium on the server: <span className="mono">sudo snap install chromium</span></div>}
        <div className="card" style={{ padding: 6 }}>
          <AnimatePresence initial={false}>
            {data.sessions.map((x) => (
              <motion.div key={x.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                <div className="nav" data-active={open === x.id || undefined} style={{ height: "auto", padding: "8px 10px", alignItems: "flex-start" }}
                  onClick={() => x.running ? setOpen(x.id) : api(`/api/browsers/${x.id}/start`, { method: "POST" }).then(() => setTimeout(() => { load(); setOpen(x.id); }, 1500))}>
                  {open === x.id && <motion.span layoutId="browser-pill" className="nav-pill" />}
                  <span className="dot" data-tone={x.running ? "ok" : undefined} style={{ marginTop: 6 }} />
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span className="strong" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.title || x.name}</span>
                    <span className="faint" style={{ display: "block", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.running ? x.url?.replace(/^https?:\/\//, "") : "Stopped, click to resume"}</span>
                  </span>
                  {!x.running && <Play size={13} />}
                  <button className="btn ghost icon" style={{ width: 24, height: 24 }} title="Close browser"
                    onClick={(e) => { e.stopPropagation(); if (confirm("Close this browser? Its tabs, cookies and logins are deleted.")) api(`/api/browsers/${x.id}`, { method: "DELETE" }).then(() => { if (open === x.id) setOpen(null); load(); }); }}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {!data.sessions.length && <div className="faint" style={{ padding: 10, fontSize: 12.5 }}>No browsers yet.</div>}
        </div>
        <div className="faint" style={{ fontSize: 12, lineHeight: 1.5 }}>Browsers run on the server. Close this tab and downloads, uploads and logins keep going.</div>
      </div>
      {cur ? <Viewer key={cur.id} s={cur} onGone={load} /> : (
        <div className="card"><Empty illo={<BrowserIllo />} title="A browser that keeps running">
          Start one to download big files, keep a session logged in, or browse from your server&apos;s connection. It stays alive after you close the dashboard.
        </Empty></div>
      )}
    </div>
  );
}
