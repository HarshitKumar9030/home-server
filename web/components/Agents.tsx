"use client";
import { useEffect, useState } from "react";
import { Plus, Square } from "lucide-react";
import { api } from "./api";
import { toast } from "./ui/toast";
import { Step, ToolStep } from "./Steps";
import { AnimatePresence, motion, ARRIVE } from "./motion";
import { AgentsIllo, Empty } from "./Illustrations";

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
    toast.success("Agent started", { description: "You'll get a notification when it finishes." });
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
          <AnimatePresence initial={false}>{list.map((a) => (
            <motion.button layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 30 }} transition={{ duration: 0.35, ease: ARRIVE }} key={a.id} className="nav" data-active={cur?.id === a.id || undefined} onClick={() => setOpen(a.id)}>
              <span className="dot" data-tone={tone(a.status)} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
              <span className="faint" style={{ marginLeft: "auto", fontSize: 12 }}>{a.steps.length}</span>
            </motion.button>
          ))}</AnimatePresence>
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
          {cur.steps.map((s, i) => (
            <motion.div key={cur.id + i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: ARRIVE }}>
              {s.kind === "tool" ? <ToolStep s={s} /> : <div style={{ margin: "8px 0", whiteSpace: "pre-wrap" }}>{s.text}</div>}
            </motion.div>))}
          {cur.status === "running" && <div className="faint" style={{ marginTop: 10 }}><span className="thinking"><i /><i /><i /></span> working</div>}
          {cur.result && cur.status !== "done" && <div className="err" style={{ marginTop: 10 }}>{cur.result}</div>}
        </div>
      ) : <div className="card"><Empty illo={<AgentsIllo />} title="No agents yet">Describe a job on the left, or ask the assistant. Each agent works on its own and logs every step here.</Empty></div>}
    </div>
  );
}
