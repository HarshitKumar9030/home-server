"use client";
// Remote browser: headless Chromium sessions on the server that keep running when this tab
// (or the dashboard) closes. The viewer speaks CDP through /ws/browser/:id: it streams
// screencast frames into an <img> and sends mouse, wheel and key input back.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Globe, Lock, Pause, Play, Plus, RotateCw, Trash2, X } from "lucide-react";
import { api, wsUrl } from "./api";
import { dialog, BrandIcon, CardSkeleton } from "./ui/kit";
import { AnimatePresence, motion, ARRIVE } from "./motion";
import { Empty } from "./Illustrations";

type S = { id: string; name: string; created: number; running: boolean; tab_count: number; title: string | null; url: string | null };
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

type Tab = { id: string; title: string; url: string; favicon?: string };

function Viewer({ s, onGone }: { s: S; onGone: () => void }) {
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState<string | null>(null);

  const loadTabs = useCallback(() => api<Tab[]>(`/api/browsers/${s.id}/tabs`).then((t) => {
    setTabs(t);
    setActive((a) => (a && t.some((x) => x.id === a) ? a : t[0]?.id ?? null));
  }).catch(() => onGone()), [s.id, onGone]);
  useEffect(() => { loadTabs(); const t = setInterval(loadTabs, 3000); return () => clearInterval(t); }, [loadTabs]);

  const newTab = async (url = "") => {
    const r = await api<{ id: string }>(`/api/browsers/${s.id}/tabs`, { method: "POST", body: JSON.stringify({ url }) });
    await loadTabs(); setActive(r.id);
  };
  const closeTab = async (id: string) => {
    if (tabs.length === 1) await newTab();
    await api(`/api/browsers/${s.id}/tabs/${id}`, { method: "DELETE" });
    loadTabs();
  };

  return (
    <div className="card card-flush browser">
      <div className="tab-strip">
        <AnimatePresence initial={false}>
          {tabs.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: "auto" }} exit={{ opacity: 0, width: 0 }}
              transition={{ duration: 0.22, ease: ARRIVE }} className="btab" data-active={t.id === active || undefined} onClick={() => setActive(t.id)}
              onAuxClick={(e) => e.button === 1 && closeTab(t.id)}>
              {t.favicon ? <img src={t.favicon} alt="" width={14} height={14} /> : <Globe size={13} />}
              <span>{t.title || t.url || "New tab"}</span>
              <button className="btab-x" aria-label="Close tab" onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}><X size={12} /></button>
            </motion.div>
          ))}
        </AnimatePresence>
        <button className="btn ghost icon" style={{ width: 26, height: 26 }} title="New tab" onClick={() => newTab()}><Plus size={14} /></button>
      </div>
      {active && <TabView key={active} browser={s.id} tab={active} onTitle={loadTabs} onOpen={(u) => newTab(u)} />}
    </div>
  );
}

