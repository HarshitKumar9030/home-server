"use client";
import { useEffect, useState } from "react";
import { RotateCw, Play, Square } from "lucide-react";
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

  const shown = units.filter((u) => u.unit.includes(q) || u.description?.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="card card-flush">
      <div style={{ display: "flex", gap: 10, padding: 14, alignItems: "center" }}>
        <input className="input" placeholder="Filter services" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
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
