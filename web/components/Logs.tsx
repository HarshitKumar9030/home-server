"use client";
import { useEffect, useRef, useState } from "react";
import { Search, Layers, CircleX, TriangleAlert, Info, Pause } from "lucide-react";
import { RowsSkeleton, Select, Tabs } from "./ui/kit";
import { LoadFailed } from "./server";
import { api } from "./api";

type L = { t: number | null; unit: string | null; prio: number | null; msg: string };

export default function Logs() {
  const [lines, setLines] = useState<L[] | null>(null);
  const [error, setError] = useState("");
  const [unit, setUnit] = useState("");
  const [prio, setPrio] = useState("");
  const [q, setQ] = useState("");
  const [live, setLive] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  const load = () => api<L[]>(`/api/logs?lines=400&unit=${encodeURIComponent(unit)}&priority=${prio}`).then((v) => { setLines(v); setError(""); }).catch((e) => setError((e as Error).message));
  useEffect(() => { load(); }, [unit, prio]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!live) return; const t = setInterval(load, 4000); return () => clearInterval(t); }, [live, unit, prio]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (live && box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines, live]);

  if (!lines) return error ? <LoadFailed what="logs" error={error} retry={load} /> : <RowsSkeleton rows={12} cols={3} />;
  const shown = q ? lines.filter((l) => l.msg.toLowerCase().includes(q.toLowerCase())) : lines;

  return (
    <>
      <div className="toolbar">
        <label className="filter"><Search size={15} /><input placeholder="Search messages" aria-label="Search messages" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <input className="input logs-unit" placeholder="Service, e.g. ssh.service" aria-label="Service" value={unit} onChange={(e) => setUnit(e.target.value)} />
        <Select width={160} className="logs-level" value={prio} onChange={setPrio} options={[
          { value: "", label: "All levels", icon: <Layers size={14} /> },
          { value: "3", label: "Errors", hint: "and worse", icon: <CircleX size={14} color="var(--ss-danger)" /> },
          { value: "4", label: "Warnings", hint: "and worse", icon: <TriangleAlert size={14} color="var(--ss-warning)" /> },
          { value: "6", label: "Info", hint: "and worse", icon: <Info size={14} color="var(--ss-accent)" /> },
        ]} />
        <div className="end">
          <Tabs size="sm" value={live ? "live" : "paused"} onChange={(v) => setLive(v === "live")} items={[{ id: "live", label: "Live", icon: <span className="dot" data-tone={live ? "run" : undefined} /> }, { id: "paused", label: "Paused", icon: <Pause size={12} /> }]} />
        </div>
      </div>
      <div className="logs-box log" ref={box}>
        {shown.map((l, i) => (
          <div key={i} className="log-line" data-p={l.prio !== null && l.prio <= 3 ? "err" : l.prio === 4 ? "warn" : undefined}>
            <span className="faint">{l.t ? new Date(l.t).toLocaleTimeString([], { hour12: false }) : ""}</span>
            <span className="u">{l.unit ?? ""}</span>
            <span className="m">{l.msg}</span>
          </div>
        ))}
        {!shown.length && <div className="empty-note">No log lines match.</div>}
      </div>
    </>
  );
}
