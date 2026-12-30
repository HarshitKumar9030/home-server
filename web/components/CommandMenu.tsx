"use client";
// Cmd+K: jump to a page, open or start an app, or hand the words to the assistant.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, CornerDownLeft, Play, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { ARRIVE, FAST, QUICK } from "./motion";
import { BrandIcon } from "./ui/kit";
import { useServer } from "./server";
import { api } from "./api";
import { toast } from "./ui/toast";

type Entry = { id: string; group: string; label: string; hint?: string; icon: React.ReactNode; run: () => void };

export default function CommandMenu({ open, onClose, pages, go, ask }: {
  open: boolean; onClose: () => void; go: (id: string) => void; ask: (text: string) => void;
  pages: { id: string; label: string; sub: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }> }[];
}) {
  const { apps, appHost, suggestions, refresh } = useServer();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) { back.current = document.activeElement as HTMLElement; setQ(""); setAt(0); }
    else back.current?.focus?.();
  }, [open]);

  const entries = useMemo<Entry[]>(() => {
    const text = q.trim().toLowerCase();
    const all: Entry[] = [
      ...pages.map((p) => ({ id: `page-${p.id}`, group: "Go to", label: p.label, hint: p.sub, icon: <p.icon size={16} strokeWidth={1.75} />, run: () => go(p.id) })),
      ...(apps ?? []).filter((a) => a.installed).map((a) => a.running && a.web
        ? { id: `app-${a.id}`, group: "Apps", label: `Open ${a.name}`, icon: <BrandIcon name={a.id} size={16} />, hint: "Running", run: () => window.open(`http://${appHost}:${a.port}`, "_blank", "noopener") }
        : a.running ? { id: `app-${a.id}`, group: "Apps", label: a.name, icon: <BrandIcon name={a.id} size={16} />, hint: "Running", run: () => go("apps") }
        : { id: `app-${a.id}`, group: "Apps", label: `Start ${a.name}`, icon: <Play size={15} />, hint: "Stopped", run: () => {
          toast.promise(api(`/api/apps/${a.id}/start`, { method: "POST" }).then(refresh), { loading: `Starting ${a.name}…`, success: `${a.name} is running`, error: (e) => (e as Error).message });
        } }),
    ];
    const hits = text ? all.filter((e) => `${e.label} ${e.hint ?? ""}`.toLowerCase().includes(text)) : all;
    const asks: Entry[] = text
      ? [{ id: "ask", group: "Assistant", label: q.trim(), hint: "Ask", icon: <CornerDownLeft size={15} />, run: () => ask(q.trim()) }]
      : suggestions.slice(0, 3).map((s) => ({ id: `ask-${s}`, group: "Assistant", label: s, icon: <CornerDownLeft size={15} />, run: () => ask(s) }));
    // A page or app match wins; otherwise the words are a question.
    return text ? [...hits.slice(0, 8), ...asks] : [...asks, ...hits];
  }, [q, pages, apps, appHost, suggestions, go, ask, refresh]);

  useEffect(() => setAt(0), [q]);
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [at]);

  const pick = (e?: Entry) => { if (!e) return; onClose(); e.run(); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => (i + 1) % entries.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => (i - 1 + entries.length) % entries.length); }
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); pick(entries[at]); }
    else if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "Tab") e.preventDefault();
  };

  if (typeof document === "undefined") return null;
  let group = "";
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="cmd-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: QUICK } }} transition={{ duration: QUICK }}>
          <motion.div className="cmd" role="dialog" aria-modal="true" aria-label="Search and ask" onKeyDown={key}
            initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.99, transition: { duration: QUICK, ease: ARRIVE } }} transition={{ duration: FAST, ease: ARRIVE }}>
            <label className="cmd-field">
              <Search size={17} />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a page or app, or ask a question" aria-label="Find a page or app, or ask a question"
                role="combobox" aria-expanded aria-controls="cmd-list" aria-activedescendant={entries[at] ? `cmd-${at}` : undefined} />
            </label>
            <div className="cmd-list" id="cmd-list" role="listbox" ref={list}>
              {entries.map((e, i) => {
                const head = e.group !== group ? <div className="cmd-group" role="presentation">{e.group}</div> : null;
                group = e.group;
                return (
                  <div key={e.id} role="presentation">
                    {head}
                    <div id={`cmd-${i}`} role="option" aria-selected={i === at} className="cmd-item" onPointerMove={() => setAt(i)} onClick={() => pick(e)}>
                      <span className="cmd-icon">{e.icon}</span><span className="cmd-label">{e.label}</span>
                      {e.hint && <span className="cmd-hint">{e.hint}</span>}
                      {e.label.startsWith("Open ") && <ArrowUpRight size={14} />}
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>, document.body);
}
