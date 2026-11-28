"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, BatteryMedium, Bot, Cpu, HardDrive, MemoryStick, Thermometer } from "lucide-react";
import { api, fmtBytes, fmtUptime } from "./api";

type Stats = {
  hostname: string; os: string; kernel: string; uptime: number; load: number[];
  cpu_usage: number; cpu_cores: number[]; cpu_brand: string;
  mem_total: number; mem_used: number; swap_total: number; swap_used: number;
  disks: { mount: string; total: number; free: number; fs: string }[];
  net_rx: number; net_tx: number; temps: { label: string; temp: number }[];
  battery: { capacity: number; status: string } | null;
};

const level = (p: number) => (p > 90 ? "bad" : p > 75 ? "warn" : "");

function Spark({ data, max = 100 }: { data: number[]; max?: number }) {
  const w = 300, h = 56;
  const m = Math.max(max, ...data, 1);
  const pts = data.map((v, i) => `${(i / Math.max(data.length - 1, 1)) * w},${h - (v / m) * (h - 4) - 2}`).join(" ");
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <defs><linearGradient id="sg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#4f8cff" stopOpacity=".28" /><stop offset="1" stopColor="#4f8cff" stopOpacity="0" /></linearGradient></defs>
      {data.length > 1 && <polygon points={`0,${h} ${pts} ${w},${h}`} fill="url(#sg)" />}
      <polyline points={pts} fill="none" stroke="#4f8cff" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function Overview({ onAsk }: { onAsk: () => void }) {
  const [s, setS] = useState<Stats | null>(null);
  const [cpuHist, setCpuHist] = useState<number[]>([]);
  const [net, setNet] = useState({ rx: 0, tx: 0, hist: [] as number[] });
  const prev = useRef<{ rx: number; tx: number; t: number } | null>(null);

  useEffect(() => {
    const tick = async () => {
      try {
        const d = await api<Stats>("/api/stats");
        setS(d);
        setCpuHist((h) => [...h.slice(-59), d.cpu_usage]);
        const now = Date.now();
        if (prev.current) {
          const dt = (now - prev.current.t) / 1000;
          const rx = Math.max(0, (d.net_rx - prev.current.rx) / dt), tx = Math.max(0, (d.net_tx - prev.current.tx) / dt);
          setNet((n) => ({ rx, tx, hist: [...n.hist.slice(-59), (rx + tx) / 1024] }));
        }
        prev.current = { rx: d.net_rx, tx: d.net_tx, t: now };
      } catch {}
    };
    tick();
    const t = setInterval(tick, 2000);
    return () => clearInterval(t);
  }, []);

  if (!s) return <div className="faint">Connecting to server…</div>;
  const memP = (s.mem_used / s.mem_total) * 100;
  const root = s.disks.find((d) => d.mount === "/") ?? s.disks[0];
  const diskP = root ? ((root.total - root.free) / root.total) * 100 : 0;
  const hot = s.temps.reduce((m, t) => Math.max(m, t.temp || 0), 0);

  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="card" style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <span className="dot ok" />
        <div>
          <div style={{ fontWeight: 600 }}>{s.hostname}</div>
          <div className="faint" style={{ fontSize: 13 }}>{s.os} · kernel {s.kernel} · up {fmtUptime(s.uptime)}</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
          <span className="pill mono">load {s.load.map((l) => l.toFixed(2)).join(" ")}</span>
          {s.battery && <span className="pill"><BatteryMedium size={13} /> {s.battery.capacity}% · {s.battery.status}</span>}
          <button className="btn" onClick={onAsk}><Bot size={14} /> Ask Folioo</button>
        </div>
      </div>

      <div className="grid g4">
        <div className="card">
          <h3><Cpu size={13} /> CPU</h3>
          <div className="big">{s.cpu_usage.toFixed(0)}<small>%</small></div>
          <div className="faint" style={{ fontSize: 12 }}>{s.cpu_brand.replace(/\(R\)|\(TM\)|CPU/g, "").trim()}</div>
          <Spark data={cpuHist} />
        </div>
        <div className="card">
          <h3><MemoryStick size={13} /> Memory</h3>
          <div className="big">{fmtBytes(s.mem_used).split(" ")[0]}<small>{fmtBytes(s.mem_used).split(" ")[1]} / {fmtBytes(s.mem_total)}</small></div>
          <div className="meter"><i className={level(memP)} style={{ width: `${memP}%` }} /></div>
          <div className="faint" style={{ fontSize: 12, marginTop: 10 }}>Swap {fmtBytes(s.swap_used)} / {fmtBytes(s.swap_total)}</div>
        </div>
        <div className="card">
          <h3><HardDrive size={13} /> Disk {root?.mount}</h3>
          <div className="big">{diskP.toFixed(0)}<small>% used</small></div>
          <div className="meter"><i className={level(diskP)} style={{ width: `${diskP}%` }} /></div>
          <div className="faint" style={{ fontSize: 12, marginTop: 10 }}>{root && `${fmtBytes(root.free)} free of ${fmtBytes(root.total)}`}</div>
        </div>
        <div className="card">
          <h3><Thermometer size={13} /> Network</h3>
          <div style={{ display: "flex", gap: 16 }}>
            <div><div className="faint" style={{ fontSize: 12 }}><ArrowDown size={11} /> in</div><div style={{ fontWeight: 600 }}>{fmtBytes(net.rx)}/s</div></div>
            <div><div className="faint" style={{ fontSize: 12 }}><ArrowUp size={11} /> out</div><div style={{ fontWeight: 600 }}>{fmtBytes(net.tx)}/s</div></div>
            {hot > 0 && <div style={{ marginLeft: "auto" }}><div className="faint" style={{ fontSize: 12 }}>temp</div><div style={{ fontWeight: 600, color: hot > 85 ? "var(--bad)" : undefined }}>{hot.toFixed(0)}°</div></div>}
          </div>
          <Spark data={net.hist} max={1} />
        </div>
      </div>

      <div className="grid g2">
        <div className="card">
          <h3>Cores</h3>
          <div className="cores" style={{ gridTemplateColumns: `repeat(${s.cpu_cores.length}, 1fr)` }}>
            {s.cpu_cores.map((c, i) => <i key={i} title={`core ${i}: ${c.toFixed(0)}%`}><b style={{ height: `${c}%` }} /></i>)}
          </div>
        </div>
        <div className="card">
          <h3>Volumes</h3>
          {s.disks.map((d) => {
            const p = ((d.total - d.free) / d.total) * 100;
            return (
              <div key={d.mount} style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", fontSize: 13 }}><span className="mono">{d.mount}</span><span className="faint" style={{ marginLeft: "auto" }}>{fmtBytes(d.total - d.free)} / {fmtBytes(d.total)}</span></div>
                <div className="meter" style={{ marginTop: 6 }}><i className={level(p)} style={{ width: `${p}%` }} /></div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
