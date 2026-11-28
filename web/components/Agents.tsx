"use client";
import { useEffect, useState } from "react";
import { Plus, Square } from "lucide-react";
import { api } from "./api";
import { Step, ToolStep } from "./Steps";

type Agent = { id: string; name: string; goal: string; status: string; steps: Step[]; result: string | null; started: string };

const tone = (s: string) => (s === "running" ? "run" : s === "done" ? "ok" : s === "failed" ? "bad" : undefined);

export default function Agents() {
  const [list, setList] = useState<Agent[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");

  const load = () => api<Agent[]>("/api/agents").then(setList).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 2000); return () => clearInterval(t); }, []);

  const spawn = async () => {
    if (!goal.trim()) return;
    await api("/api/agents", { method: "POST", body: JSON.stringify({ name: name || goal.slice(0, 40), goal }) });
    setName(""); setGoal(""); load();
  };

  const cur = list.find((a) => a.id === open) ?? list[0];

  return (
    <div className="grid" style={{ gridTemplateColumns: "minmax(0, 320px) minmax(0, 1fr)", alignItems: "start" }}>
      <div className="grid" style={{ gap: 14 }}>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="card-title">New agent</div>
          <input className="input" placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
          <textarea className="input" rows={4} placeholder="Goal, e.g. Install Nextcloud with Docker on port 8081 and tell me the admin URL" value={goal} onChange={(e) => setGoal(e.target.value)} />
          <button className="btn primary" onClick={spawn} disabled={!goal.trim()}><Plus size={14} /> Start agent</button>
        </div>
        <div className="card" style={{ padding: 6 }}>
          {list.length === 0 && <div className="faint" style={{ padding: 12 }}>No agents yet.</div>}
          {list.map((a) => (
            <button key={a.id} className="nav" data-active={cur?.id === a.id || undefined} onClick={() => setOpen(a.id)}>
              <span className="dot" data-tone={tone(a.status)} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
              <span className="faint" style={{ marginLeft: "auto", fontSize: 12 }}>{a.steps.length}</span>
            </button>
          ))}
        </div>
      </div>
      {cur ? (
        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
            <span className="dot" data-tone={tone(cur.status)} />
            <div style={{ fontWeight: 600 }}>{cur.name}</div>
            <span className="badge" data-tone={cur.status === "done" ? "ok" : cur.status === "failed" ? "bad" : cur.status === "running" ? "accent" : undefined}>{cur.status}</span>
            {cur.status === "running" && (
              <button className="btn" style={{ marginLeft: "auto" }} onClick={() => api(`/api/agents/${cur.id}`, { method: "DELETE" }).then(load)}>
                <Square size={12} /> Stop
              </button>
            )}
          </div>
          <div className="muted" style={{ marginBottom: 12, whiteSpace: "pre-wrap" }}>{cur.goal}</div>
          {cur.steps.map((s, i) => s.kind === "tool" ? <ToolStep key={i} s={s} /> : <div key={i} style={{ margin: "8px 0", whiteSpace: "pre-wrap" }}>{s.text}</div>)}
          {cur.status === "running" && <div className="faint" style={{ marginTop: 10 }}><span className="thinking"><i /><i /><i /></span> working</div>}
          {cur.result && cur.status !== "done" && <div className="err" style={{ marginTop: 10 }}>{cur.result}</div>}
        </div>
      ) : <div className="card faint">Start an agent to see its live log here.</div>}
    </div>
  );
}
