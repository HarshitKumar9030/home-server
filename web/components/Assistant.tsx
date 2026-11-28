"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, Workflow } from "lucide-react";
import { api } from "./api";
import { Step, ToolStep } from "./Steps";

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
              <div className="brand-mark" style={{ width: 40, height: 40, borderRadius: 11, margin: "0 auto" }}><span /></div>
              <h2>What should your server do?</h2>
              <div className="muted">Folioo can inspect, install, fix and automate. Long jobs run as background agents.</div>
              <div className="suggest">
                {SUGGESTIONS.map((s) => <button key={s} className="btn" onClick={() => send(s)}>{s}</button>)}
              </div>
            </div>
          )}
          {turns.map((t, i) =>
            t.role === "user" ? <div key={i} className="msg-user">{t.text}</div> : (
              <div key={i} className="msg-ai">
                <div className="who"><Bot size={14} /> Folioo</div>
                {t.steps?.map((s, j) => <ToolStep key={j} s={s} />)}
                {t.steps?.some((s) => s.name === "spawn_agent") && (
                  <button className="btn" style={{ margin: "4px 0 10px" }} onClick={onAgents}><Workflow size={14} /> Open agents</button>
                )}
                <div style={{ color: t.error ? "var(--bad)" : undefined }}>{t.text}</div>
              </div>
            ))}
          {busy && <div className="msg-ai"><div className="who"><Bot size={14} /> Folioo <span className="thinking"><i /><i /><i /></span></div></div>}
          <div ref={end} />
        </div>
      </div>
      <div className="composer">
        <div className="composer-box">
          <textarea
            rows={1}
            placeholder="Ask Folioo to check, install or fix something…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          <button className="btn primary" style={{ width: 34, height: 34, padding: 0, justifyContent: "center" }} disabled={busy || !input.trim()} onClick={() => send()} aria-label="Send">
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
