"use client";
// The overview answers three questions in order: is it well, what needs me, what is it doing.
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowUp, ArrowUpRight, Check, RotateCw } from "lucide-react";
import { api, fmtBytes, fmtUptime } from "./api";
import { Bone, BrandIcon, Orb, Tabs } from "./ui/kit";
import Chart from "./Chart";
import { AnimatePresence, ARRIVE, FAST, item, Item, motion, Num, QUICK, Stagger, SwapText } from "./motion";
import { diskName, realDisks, unitName, usedPercent, useServer, type Issue, type Stats } from "./server";
import { toast } from "./ui/toast";
import Todos from "./Todos";

type Point = { t: number; cpu: number; mem: number; rx: number; tx: number; temp: number; disk_r: number; disk_w: number };
type Proc = { pid: number; name: string; cpu: number; mem: number };
type Metric = "cpu" | "mem" | "disk" | "net" | "temp";
const RANGES = ["15m", "1h", "6h", "24h"] as const;
type Range = (typeof RANGES)[number];
const level = (p: number, warn = 80, bad = 92) => (p >= bad ? "bad" : p >= warn ? "warn" : undefined);
const split = (bytes: number) => fmtBytes(bytes).split(" ") as [string, string];

export default function Overview({ ask, go }: { ask: (text: string) => void; go: (tab: string) => void }) {
  const { stats, headline, health } = useServer();
  if (!stats) return <Skeleton offline={health === "offline"} />;
  const about = [stats.os, `up ${fmtUptime(stats.uptime)}`, stats.battery && `battery ${stats.battery.capacity}%`].filter(Boolean).join(" · ");
  return (
    <Stagger className="overview">
      <Item variants={item} className="pulse">
        <h1 aria-live="polite"><SwapText>{headline}</SwapText></h1>
        <p>{about}</p>
        <AskBar ask={ask} />
      </Item>
      <Item variants={item}><Vitals stats={stats} /></Item>
      <Item variants={item} className="halves">
        <div className="stack-lg"><NeedsYou ask={ask} go={go} /><Todos /></div>
        <RunningNow go={go} />
      </Item>
    </Stagger>
  );
}

/* ------------------------------------------------------------------ Ask */

