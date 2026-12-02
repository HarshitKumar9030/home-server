"use client";
// Notification center: the bell rings when new alerts arrive, a toast says what happened,
// and the popover keeps the history (agents, apps, disk, heat, failed services).
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ARRIVE, FAST, QUICK } from "./motion";
import { Markdown } from "./Markdown";
import { api } from "./api";
import { NotificationBell } from "./ui/notification-bell";
import { toast } from "./ui/toast";

type Note = { id: number; t: number; kind: "success" | "error" | "warning" | "info"; title: string; body: string; read: boolean };

const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
};
const isAgentReport = (note: Note) => note.kind === "success" && note.title.startsWith("Agent finished: ");

const TONE: Record<Note["kind"], string> = { success: "var(--ss-success)", error: "var(--ss-danger)", warning: "var(--ss-warning)", info: "var(--ss-accent)" };

export default function Notifications({ size = 34 }: { size?: number }) {
  const [items, setItems] = useState<Note[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const seen = useRef<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const load = () => api<{ unread: number; items: Note[] }>("/api/notifications").then((r) => {
    setItems(r.items); setUnread(r.unread);
    const top = r.items[0]?.id ?? 0;
    // toast only what arrived since the page loaded
    if (seen.current !== null) r.items.filter((n) => n.id > seen.current! && !n.read).reverse()
      .forEach((n) => toast[n.kind](n.title, { description: isAgentReport(n) ? undefined : n.body || undefined }));
    seen.current = Math.max(seen.current ?? 0, top);
  }).catch(() => {});

  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", out); addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); removeEventListener("keydown", esc); };
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && unread) { api("/api/notifications/read", { method: "POST" }).then(() => { setUnread(0); setItems((v) => v.map((n) => ({ ...n, read: true }))); }); }
  };

  return (
    <div ref={root} className="notif-root">
      <NotificationBell count={unread} size={size} color="red" onClick={toggle} aria-expanded={open} />
      <AnimatePresence>
        {open && (
          <motion.div className="notif-pop" role="region" aria-label="Notifications" initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.99, transition: { duration: QUICK, ease: ARRIVE } }} transition={{ duration: FAST, ease: ARRIVE }}>
            <div className="notif-head">
              <span className="strong">Notifications</span>
              {items.length > 0 && <button className="btn ghost" style={{ height: 26, marginLeft: "auto" }} onClick={() => api("/api/notifications", { method: "DELETE" }).then(load)}>Clear all</button>}
            </div>
            <div className="notif-list">
              {items.length === 0 && <div className="empty-note">You&apos;re all caught up. Agents, apps and alerts will show up here.</div>}
              <AnimatePresence initial={false}>
                {items.slice(0, 40).map((n) => (
                  <motion.div key={n.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="notif-item">
                    <span className="dot" style={{ background: TONE[n.kind] ?? "var(--ss-accent)", marginTop: 6 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="row-gap" style={{ flexWrap: "nowrap" }}>
                        <span className="strong" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.title}</span>
                        <span className="faint" style={{ marginLeft: "auto", fontSize: 11.5, flex: "none" }}>{ago(n.t)}</span>
                      </div>
                      {n.body && (isAgentReport(n)
                        ? <div className="md notif-body"><Markdown text={n.body} hideImages /></div>
                        : <div className="muted notif-body">{n.body}</div>)}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
