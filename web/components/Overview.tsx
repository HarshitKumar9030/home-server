"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, BatteryHigh as BatteryMedium, Cpu, HardDrives as HardDrive, Memory as MemoryStick, Package, ArrowClockwise as RotateCcw, Thermometer, Timer, WifiHigh as Wifi, IconContext, Lightning } from "@phosphor-icons/react";
import { api, fmtBytes, fmtUptime } from "./api";
import { CardSkeleton, Bone, Chip, Tabs, BrandIcon, Tooltip } from "./ui/kit";
import Chart, { Ring } from "./Chart";
import { Item, item, Num, Stagger } from "./motion";
import Todos from "./Todos";

export type Stats = {
  hostname: string; os: string; kernel: string; uptime: number; load: number[];
  cpu_usage: number; cpu_cores: number[]; cpu_brand: string;
  mem_total: number; mem_used: number; swap_total: number; swap_used: number;
  disks: { mount: string; total: number; free: number; fs: string }[];
  net_rx: number; net_tx: number; temps: { label: string; temp: number }[];
  battery: { capacity: number; status: string } | null;
};
type Point = { t: number; cpu: number; mem: number; rx: number; tx: number; temp: number; disk_r: number; disk_w: number };

const level = (p: number) => (p > 90 ? "bad" : p > 75 ? "warn" : undefined);
const RANGES = ["15m", "1h", "6h", "24h"] as const;