function TabView({ browser, tab, onTitle, onOpen }: { browser: string; tab: string; onTitle: () => void; onOpen: (u: string) => void }) {
  const img = useRef<HTMLImageElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const ws = useRef<WebSocket | null>(null);
  const seq = useRef(1);
  const waiting = useRef(new Map<number, (r: any) => void>()); // eslint-disable-line @typescript-eslint/no-explicit-any
  const editing = useRef(false);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [nav, setNav] = useState({ back: false, fwd: false });
  const [state, setState] = useState<"connecting" | "live" | "closed">("connecting");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const send = useCallback((method: string, params: object = {}): Promise<any> => new Promise((res) => {
    if (ws.current?.readyState !== 1) return res(null);
    const id = seq.current++;
    waiting.current.set(id, res);
    ws.current.send(JSON.stringify({ id, method, params }));
  }), []);

  const refreshHistory = useCallback(async () => {
    const h = await send("Page.getNavigationHistory");
    if (!h) return;
    setNav({ back: h.currentIndex > 0, fwd: h.currentIndex < h.entries.length - 1 });
    const cur = h.entries[h.currentIndex];
    if (cur && !editing.current) setUrl(cur.url);
  }, [send]);

  useEffect(() => {
    const sock = new WebSocket(wsUrl(`/ws/browser/${browser}/${tab}`));
    ws.current = sock;
    sock.onopen = async () => {
      setState("live");
      send("Page.enable");
      send("Page.bringToFront");
      send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
      send("Page.startScreencast", { format: "jpeg", quality: 75, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
      refreshHistory();
    };
    sock.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && waiting.current.has(m.id)) { waiting.current.get(m.id)!(m.result ?? null); waiting.current.delete(m.id); return; }
      if (m.method === "Page.screencastFrame") {
        if (img.current) img.current.src = `data:image/jpeg;base64,${m.params.data}`;
        send("Page.screencastFrameAck", { sessionId: m.params.sessionId });
      } else if (m.method === "Page.frameStartedLoading") setLoading(true);
      else if (m.method === "Page.frameStoppedLoading" || m.method === "Page.loadEventFired") { setLoading(false); refreshHistory(); onTitle(); }
      else if (m.method === "Page.frameNavigated" || m.method === "Page.navigatedWithinDocument") refreshHistory();
      else if (m.method === "Page.windowOpen") onOpen(m.params.url);
    };
    sock.onclose = () => setState("closed");
    // Closing the viewer only stops streaming; the tab keeps running on the server.
    return () => { try { sock.send(JSON.stringify({ id: 0, method: "Page.stopScreencast" })); } catch {} sock.close(); };
  }, [browser, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (u: string) => {
    const target = /^[a-z]+:\/\//i.test(u) ? u : u.includes(".") && !u.includes(" ") ? `https://${u}` : `https://www.google.com/search?q=${encodeURIComponent(u)}`;
    send("Page.navigate", { url: target });
    editing.current = false;
    view.current?.focus();
  };
  const step = async (delta: number) => {
    const h = await send("Page.getNavigationHistory");
    const e = h?.entries[h.currentIndex + delta];
    if (e) send("Page.navigateToHistoryEntry", { entryId: e.id });
  };

  const point = (e: React.MouseEvent | React.WheelEvent) => {
    const r = img.current!.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / r.width) * W), y: Math.round(((e.clientY - r.top) / r.height) * H) };
  };
  const mods = (e: React.MouseEvent | React.KeyboardEvent) => (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
  const mouse = (type: string, e: React.MouseEvent) =>
    send("Input.dispatchMouseEvent", { type, ...point(e), modifiers: mods(e), button: type === "mouseMoved" && !e.buttons ? "none" : ["left", "middle", "right"][e.button] ?? "left", buttons: e.buttons, clickCount: type === "mouseMoved" ? 0 : e.detail || 1 });
  const lastMove = useRef(0);
  const key = async (e: React.KeyboardEvent) => {
    const cmd = e.ctrlKey || e.metaKey;
    // Paste from your clipboard into the remote page.
    if (cmd && e.key.toLowerCase() === "v") {
      if (!navigator.clipboard?.readText) return;
      e.preventDefault();
      try { const t = await navigator.clipboard.readText(); if (t) send("Input.insertText", { text: t }); } catch {}
      return;
    }
    e.preventDefault();
    if (e.key.length === 1 && !cmd && !e.altKey) { send("Input.insertText", { text: e.key }); return; }
    const base = { key: e.key, code: e.code, windowsVirtualKeyCode: e.keyCode, nativeVirtualKeyCode: e.keyCode, modifiers: mods(e) };
    // Map Cmd to Ctrl so shortcuts like select-all and copy work from a Mac.
    if (e.metaKey) base.modifiers = (base.modifiers & ~4) | 2;
    send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
    send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  };

  return (
    <>
      <div className="browser-bar">
        <button className="btn ghost icon" title="Back" disabled={!nav.back} onClick={() => step(-1)}><ArrowLeft size={15} /></button>
        <button className="btn ghost icon" title="Forward" disabled={!nav.fwd} onClick={() => step(1)}><ArrowRight size={15} /></button>
        <button className="btn ghost icon" title={loading ? "Stop" : "Reload"} onClick={() => send(loading ? "Page.stopLoading" : "Page.reload")}>{loading ? <X size={15} /> : <RotateCw size={14} />}</button>
        <form className="url-pill" onSubmit={(e) => { e.preventDefault(); go(url); }}>
          {url.startsWith("https") ? <Lock size={12} /> : <Globe size={12} />}
          <input value={url} spellCheck={false} onFocus={(e) => { editing.current = true; e.target.select(); }} onBlur={() => { editing.current = false; }} onChange={(e) => setUrl(e.target.value)} />
        </form>
        <span className="badge" data-tone={state === "live" ? "ok" : undefined}>{state === "live" ? "Live" : state === "connecting" ? "Connecting" : "Closed"}</span>
      </div>
      <div className="browser-load"><motion.i animate={{ scaleX: loading ? 0.8 : 0, opacity: loading ? 1 : 0 }} transition={{ duration: loading ? 2.5 : 0.25, ease: ARRIVE }} /></div>
      <div className="browser-view" ref={view} tabIndex={0} onKeyDown={key} onPaste={(event) => {
        event.preventDefault();
        const text = event.clipboardData.getData("text");
        if (text) send("Input.insertText", { text });
      }}>
        <img ref={img} alt="" draggable={false}
          onMouseDown={(e) => { view.current?.focus(); mouse("mousePressed", e); }}
          onMouseUp={(e) => mouse("mouseReleased", e)}
          onMouseMove={(e) => { const n = performance.now(); if (n - lastMove.current > 30) { lastMove.current = n; mouse("mouseMoved", e); } }}
          onWheel={(e) => send("Input.dispatchMouseEvent", { type: "mouseWheel", ...point(e), deltaX: e.deltaX, deltaY: e.deltaY })}
          onContextMenu={(e) => e.preventDefault()} />
      </div>
    </>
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

  if (!data) return <div className="grid" style={{ gridTemplateColumns: "minmax(0, 240px) minmax(0, 1fr)" }}><CardSkeleton lines={3} big={false} /><div className="card" style={{ height: 420 }}><span className="bone" style={{ width: "100%", height: "100%", borderRadius: 10 }} /></div></div>;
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
                    <span className="faint" style={{ display: "block", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.running ? `${x.tab_count} tab${x.tab_count === 1 ? "" : "s"} · ${x.url?.replace(/^https?:\/\//, "") ?? ""}` : `Paused · ${x.tab_count} tab${x.tab_count === 1 ? "" : "s"} saved, click to resume`}</span>
                  </span>
                  {!x.running && <Play size={13} />}
                  {x.running && <button className="btn ghost icon" style={{ width: 24, height: 24 }} title="Pause (keeps tabs and logins, frees memory)"
                    onClick={(e) => { e.stopPropagation(); api(`/api/browsers/${x.id}/stop`, { method: "POST" }).then(load); }}><Pause size={13} /></button>}
                  <button className="btn ghost icon" style={{ width: 24, height: 24 }} title="Close browser"
                    onClick={(e) => { e.stopPropagation(); dialog.confirm({ title: "Delete this browser?", body: "Its tabs, cookies, saved logins and history are deleted. Downloads on the NAS stay.", confirm: "Delete", danger: true, icon: <Trash2 size={18} /> }).then((ok) => { if (ok) api(`/api/browsers/${x.id}`, { method: "DELETE" }).then(() => { if (open === x.id) setOpen(null); load(); }); }); }}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {!data.sessions.length && <div className="faint" style={{ padding: 10, fontSize: 12.5 }}>No browsers yet.</div>}
        </div>
        <div className="faint" style={{ fontSize: 12, lineHeight: 1.5 }}>Each browser is a full Chrome profile on the server: logins, cookies, history and open tabs are kept, even across reboots. Downloads save to the NAS in <span className="mono">Downloads</span>.</div>
      </div>
      {cur ? <Viewer key={cur.id} s={cur} onGone={load} /> : (
        <div className="card"><Empty illo={<BrowserIllo />} title="A browser that keeps running">
          Start one to download big files, keep a session logged in, or browse from your server&apos;s connection. It stays alive after you close the dashboard.
        </Empty></div>
      )}
    </div>
  );
}
