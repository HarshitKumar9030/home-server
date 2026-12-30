"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { fmtBytes } from "./api";
import { RowsSkeleton } from "./ui/kit";
import { LoadFailed, useLoad } from "./server";

type P = { pid: number; name: string; cpu: number; mem: number };

export default function Processes() {
  const { data, error, reload } = useLoad<P[]>("/api/processes", 3000);
  const [q, setQ] = useState("");
  const [by, setBy] = useState<"cpu" | "mem">("cpu");
  const shown = useMemo(() => (data ?? []).filter((p) => `${p.name} ${p.pid}`.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => b[by] - a[by]), [data, q, by]);
  if (!data) return error ? <LoadFailed what="processes" error={error} retry={reload} /> : <RowsSkeleton rows={10} cols={4} />;

  const peak = { cpu: Math.max(1, ...data.map((p) => p.cpu)), mem: Math.max(1, ...data.map((p) => p.mem)) };
  const head = (key: "cpu" | "mem", label: string) => (
    <th className="num" aria-sort={by === key ? "descending" : undefined}><button className="th-sort" data-on={by === key || undefined} onClick={() => setBy(key)}>{label}{by === key ? " ↓" : ""}</button></th>
  );
  const bar = (value: number, max: number, text: string) => <span className="cell-bar"><span className="bar-track"><i style={{ transform: `scaleX(${Math.max(0.01, value / max)})` }} /></span><span className="cell-num">{text}</span></span>;
  return (
    <>
      <div className="toolbar"><label className="filter"><Search size={15} /><input placeholder="Find a process" aria-label="Find a process" value={q} onChange={(e) => setQ(e.target.value)} /></label></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th className="hide-narrow">PID</th>{head("cpu", "CPU")}{head("mem", "Memory")}</tr></thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.pid}>
                <td className="strong">{p.name}</td>
                <td className="faint hide-narrow">{p.pid}</td>
                <td className="num">{bar(p.cpu, peak.cpu, `${p.cpu.toFixed(1)}%`)}</td>
                <td className="num">{bar(p.mem, peak.mem, fmtBytes(p.mem))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!shown.length && <p className="empty-note">{q ? `No process matches “${q}”.` : "No processes reported."}</p>}
    </>
  );
}