export default function Overview({ onAsk, go }: { onAsk: () => void; go: (t: string) => void }) {
  const [s, setS] = useState<Stats | null>(null);
  const [hist, setHist] = useState<Point[]>([]);
  const [range, setRange] = useState<(typeof RANGES)[number]>("1h");
  const [metric, setMetric] = useState<"cpu" | "mem" | "net" | "disk" | "temp">("cpu");
  const [scrub, setScrub] = useState<number | null>(null);
  const [updates, setUpdates] = useState<{ count: number; reboot_required: boolean } | null>(null);

  useEffect(() => {
    const tick = () => api<Stats>("/api/stats").then(setS).catch(() => {});
    tick();
    const t = setInterval(tick, 2000);
    api<{ count: number; reboot_required: boolean }>("/api/updates").then(setUpdates).catch(() => {});
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const load = () => api<Point[]>(`/api/history?range=${range}`).then(setHist).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [range]);

  const times = hist.map((p) => p.t);
  const chart = useMemo(() => {
    const C = { a: "var(--ss-accent)", b: "#14b8a6" };
    switch (metric) {
      case "cpu": return { series: [{ key: "cpu", label: "CPU", color: C.a, values: hist.map((p) => p.cpu) }], max: 100, fmt: (v: number) => `${v.toFixed(0)}%` };
      case "mem": return { series: [{ key: "mem", label: "Memory", color: C.a, values: hist.map((p) => p.mem) }], max: 100, fmt: (v: number) => `${v.toFixed(0)}%` };
      case "temp": return { series: [{ key: "temp", label: "Temp", color: "var(--ss-warning)", values: hist.map((p) => p.temp) }], max: undefined, fmt: (v: number) => `${v.toFixed(0)}°C` };
      case "net": return { series: [
        { key: "rx", label: "Download", color: C.a, values: hist.map((p) => p.rx) },
        { key: "tx", label: "Upload", color: C.b, values: hist.map((p) => p.tx) }], max: undefined, fmt: (v: number) => `${fmtBytes(v)}/s` };
      case "disk": return { series: [
        { key: "r", label: "Read", color: C.a, values: hist.map((p) => p.disk_r) },
        { key: "w", label: "Write", color: C.b, values: hist.map((p) => p.disk_w) }], max: undefined, fmt: (v: number) => `${fmtBytes(v)}/s` };
    }
  }, [hist, metric]);

  if (!s) return (
    <div className="stack">
      <div className="hero"><Bone w={260} h={64} r={16} /><Bone w={320} h={26} r={13} /></div>
      <div className="grid g4"><CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton /></div>
      <div className="card"><Bone w={120} h={10} /><Bone w={90} h={30} r={8} style={{ margin: "10px 0 16px" }} /><Bone w="100%" h={190} r={10} /></div>
    </div>
  );

  const memP = (s.mem_used / s.mem_total) * 100;
  const root = s.disks.find((d) => d.mount === "/") ?? s.disks[0];
  const diskP = root ? ((root.total - root.free) / root.total) * 100 : 0;
  const hot = s.temps.reduce((m, t) => Math.max(m, t.temp || 0), 0);
  const last = hist[hist.length - 1];
  const i = scrub ?? hist.length - 1;
  const headline = chart.series.map((x) => chart.fmt(x.values[i] ?? 0)).join("  ·  ");

  return (
    <IconContext.Provider value={{ weight: "duotone" }}>
    <Stagger className="stack">
      <Item variants={item}>
      {/* Hero: a flat pink-tide shader stage, the host on a solid plate */}
      <div className="hero">
        <div className="hero-plate">
          <span className="os"><BrandIcon name="ubuntu" size={22} /></span>
          <div style={{ minWidth: 0 }}>
            <div className="hero-name">{s.hostname}</div>
            <div className="faint" style={{ fontSize: 12.5 }}>{s.os}</div>
          </div>
        </div>
        <div className="hero-foot">
          <Chip tone="ok" icon={<span className="dot" data-tone="ok" />}>Online</Chip>
          <Tooltip label="Time since the last boot"><Chip icon={<Timer size={12} weight="bold" />}>Up {fmtUptime(s.uptime)}</Chip></Tooltip>
          <Tooltip label={`Kernel ${s.kernel}`}><Chip icon={<Cpu size={12} weight="bold" />}>{s.cpu_cores.length} threads</Chip></Tooltip>
          {s.battery && <Tooltip label={s.battery.status === "Discharging" ? "On battery: plug the charger in" : "Charger connected"}><Chip tone={s.battery.status === "Discharging" ? "warn" : undefined} icon={<BatteryMedium size={12} weight="bold" />}>{s.battery.capacity}% {s.battery.status.toLowerCase()}</Chip></Tooltip>}
          {updates && updates.count > 0 && <button className="chip chip-button" data-tone="accent" onClick={() => go("system")}><span className="chip-icon"><Package size={12} weight="bold" /></span>{updates.count} updates</button>}
          {updates?.reboot_required && <Chip tone="warn" icon={<RotateCcw size={12} weight="bold" />}>Reboot required</Chip>}
          <button className="btn primary end" onClick={onAsk}><BrandIcon name="gemini" size={14} mono /> Ask AI</button>
        </div>
      </div>
      </Item>

      <Item variants={item} className="grid g4">
        <Tile tone="#3b82f6" icon={<Cpu size={18} />} title="CPU" value={s.cpu_usage.toFixed(0)} unit="%" ring={s.cpu_usage}
          sub={`Load ${s.load[0].toFixed(2)} · ${s.cpu_cores.length} threads`} onClick={() => setMetric("cpu")} on={metric === "cpu"} />
        <Tile tone="#8b5cf6" icon={<MemoryStick size={18} />} title="Memory" value={fmtBytes(s.mem_used).split(" ")[0]} unit={`${fmtBytes(s.mem_used).split(" ")[1]} of ${fmtBytes(s.mem_total)}`} ring={memP}
          sub={`Swap ${fmtBytes(s.swap_used)}`} onClick={() => setMetric("mem")} on={metric === "mem"} />
        <Tile tone="#f59e0b" icon={<HardDrive size={18} />} title="System disk" value={diskP.toFixed(0)} unit="% used" ring={diskP}
          sub={root ? `${fmtBytes(root.free)} free` : ""} onClick={() => setMetric("disk")} on={metric === "disk"} />
        <Tile tone="#14b8a6" icon={<Wifi size={18} />} title="Network" value={last ? fmtBytes(last.rx + last.tx).split(" ")[0] : "0"} unit={`${last ? fmtBytes(last.rx + last.tx).split(" ")[1] : "B"}/s`}
          ring={last ? (Math.max(last.rx, last.tx) / 12_500_000) * 100 : 0}
          sub={last ? `↓ ${fmtBytes(last.rx)}/s  ↑ ${fmtBytes(last.tx)}/s` : "Measuring…"} onClick={() => setMetric("net")} on={metric === "net"} />
      </Item>

      <Item variants={item} className="card">
        <div className="card-head">
          <div>
            <div className="card-title">{chart.series.map((x) => x.label).join(" and ")}</div>
            <div className="big hero-num" style={{ marginTop: 4 }}>{headline}</div>
          </div>
          <div className="end" style={{ alignSelf: "flex-start", flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Tabs size="sm" value={metric} onChange={setMetric} items={[
              { id: "cpu", label: "CPU", icon: <Cpu size={12} weight="bold" /> }, { id: "mem", label: "Memory", icon: <MemoryStick size={12} weight="bold" /> },
              { id: "net", label: "Network", icon: <Wifi size={12} weight="bold" /> }, { id: "disk", label: "Disk I/O", icon: <HardDrive size={12} weight="bold" /> },
              { id: "temp", label: "Temp", icon: <Thermometer size={12} weight="bold" /> },
            ]} />
            <Tabs size="sm" value={range} onChange={setRange} items={RANGES.map((r) => ({ id: r, label: r }))} />
          </div>
        </div>
        {chart.series.length > 1 && (
          <div className="legend" style={{ marginBottom: 8 }}>
            {chart.series.map((x) => <span key={x.key}><i style={{ background: x.color }} />{x.label}</span>)}
          </div>
        )}
        <Chart series={chart.series} times={times} max={chart.max} format={chart.fmt} height={190} onScrub={setScrub} />
      </Item>

      <Item variants={item} className="grid g-main">
        <div className="card">
          <div className="card-head"><div className="card-title"><span className="ico-tile sm" style={{ ["--t" as string]: "#3b82f6" }}><Cpu size={14} /></span> Per-thread load</div><div className="end faint" style={{ fontSize: 12 }}>{s.cpu_brand.replace(/\(R\)|\(TM\)|CPU|@.*$/g, "").trim()}</div></div>
          <div className="cores" style={{ gridTemplateColumns: `repeat(${s.cpu_cores.length}, minmax(0, 1fr))` }}>
            {s.cpu_cores.map((c, k) => <div key={k} title={`Thread ${k}: ${c.toFixed(0)}%`}><i style={{ height: `${c}%` }} /></div>)}
          </div>
          <div className="row-gap" style={{ marginTop: 14, gap: 18 }}>
            <span className="faint">Load average</span>
            {["1m", "5m", "15m"].map((l, k) => <span key={l}><span className="strong">{s.load[k].toFixed(2)}</span> <span className="faint">{l}</span></span>)}
            {hot > 0 && <span style={{ marginLeft: "auto" }} className="row-gap"><Thermometer size={15} color="var(--ss-warning)" /><span className="strong" style={{ color: hot > 85 ? "var(--ss-danger-text)" : undefined }}>{hot.toFixed(0)}°C</span></span>}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title"><span className="ico-tile sm" style={{ ["--t" as string]: "#f59e0b" }}><HardDrive size={14} /></span> Volumes</div><button className="btn ghost end" style={{ height: 26 }} onClick={() => go("storage")}>Open storage</button></div>
          {s.disks.slice(0, 5).map((d) => {
            const p = ((d.total - d.free) / d.total) * 100;
            return (
              <div key={d.mount} style={{ marginBottom: 12 }}>
                <div className="row-gap" style={{ fontSize: 13 }}>
                  <span className="strong">{d.mount === "/" ? "System" : d.mount}</span>
                  <span className="faint" style={{ marginLeft: "auto" }}>{fmtBytes(d.total - d.free)} of {fmtBytes(d.total)}</span>
                </div>
                <div className="meter" style={{ marginTop: 6 }}><i data-level={level(p)} style={{ width: `${p}%` }} /></div>
              </div>
            );
          })}
          <div className="row-gap faint" style={{ fontSize: 12 }}><ArrowDown size={12} weight="bold" /> {fmtBytes(s.net_rx)} received <ArrowUp size={12} style={{ marginLeft: 8 }} /> {fmtBytes(s.net_tx)} sent since boot</div>
        </div>
      </Item>
      <Item variants={item}><Todos /></Item>
    </Stagger>
    </IconContext.Provider>
  );
}

function Tile({ icon, tone, title, value, unit, sub, ring, onClick, on }: {
  tone: string;
  icon: React.ReactNode; title: string; value: string; unit: string; sub: string; ring: number; onClick: () => void; on: boolean;
}) {
  return (
    <button className="card tile-card" onClick={onClick} style={{ textAlign: "left", border: 0, cursor: "pointer", display: "flex", gap: 12, alignItems: "center", color: "inherit",
      boxShadow: on ? "0 0 0 1px var(--ss-ink-5), var(--ss-shadow-card)" : undefined }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="card-title"><span className="ico-tile" style={{ ["--t" as string]: tone }}>{icon}</span>{title}</div>
        <div className="big" style={{ marginTop: 8 }}>{isNaN(Number(value)) ? value : <Num value={Number(value)} decimals={value.includes(".") ? 1 : 0} />}<small>{unit}</small></div>
        <div className="sub" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sub}</div>
      </div>
      <Ring value={ring} size={48} tone={ring > 90 ? "var(--ss-danger)" : ring > 75 ? "var(--ss-warning)" : `var(--ring-tone, ${tone})`} />
    </button>
  );
}
