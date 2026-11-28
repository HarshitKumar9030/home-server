"use client";
import { useEffect, useState } from "react";
import { RotateCw, Play, Square, CircleCheck, CircleX, Layers, Search } from "lucide-react";
import { Tabs, RowsSkeleton, Tooltip, Chip } from "./ui/kit";
import { api } from "./api";
import { toast } from "./ui/toast";

type Unit = { unit: string; active: string; sub: string; description: string };

export default function Services() {
  const [units, setUnits] = useState<Unit[]>([]);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");

  const load = () => api<Unit[]>("/api/services").then(setUnits).catch((e) => setMsg(String(e.message)));
  useEffect(() => { load(); }, []);

  const act = async (u: string, a: string) => {
    const verb = { start: "Starting", stop: "Stopping", restart: "Restarting" }[a] ?? a;
    await toast.promise(api(`/api/services/${encodeURIComponent(u)}/${a}`, { method: "POST" }), {
      loading: `${verb} ${u.replace(/\.service$/, "")}…`,
      success: `${u.replace(/\.service$/, "")}: ${a} done`,
      error: (e) => `${u.replace(/\.service$/, "")}: ${(e as Error).message}`,
    }).catch(() => {});
    load();
  };

  const [tab, setTab] = useState<"all" | "active" | "failed">("all");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { if (units.length) setLoaded(true); }, [units]);
  const shown = units.filter((u) => (tab === "all" || (tab === "active" ? u.active === "active" : u.active === "failed")) && (u.unit.includes(q) || u.description?.toLowerCase().includes(q.toLowerCase())));
  if (!loaded && !msg) return <RowsSkeleton rows={8} cols={3} />;

  return (
    <div className="card card-flush">
      <div style={{ display: "flex", gap: 10, padding: 14, alignItems: "center" }}>
        <Tabs size="sm" value={tab} onChange={setTab} items={[
          { id: "all", label: "All", icon: <Layers size={12} />, count: units.length },
          { id: "active", label: "Running", icon: <CircleCheck size={12} />, count: units.filter((u) => u.active === "active").length },
          { id: "failed", label: "Failed", icon: <CircleX size={12} />, count: units.filter((u) => u.active === "failed").length },
        ]} />
        <div className="row-gap" style={{ position: "relative", flex: 1, maxWidth: 320 }}><Search size={14} style={{ position: "absolute", left: 11, color: "var(--ss-icon)" }} /><input className="input" placeholder="Filter services" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 32 }} /></div>
        <span className="faint" style={{ fontSize: 13 }}>{msg}</span>
      </div>
      <table>
        <thead><tr><th>Unit</th><th>State</th><th>Description</th><th /></tr></thead>
        <tbody>
          {shown.map((u) => (
            <tr key={u.unit}>
              <td className="strong">{u.unit.replace(/\.service$/, "")}</td>
              <td><span className="badge" data-tone={u.active === "active" ? "ok" : u.active === "failed" ? "bad" : undefined}>{u.sub}</span></td>
              <td className="muted">{u.description}</td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                {u.active === "active"
                  ? <><button className="btn ghost icon" onClick={() => act(u.unit, "restart")} title="Restart"><RotateCw size={13} /></button>
                     <button className="btn ghost icon" onClick={() => act(u.unit, "stop")} title="Stop"><Square size={13} /></button></>
                  : <button className="btn ghost icon" onClick={() => act(u.unit, "start")} title="Start"><Play size={13} /></button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
