"use client";
import { useEffect, useState } from "react";
import { api, fmtBytes } from "./api";
import { RowsSkeleton } from "./ui/kit";

type P = { pid: number; name: string; cpu: number; mem: number };

export default function Processes() {
  const [ps, setPs] = useState<P[]>([]);
  useEffect(() => {
    const load = () => api<P[]>("/api/processes").then(setPs).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);
  if (!ps.length) return <RowsSkeleton rows={10} cols={4} />;
  return (
    <div className="card card-flush">
      <table>
        <thead><tr><th>PID</th><th>Name</th><th style={{ textAlign: "right" }}>CPU</th><th style={{ textAlign: "right" }}>Memory</th></tr></thead>
        <tbody>
          {ps.map((p) => (
            <tr key={p.pid}>
              <td className="mono faint">{p.pid}</td>
              <td className="strong">{p.name}</td>
              <td style={{ textAlign: "right" }}>{p.cpu.toFixed(1)}%</td>
              <td style={{ textAlign: "right" }} className="muted">{fmtBytes(p.mem)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