function AskBar({ ask }: { ask: (text: string) => void }) {
  const { suggestions } = useServer();
  const [text, setText] = useState("");
  return (
    <div className="ask">
      <form className="ask-bar" onSubmit={(e) => { e.preventDefault(); if (text.trim()) ask(text.trim()); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask your server anything" aria-label="Ask your server anything" />
        <button className="btn primary icon" aria-label="Ask" disabled={!text.trim()}><ArrowUp size={16} /></button>
      </form>
      <div className="ask-ideas">{suggestions.slice(0, 3).map((s) => <button key={s} className="chip chip-button" onClick={() => ask(s)}>{s}</button>)}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ Vitals */

function Vitals({ stats: s }: { stats: Stats }) {
  const { hot } = useServer();
  const [metric, setMetric] = useState<Metric>("cpu");
  const [range, setRange] = useState<Range>("1h");
  const [hist, setHist] = useState<Point[]>([]);
  const [scrub, setScrub] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => { if (!document.hidden) api<Point[]>(`/api/history?range=${range}`).then((h) => live && setHist(h)).catch(() => {}); };
    load();
    const t = setInterval(load, 5000);
    return () => { live = false; clearInterval(t); };
  }, [range]);

  const last = hist[hist.length - 1];
  const root = s.disks.find((d) => d.mount === "/") ?? s.disks[0];
  const memP = s.mem_total ? (s.mem_used / s.mem_total) * 100 : 0, diskP = root ? usedPercent(root) : 0;
  const [mem, memU] = split(s.mem_used), [net, netU] = split(last ? last.rx + last.tx : 0);
  const tiles: { id: Metric; label: string; value: string; unit: string; tone?: string }[] = [
    { id: "cpu", label: "CPU", value: s.cpu_usage.toFixed(0), unit: "%", tone: level(s.cpu_usage, 85, 97) },
    { id: "mem", label: "Memory", value: mem, unit: `${memU} of ${fmtBytes(s.mem_total)}`, tone: level(memP) },
    { id: "disk", label: "System disk", value: diskP.toFixed(0), unit: "% full", tone: level(diskP, 85, 95) },
    { id: "net", label: "Network", value: net, unit: `${netU}/s` },
    ...(hot > 0 ? [{ id: "temp" as const, label: "Temperature", value: hot.toFixed(0), unit: "°C", tone: level(hot, 85, 95) }] : []),
  ];
  const tone = tiles.find((t) => t.id === metric)?.tone;

  const chart = useMemo(() => {
    const main = tone === "bad" ? "var(--ss-danger)" : tone === "warn" ? "var(--ss-warning)" : "var(--ss-chart)", second = "var(--ss-chart-2)";
    const pct = (v: number) => `${v.toFixed(0)}%`, rate = (v: number) => `${fmtBytes(v)}/s`;
    const line = (key: string, label: string, color: string, pick: (p: Point) => number) => ({ key, label, color, values: hist.map(pick) });
    return {
      cpu: { series: [line("cpu", "CPU", main, (p) => p.cpu)], max: 100, fmt: pct },
      mem: { series: [line("mem", "Memory", main, (p) => p.mem)], max: 100, fmt: pct },
      temp: { series: [line("temp", "Temperature", main, (p) => p.temp)], max: 100, fmt: (v: number) => `${v.toFixed(0)}°C` },
      net: { series: [line("rx", "Download", main, (p) => p.rx), line("tx", "Upload", second, (p) => p.tx)], max: undefined, fmt: rate },
      disk: { series: [line("r", "Read", main, (p) => p.disk_r), line("w", "Write", second, (p) => p.disk_w)], max: undefined, fmt: rate },
    }[metric];
  }, [hist, metric, tone]);
  const at = scrub ?? hist.length - 1;

  return (
    <section className="vitals" aria-label="Vitals">
      <div className="vitals-tabs" role="tablist" aria-label="Metric">
        {tiles.map((t) => (
          <button key={t.id} role="tab" aria-selected={metric === t.id} className="vital" data-tone={t.tone} onClick={() => setMetric(t.id)}>
            <span className="vital-label">{t.label}</span>
            <span className="vital-value"><Num value={Number(t.value)} decimals={t.value.includes(".") ? 1 : 0} /><small>{t.unit}</small></span>
            {metric === t.id && <motion.i layoutId="vital-line" className="vital-line" transition={{ duration: FAST, ease: ARRIVE }} />}
          </button>
        ))}
      </div>
      <div className="vitals-bar">
        <div className="legend">{chart.series.map((x) => <span key={x.key}><i style={{ background: x.color }} />{x.label} <b>{hist.length ? chart.fmt(x.values[Math.min(at, x.values.length - 1)] ?? 0) : ""}</b></span>)}</div>
        <Tabs size="sm" value={range} onChange={setRange} items={RANGES.map((r) => ({ id: r, label: r }))} />
      </div>
      <Chart series={chart.series} times={hist.map((p) => p.t)} max={chart.max} format={chart.fmt} height={200} onScrub={setScrub} />
      <motion.div key={metric} className="vitals-detail" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: QUICK }}>
        <Detail metric={metric} s={s} last={last} />
      </motion.div>
    </section>
  );
}

