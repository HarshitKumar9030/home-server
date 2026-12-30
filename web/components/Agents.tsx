"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Activity, ChevronRight, Copy, Plus, Square, HardDrive, ShieldCheck, Package, Cloud } from "lucide-react";
import { BrandIcon, Bone, dialog, Orb } from "./ui/kit";
import { elapsed } from "./Overview";
import { useServer } from "./server";
import { api, copyText } from "./api";
import { toast } from "./ui/toast";
import { type Step, ToolStep } from "./Steps";
import { Markdown } from "./Markdown";
import { AgentsIllo, Empty } from "./Illustrations";

type Agent = { id: string; name: string; goal: string; status: string; steps: Step[]; result: string | null; started: string };

const labels: Record<string, string> = { running: "Working", done: "Finished", failed: "Failed", cancelled: "Stopped" };
const runTone = (status: string) => ({ running: "run", done: "ok", failed: "bad" }[status]);
const startedAt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function partialOutput(steps: Step[]) {
  const sections: string[] = [];
  let current = "";
  for (const step of steps) {
    if (step.kind === "delta") current += step.text ?? "";
    else {
      if (current.trim()) sections.push(current);
      current = "";
      if (step.kind === "text" && step.text?.trim()) sections.push(step.text);
    }
  }
  if (current.trim()) sections.push(current);
  return sections.join("\n\n");
}

export default function Agents() {
  const [list, setList] = useState<Agent[] | null>(null);
  const [failure, setFailure] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const { refresh: refreshServer } = useServer();

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      let delay = 5000;
      try {
        const runs = await api<Agent[]>("/api/agents", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setList(runs);
        setFailure("");
        if (runs.some((run) => run.status === "running")) delay = 1600;
      } catch (error) {
        if (!controller.signal.aborted) setFailure((error as Error).message);
      }
      if (!controller.signal.aborted) timer = setTimeout(load, delay);
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [refresh]);

  const cur = list?.find((run) => run.id === open) ?? list?.[0];
  const output = cur?.status === "done" && cur.result?.trim() ? cur.result : partialOutput(cur?.steps ?? []);
  const tools = cur?.steps.filter((step) => step.kind === "tool") ?? [];
  const args = (tools.at(-1)?.args ?? {}) as Record<string, unknown>;
  const last = tools.length ? String(args.command ?? args.path ?? args.query ?? tools.at(-1)?.name ?? "") : "";
  const running = list?.filter((run) => run.status === "running").length ?? 0;

  async function spawn(event: FormEvent) {
    event.preventDefault();
    const task = goal.trim();
    if (!task || starting) return;
    setStarting(true);
    try {
      const { id } = await api<{ id: string }>("/api/agents", {
        method: "POST", body: JSON.stringify({ name: name.trim() || task.slice(0, 40), goal: task }),
      });
      setOpen(id);
      setName("");
      setGoal("");
      setRefresh((value) => value + 1);
      refreshServer();
      toast.success("Agent started", { description: "You'll get a notification when it finishes." });
    } catch (error) { toast.error((error as Error).message); }
    finally { setStarting(false); }
  }

  async function stop(run: Agent) {
    if (stopping || !await dialog.confirm({ title: `Stop ${run.name}?`, body: "The agent will stop. Changes already made will remain.", confirm: "Stop agent" })) return;
    setStopping(true);
    try {
      await api(`/api/agents/${run.id}`, { method: "DELETE" });
      setRefresh((value) => value + 1);
    } catch (error) { toast.error((error as Error).message); }
    finally { setStopping(false); }
  }

  return (
    <div className="card agents-layout">
      <aside className="agents-rail">
        <details className="agent-composer" open={!cur || undefined}>
          <summary><Plus size={15} /> New agent <ChevronRight className="agent-activity-chevron" size={14} /></summary>
          <form className="stack" onSubmit={spawn} aria-label="New agent">
          <label className="agent-field">Name <span className="faint">(optional)</span>
            <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="agent-field">Goal
            <textarea className="input" rows={4} required value={goal} placeholder="For example, check which folders are using the most storage." onChange={(event) => setGoal(event.target.value)} />
          </label>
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
          <button className="btn primary" type="submit" disabled={starting || !goal.trim()}><Plus size={14} /> {starting ? "Starting…" : "Start agent"}</button>
          </form>
        </details>
        <section className="agent-history" aria-label="Run history">
          <div className="row-gap"><h2 className="card-title">Runs</h2>
            {running > 0 && <span className="faint">{running} working</span>}
          </div>
          {failure && <p className="err" role="status">{failure} <button className="btn ghost" onClick={() => setRefresh((value) => value + 1)}>Retry</button></p>}
          {!list && !failure && <Bone w="65%" />}
          {list?.length === 0 && <p className="muted">New runs will appear here.</p>}
          <div className="agent-run-list">{list?.map((run) => <button type="button" className="agent-run" key={run.id} aria-pressed={cur?.id === run.id}
            onClick={() => setOpen(run.id)}>
            <strong>{run.name}</strong>
            <span className="agent-run-meta">
              <span className="state">{run.status === "running" ? <Orb /> : <span className="dot" data-tone={runTone(run.status)} />}{labels[run.status] ?? run.status}</span>
              <time className="faint" dateTime={run.started}>{startedAt.format(new Date(run.started))}</time>
            </span>
          </button>)}</div>
        </section>
      </aside>
      {cur ? <article className="agent-detail" key={cur.id}>
        <header className="agent-detail-head">
          <div><h2>{cur.name}</h2><p className="muted">{cur.goal}</p></div>
          {cur.status !== "running" && <span className="state"><span className="dot" data-tone={runTone(cur.status)} />{labels[cur.status] ?? cur.status}</span>}
          {cur.status === "running" && <button className="btn" disabled={stopping} onClick={() => void stop(cur)}><Square size={13} /> Stop</button>}
        </header>
        {cur.status === "running" && <div className="agent-now" role="status">
          <Orb state={tools.length ? "working" : "solving"} />
          <span>{tools.length ? "Last step" : "Getting started"}</span>
          {last && <code>{last}</code>}
          <time>{elapsed(cur.started)}</time>
        </div>}
        <section className="agent-output" aria-label="Agent output">
          <div className="row-gap">
            <h3 className="card-title">{cur.status === "done" ? "Report" : "Output"}</h3>
            {output && <button className="btn ghost agent-copy" onClick={async () => {
              if (await copyText(output)) toast.success("Output copied");
              else toast.error("Couldn’t copy output");
            }}><Copy size={14} /> Copy</button>}
          </div>
          {output && <div className="md"><Markdown text={output} /></div>}
          {!output && !cur.result && <p className="muted" role="status">{cur.status === "running" ? "Waiting for the first response…" : "No report was produced."}</p>}
          {cur.status === "failed" && cur.result && <p className="err" role="status">{cur.result}</p>}
        </section>
        <details className="agent-activity">
          <summary><Activity size={15} /> Activity <span className="badge">{tools.length}</span><ChevronRight className="agent-activity-chevron" size={14} /></summary>
          {tools.length ? tools.map((step, index) => <ToolStep key={index} s={step} />) : <p className="muted">No tool activity yet.</p>}
        </details>
      </article> : <div className="agent-detail">
        {list ? <Empty illo={<AgentsIllo />} title="No agent runs yet">Describe a job to start an agent. Its report and activity will appear here.</Empty> : <Bone w="45%" />}
      </div>}
    </div>
  );
}
