"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, Workflow } from "lucide-react";
import { api } from "./api";
import { Step, ToolStep } from "./Steps";
import { motion, ARRIVE } from "./motion";
import { ChatIllo } from "./Illustrations";

type Turn = { role: "user" | "ai"; text: string; steps?: Step[]; error?: boolean };

const SUGGESTIONS = [
  "Why is my server slow right now?",
  "Install Docker and run Jellyfin",
  "Set up Cloudflare Tunnel for this dashboard",
  "Check disk health and clean up old logs",
];

export default function Assistant({ onAgents }: { onAgents: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<unknown[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [turns, busy]);

  const send = async (text = input) => {
    if (!text.trim() || busy) return;
    setInput("");
    setTurns((t) => [...t, { role: "user", text }]);
    setBusy(true);
    try {
      const r = await api<{ reply: string; steps: Step[]; history: unknown[] }>("/api/ai/chat", {
        method: "POST", body: JSON.stringify({ message: text, history }),
      });
      setHistory(r.history);
      setTurns((t) => [...t, { role: "ai", text: r.reply, steps: r.steps.filter((s) => s.kind === "tool") }]);
    } catch (e) {
      setTurns((t) => [...t, { role: "ai", text: String((e as Error).message), error: true }]);
    } finally { setBusy(false); }
  };

  return (
    <div className="chat">
      <div className="thread">
        <div className="thread-inner">
          {turns.length === 0 && (
            <div className="empty">
              <div style={{ display: "grid", placeItems: "center", marginBottom: 12 }}><ChatIllo /></div>
              <div className="empty-title">What should your server do?</div>
              <div className="muted">The assistant can inspect, install, fix and automate. Long jobs run as background agents.</div>
              <div className="suggest">
                {SUGGESTIONS.map((s) => <button key={s} className="btn" onClick={() => send(s)}>{s}</button>)}
              </div>
            </div>
          )}
          {turns.map((t, i) =>
            t.role === "user" ? <motion.div key={i} className="msg-user" initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3, ease: ARRIVE }} style={{ transformOrigin: "bottom right" }}>{t.text}</motion.div> : (
              <motion.div key={i} className="msg-ai" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: ARRIVE }}>
                <div className="who"><Bot size={14} /> Assistant</div>
                {t.steps?.map((s, j) => <ToolStep key={j} s={s} />)}
                {t.steps?.some((s) => s.name === "spawn_agent") && (
                  <button className="btn" style={{ margin: "4px 0 10px", display: "flex" }} onClick={onAgents}><Workflow size={14} /> Open agents</button>
                )}
                <div style={{ color: t.error ? "var(--ss-danger-text)" : undefined }}>{t.text}</div>
              </motion.div>
            ))}
          {busy && <div className="msg-ai"><div className="who"><Bot size={14} /> Assistant <span className="thinking"><i /><i /><i /></span></div></div>}
          <div ref={end} />
        </div>
      </div>
      <div className="composer">
        <div className="composer-box">
          <textarea
            rows={1}
            placeholder="Ask the assistant to check, install or fix something…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          <button className="btn primary" style={{ width: 34, height: 34, padding: 0, borderRadius: 10 }} disabled={busy || !input.trim()} onClick={() => send()} aria-label="Send">
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