/** The line under the chart explains the metric you picked. */
function Detail({ metric, s, last }: { metric: Metric; s: Stats; last?: Point }) {
  const fact = (label: string, value: string) => <span key={label} className="fact"><span>{label}</span><b>{value}</b></span>;
  if (metric === "cpu") return <>
    <div className="cores" style={{ gridTemplateColumns: `repeat(${s.cpu_cores.length}, minmax(0, 1fr))` }} role="img" aria-label={`Load on each of ${s.cpu_cores.length} threads`}>
      {s.cpu_cores.map((c, k) => <div key={k} title={`Thread ${k + 1}: ${c.toFixed(0)}%`}><i data-level={level(c, 85, 97)} style={{ transform: `scaleY(${Math.max(0.03, c / 100)})` }} /></div>)}
    </div>
    <div className="facts">{fact("Load", s.load.map((l) => l.toFixed(2)).join("  "))}{fact("Processor", s.cpu_brand.replace(/\(R\)|\(TM\)|CPU|@.*$/g, "").replace(/\s+/g, " ").trim())}{fact("Threads", String(s.cpu_cores.length))}</div>
  </>;
  if (metric === "mem") return <div className="facts">{fact("In use", fmtBytes(s.mem_used))}{fact("Free", fmtBytes(s.mem_total - s.mem_used))}{fact("Swap", s.swap_total ? `${fmtBytes(s.swap_used)} of ${fmtBytes(s.swap_total)}` : "None")}</div>;
  if (metric === "net") return <div className="facts">{fact("Received since boot", fmtBytes(s.net_rx))}{fact("Sent since boot", fmtBytes(s.net_tx))}{fact("Right now", last ? `${fmtBytes(last.rx)}/s down, ${fmtBytes(last.tx)}/s up` : "Measuring")}</div>;
  if (metric === "temp") return <div className="facts">{s.temps.filter((t) => t.temp > 0).slice(0, 6).map((t) => fact(t.label, `${t.temp.toFixed(0)}°C`))}</div>;
  return <div className="volumes">{realDisks(s).map((d) => <Volume key={d.mount} d={d} />)}</div>;
}

export function Volume({ d }: { d: Stats["disks"][number] }) {
  const p = usedPercent(d);
  return (
    <div className="volume">
      <div><b>{diskName(d.mount)}</b><span>{fmtBytes(d.free)} free of {fmtBytes(d.total)}</span></div>
      <div className="meter" role="meter" aria-label={`${diskName(d.mount)} used`} aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}><i data-level={level(p, 85, 95)} style={{ width: `${p}%` }} /></div>
    </div>
  );
}

/* ------------------------------------------------------------------ Needs you */

