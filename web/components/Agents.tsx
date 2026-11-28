"use client";
import { useEffect, useState } from "react";
import { Plus, Square, HardDrive, ShieldCheck, Package, Cloud } from "lucide-react";
import { BrandIcon, Bone } from "./ui/kit";
import { api } from "./api";
import { toast } from "./ui/toast";
import { Step, ToolStep } from "./Steps";
import { AnimatePresence, motion, ARRIVE } from "./motion";
import { AgentsIllo, Empty } from "./Illustrations";

type Agent = { id: string; name: string; goal: string; status: string; steps: Step[]; result: string | null; started: string };

const tone = (s: string) => (s === "running" ? "run" : s === "done" ? "ok" : s === "failed" ? "bad" : undefined);

export default function Agents() {
  const [list, setList] = useState<Agent[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");

  const load = () => api<Agent[]>("/api/agents").then((l) => { setList(l); setLoaded(true); }).catch(() => {});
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
          <div className="chips">
            {[
              { icon: <BrandIcon name="nextcloud" size={12} />, label: "Nextcloud", goal: "Install Nextcloud with Docker on port 8081, then tell me the admin URL and how to log in." },
              { icon: <HardDrive size={12} />, label: "Disk audit", goal: "Find what is using the most disk space, list the top 15 folders and safe things to clean up. Don't delete anything." },
              { icon: <ShieldCheck size={12} />, label: "Security check", goal: "Audit SSH config, open ports, failed logins and pending security updates. Report risks in plain words. Change nothing." },
              { icon: <Package size={12} />, label: "Backups", goal: "Set up a nightly backup of /srv/nas/Documents and /srv/nas/Photos to /srv/nas/Backups with rsync and a systemd timer, keeping 7 days." },
              { icon: <Cloud size={12} />, label: "Tunnel", goal: "Check whether Tailscale and cloudflared are installed and running, and explain how to reach this server from outside." },
            ].map((c) => (
              <button key={c.label} type="button" className="chip chip-button" onClick={() => { setGoal(c.goal); setName(c.label); }}>
                <span className="chip-icon">{c.icon}</span><span className="chip-text">{c.label}</span>
              </button>
            ))}
          </div>
          <button className="btn primary" onClick={spawn} disabled={!goal.trim()}><Plus size={14} /> Start agent</button>
        </div>
        <div className="card" style={{ padding: 6 }}>
          {!loaded && [70, 52, 64].map((w, i) => <div key={i} className="row-gap" style={{ padding: "9px 10px", flexWrap: "nowrap" }}><Bone w={8} h={8} r={4} /><Bone w={`${w}%`} h={9} /></div>)}
          {loaded && list.length === 0 && <div className="faint" style={{ padding: 12, fontSize: 12.5 }}>No agents yet. Pick a chip above to start one.</div>}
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
