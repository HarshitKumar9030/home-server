"use client";
import { useMemo, useState } from "react";
import { Play, RotateCw, Search, Square } from "lucide-react";
import { RowsSkeleton, Tabs, Tooltip } from "./ui/kit";
import { api } from "./api";
import { toast } from "./ui/toast";
import { LoadFailed, unitName, useLoad, useServer, type Unit } from "./server";

const WORDS: Record<string, [string, string]> = { start: ["Starting", "started"], stop: ["Stopping", "stopped"], restart: ["Restarting", "restarted"] };
const rank = (u: Unit) => (u.active === "failed" ? 0 : u.active === "active" ? 1 : 2);

export default function Services({ ask }: { ask: (text: string) => void }) {
  const { data: units, error, reload } = useLoad<Unit[]>("/api/services", 10_000);
  const { refresh } = useServer();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | "active" | "failed">("all");
  const [busy, setBusy] = useState("");

  const act = async (u: string, a: "start" | "stop" | "restart") => {
    const name = unitName(u);
    setBusy(u);
    await toast.promise(api(`/api/services/${encodeURIComponent(u)}/${a}`, { method: "POST" }), {
      loading: `${WORDS[a][0]} ${name}…`, success: `${name} ${WORDS[a][1]}`, error: (e) => `${name}: ${(e as Error).message}`,
    }).catch(() => {});
    setBusy(""); reload(); refresh();
  };

  const shown = useMemo(() => {
    const text = q.trim().toLowerCase();
    return (units ?? []).filter((u) => (tab === "all" || u.active === tab) && `${u.unit} ${u.description}`.toLowerCase().includes(text)).sort((a, b) => rank(a) - rank(b));
  }, [units, tab, q]);

  if (!units) return error ? <LoadFailed what="services" error={error} retry={reload} /> : <RowsSkeleton rows={8} cols={3} />;
  const count = (state: string) => units.filter((u) => u.active === state).length;

  return (
    <>
      <div className="toolbar">
        <Tabs size="sm" value={tab} onChange={setTab} items={[
          { id: "all", label: "All", count: units.length }, { id: "active", label: "Running", count: count("active") }, { id: "failed", label: "Failed", count: count("failed") },
        ]} />
        <label className="filter end"><Search size={15} /><input placeholder="Find a service" aria-label="Find a service" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      <ul className="rows">
        {shown.map((u) => {
          const name = unitName(u.unit), on = u.active === "active", failed = u.active === "failed", working = busy === u.unit;
          return (
            <li key={u.unit} className="row">
              <span className="dot" data-tone={failed ? "bad" : on ? "ok" : undefined} />
              <div className="row-text"><b>{name}</b><span>{u.description}</span></div>
              <span className="row-state">{failed ? "Failed" : on ? u.sub[0]?.toUpperCase() + u.sub.slice(1) : "Off"}</span>
              <div className="row-end">
                {failed && <button className="btn ghost hide-narrow" onClick={() => ask(`The ${name} service has failed. Find out why and suggest a fix.`)}>Ask why</button>}
                {on || failed
                  ? <Tooltip label="Restart"><button className="btn ghost icon" aria-label={`Restart ${name}`} disabled={working} onClick={() => act(u.unit, "restart")}><RotateCw size={14} className={working ? "spin" : undefined} /></button></Tooltip>
                  : <Tooltip label="Start"><button className="btn ghost icon" aria-label={`Start ${name}`} disabled={working} onClick={() => act(u.unit, "start")}><Play size={14} /></button></Tooltip>}
                {on && <Tooltip label="Stop"><button className="btn ghost icon" aria-label={`Stop ${name}`} disabled={working} onClick={() => act(u.unit, "stop")}><Square size={13} /></button></Tooltip>}
              </div>
            </li>
          );
        })}
      </ul>
      {!shown.length && <p className="empty-note">{q ? `No service matches “${q}”.` : tab === "failed" ? "Nothing has failed." : units.length ? "Nothing is running." : "systemd reported no services on this machine."}</p>}
    </>
  );
}