function NeedsYou({ ask, go }: { ask: (text: string) => void; go: (tab: string) => void }) {
  const { issues, units, refresh } = useServer();
  const [busy, setBusy] = useState("");
  const restart = async (i: Issue) => {
    const name = unitName(i.restart!);
    setBusy(i.id);
    await toast.promise(api(`/api/services/${encodeURIComponent(i.restart!)}/restart`, { method: "POST" }), { loading: `Restarting ${name}…`, success: `${name} restarted`, error: (e) => (e as Error).message }).catch(() => {});
    setBusy(""); refresh();
  };
  return (
    <section className="block" aria-labelledby="needs-you">
      <h2 id="needs-you">Needs you</h2>
      <ul className="rows">
        <AnimatePresence initial={false}>
          {issues.map((i) => (
            <motion.li key={i.id} className="issue" data-tone={i.tone} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: FAST, ease: ARRIVE }}>
              <div className="issue-in">
                <span className="dot" data-tone={i.tone === "info" ? undefined : i.tone} />
                <div className="row-text"><b>{i.title}</b><span>{i.detail}</span></div>
                <div className="row-end">
                  {i.ask && <button className="btn ghost" onClick={() => ask(i.ask!)}>Ask why</button>}
                  {i.restart && <button className="btn" disabled={busy === i.id} onClick={() => restart(i)}><RotateCw size={14} className={busy === i.id ? "spin" : undefined} /> Restart</button>}
                  {i.open && <button className="btn" onClick={() => go(i.open!.tab)}>{i.open.label}</button>}
                </div>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
        {!issues.length && <li className="row all-clear"><span className="row-icon"><Check size={16} /></span><div className="row-text"><b>Nothing right now</b><span>{units?.length ? `${units.filter((u) => u.active === "active").length} services checked, disks and temperature are fine.` : "Disks and temperature are fine."}</span></div></li>}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ Running now */

function RunningNow({ go }: { go: (tab: string) => void }) {
  const { apps, agents, appHost } = useServer();
  const [procs, setProcs] = useState<Proc[]>([]);
  useEffect(() => {
    const load = () => { if (!document.hidden) api<Proc[]>("/api/processes").then(setProcs).catch(() => {}); };
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);
  const working = agents.filter((a) => a.status === "running");
  const up = apps?.filter((a) => a.running) ?? [];
  const top = procs.slice(0, 4), peak = Math.max(10, ...top.map((p) => p.cpu));
  return (
    <div className="stack-lg">
      <section className="block" aria-labelledby="running-now">
        <h2 id="running-now">Running now <button className="more" onClick={() => go("apps")}>All apps <ArrowRight size={13} /></button></h2>
        <ul className="rows">
          {working.map((a) => {
            const step = a.steps.filter((x) => x.kind === "tool").at(-1);
            return <li key={a.id}><button className="row row-link" onClick={() => go("agents")}><span className="row-icon"><Orb /></span><div className="row-text"><b>{a.name}</b><span>{step ? String(step.args?.command ?? step.name ?? "Working") : "Getting started"}</span></div><span className="row-end faint">{elapsed(a.started)}</span></button></li>;
          })}
          {up.map((a) => (
            <li key={a.id}>
              {a.web
                ? <a className="row row-link" href={`http://${appHost}:${a.port}`} target="_blank" rel="noopener"><span className="row-icon"><BrandIcon name={a.id} size={20} /></span><div className="row-text"><b>{a.name}</b><span>{appHost}:{a.port}</span></div><ArrowUpRight size={15} className="row-go" /></a>
                : <button className="row row-link" onClick={() => go("apps")}><span className="row-icon"><BrandIcon name={a.id} size={20} /></span><div className="row-text"><b>{a.name}</b><span>{appHost}:{a.port}</span></div><ArrowRight size={15} className="row-go" /></button>}
            </li>
          ))}
          {!apps && <li className="row"><Bone w={28} h={28} r={8} /><Bone w="40%" /></li>}
          {apps && !up.length && !working.length && <li className="row"><div className="row-text"><b>No apps yet</b><span>Jellyfin, Immich and Minecraft are one click away.</span></div><div className="row-end"><button className="btn" onClick={() => go("apps")}>Browse apps</button></div></li>}
        </ul>
      </section>
      <section className="block" aria-labelledby="busiest">
        <h2 id="busiest">Busiest <button className="more" onClick={() => go("processes")}>All processes <ArrowRight size={13} /></button></h2>
        <ul className="bars">
          {top.map((p) => <li key={p.pid}><span className="bar-name">{p.name}</span><span className="bar-track"><i style={{ transform: `scaleX(${Math.max(0.01, p.cpu / peak)})` }} /></span><span className="bar-value">{p.cpu.toFixed(1)}%</span></li>)}
          {!top.length && [70, 50, 40].map((w) => <li key={w}><Bone w={`${w}%`} /></li>)}
        </ul>
      </section>
    </div>
  );
}

export function elapsed(started: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(started).getTime()) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

function Skeleton({ offline }: { offline: boolean }) {
  if (offline) return <div className="overview"><div className="pulse"><h1>Can’t reach the server.</h1><p>It may be restarting. This page picks up again by itself.</p></div></div>;
  return (
    <div className="overview" aria-busy="true" aria-label="Loading">
      <div className="pulse"><Bone w={420} h={38} r={10} style={{ maxWidth: "80%" }} /><Bone w={240} h={12} style={{ marginTop: 14 }} /><Bone w={560} h={48} r={14} style={{ marginTop: 26, maxWidth: "100%" }} /></div>
      <div className="vitals"><div className="vitals-tabs">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="vital"><Bone w={56} h={9} /><Bone w={84} h={24} r={7} style={{ marginTop: 10 }} /></div>)}</div><Bone h={200} r={12} style={{ marginTop: 58 }} /></div>
    </div>
  );
}
