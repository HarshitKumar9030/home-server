"use client";
import { useState } from "react";
import { Play, RotateCw, ScrollText, Square, X } from "lucide-react";
import { api } from "./api";
import { RowsSkeleton, Tooltip } from "./ui/kit";
import { LoadFailed, useLoad } from "./server";
import { toast } from "./ui/toast";
import { Modal } from "./motion";
import { ContainersIllo, Empty } from "./Illustrations";

type C = { id: string; name: string; image: string; state: string; status: string; ports: string; cpu: string | null; mem: string | null };

export default function Docker() {
  const { data, error, reload: load } = useLoad<{ installed: boolean; containers: C[] }>("/api/docker", 5000);
  const [logs, setLogs] = useState<{ name: string; text: string } | null>(null);
  const [busy, setBusy] = useState("");

  const act = async (c: C, a: "start" | "stop" | "restart") => {
    setBusy(c.id);
    await toast.promise(api(`/api/docker/${c.id}/${a}`, { method: "POST" }), { loading: `${{ start: "Starting", stop: "Stopping", restart: "Restarting" }[a]} ${c.name}…`, success: `${c.name} ${{ start: "started", stop: "stopped", restart: "restarted" }[a]}`, error: (e) => (e as Error).message }).catch(() => {});
    setBusy(""); load();
  };

  const showLogs = (c: C) => api<string>(`/api/docker/${c.id}/logs`).then((text) => setLogs({ name: c.name, text })).catch((e) => toast.error(`Couldn’t read the logs of ${c.name}`, { description: (e as Error).message }));

  if (!data) return error ? <LoadFailed what="containers" error={error} retry={load} /> : <RowsSkeleton rows={5} cols={5} />;
  if (!data.installed) return (
    <Empty illo={<ContainersIllo />} title="Docker isn&apos;t installed">
      Ask the assistant: &ldquo;Install Docker and add me to the docker group&rdquo;.
    </Empty>
  );

  const icon = (c: C, label: string, glyph: React.ReactNode, run: () => void) => (
    <Tooltip label={label}><button className="btn ghost icon" aria-label={`${label} ${c.name}`} disabled={busy === c.id} onClick={run}>{glyph}</button></Tooltip>
  );
  const containers = [...data.containers].sort((a, b) => Number(b.state === "running") - Number(a.state === "running"));

  return (
    <>
      <ul className="rows">
        {containers.map((c) => {
          const on = c.state === "running";
          return (
            <li key={c.id} className="row">
              <span className="dot" data-tone={on ? (/unhealthy/.test(c.status) ? "warn" : "ok") : c.state === "exited" ? undefined : "warn"} />
              <div className="row-text"><b>{c.name}</b><span>{c.status}{c.ports ? ` · ${[...new Set([...c.ports.matchAll(/:(\d+)->/g)].map((m) => m[1]))].map((p) => `port ${p}`).join(", ")}` : ""}</span></div>
              {on && <span className="row-state hide-narrow">{c.cpu ?? "0%"} CPU</span>}
              {on && <span className="row-state hide-narrow">{c.mem?.split(" / ")[0] ?? ""}</span>}
              <div className="row-end">
                {icon(c, "Logs", <ScrollText size={14} />, () => showLogs(c))}
                {on ? <>{icon(c, "Restart", <RotateCw size={14} className={busy === c.id ? "spin" : undefined} />, () => act(c, "restart"))}{icon(c, "Stop", <Square size={13} />, () => act(c, "stop"))}</>
                  : icon(c, "Start", <Play size={14} />, () => act(c, "start"))}
              </div>
            </li>
          );
        })}
      </ul>
      {!containers.length && <Empty illo={<ContainersIllo />} title="No containers yet">Install an app, or ask the assistant to set one up.</Empty>}
      <Modal open={!!logs} onClose={() => setLogs(null)}>
        {logs && (<>
            <div className="card-head" style={{ padding: "12px 16px", margin: 0 }}>
              <div className="card-title"><ScrollText size={14} /> {logs.name}</div>
              <button className="btn ghost icon end" onClick={() => setLogs(null)}><X size={14} /></button>
            </div>
            <pre>{logs.text || "No output."}</pre>
        </>)}
      </Modal>
    </>
  );
}
