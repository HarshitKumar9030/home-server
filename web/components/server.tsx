"use client";
// One shared picture of the server. Everything that reacts to its state (the headline, the
// sidebar, the tab title, the suggestions) reads it from here, so they can never disagree.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, AuthError, fmtBytes } from "./api";

export type Stats = {
  hostname: string; os: string; kernel: string; uptime: number; load: number[];
  cpu_usage: number; cpu_cores: number[]; cpu_brand: string;
  mem_total: number; mem_used: number; swap_total: number; swap_used: number;
  disks: { mount: string; total: number; free: number; fs: string }[];
  net_rx: number; net_tx: number; temps: { label: string; temp: number }[];
  battery: { capacity: number; status: string } | null;
};
export type Unit = { unit: string; active: string; sub: string; description: string };
export type AppInfo = { id: string; name: string; port: number; web: boolean; installed: boolean; running: boolean };
export type AgentInfo = { id: string; name: string; status: string; started: string; steps: { kind: string; name?: string; args?: Record<string, unknown> }[] };
export type Updates = { count: number; packages: string[]; reboot_required: boolean };

export type Health = "connecting" | "well" | "busy" | "attention" | "trouble" | "offline";
export type Issue = {
  id: string; tone: "bad" | "warn" | "info"; title: string; detail: string;
  /** Opens a page, asks the assistant, or restarts a unit. */
  open?: { tab: string; label: string }; ask?: string; restart?: string;
};

type Server = {
  stats: Stats | null; units: Unit[] | null; apps: AppInfo[] | null; appHost: string; agents: AgentInfo[]; updates: Updates | null;
  issues: Issue[]; health: Health; headline: string; suggestions: string[]; hot: number; refresh: () => void;
};

const Ctx = createContext<Server | null>(null);
export function useServer() {
  const value = useContext(Ctx);
  if (!value) throw new Error("useServer needs a ServerProvider");
  return value;
}

export const unitName = (unit: string) => unit.replace(/\.service$/, "");
export const usedPercent = (d: { total: number; free: number }) => (d.total ? ((d.total - d.free) / d.total) * 100 : 0);
export const diskName = (mount: string) => (mount === "/" ? "System disk" : mount);
/** Real volumes: skips boot partitions, snaps and installer images. */
export const realDisks = (stats: Stats | null) => (stats?.disks ?? []).filter((d) => d.total > 4 * 1024 ** 3 && !/^\/(boot|snap|System)/.test(d.mount));

function findIssues(stats: Stats | null, units: Unit[] | null, updates: Updates | null, hot: number): Issue[] {
  const out: Issue[] = [];
  for (const u of (units ?? []).filter((x) => x.active === "failed")) {
    const name = unitName(u.unit);
    out.push({ id: `unit-${u.unit}`, tone: "bad", title: `${name} has stopped working`, detail: u.description, restart: u.unit, ask: `The ${name} service has failed. Find out why and suggest a fix.` });
  }
  for (const d of realDisks(stats)) {
    const p = usedPercent(d);
    if (p < 85) continue;
    out.push({ id: `disk-${d.mount}`, tone: p >= 95 ? "bad" : "warn", title: `${diskName(d.mount)} is ${p.toFixed(0)}% full`, detail: `${fmtBytes(d.free)} left`,
      open: { tab: "storage", label: "Open files" }, ask: `${d.mount} is ${p.toFixed(0)}% full. What is using the space, and what is safe to clean up? Don't delete anything yet.` });
  }
  if (hot >= 85) out.push({ id: "heat", tone: hot >= 95 ? "bad" : "warn", title: `Running hot at ${hot.toFixed(0)}°C`, detail: "Check the vents and what is using the CPU", ask: "The CPU is running hot. What is causing it?" });
  if (stats && stats.mem_total && stats.mem_used / stats.mem_total > 0.92) out.push({ id: "memory", tone: "warn", title: "Memory is almost full", detail: `${fmtBytes(stats.mem_total - stats.mem_used)} free`, open: { tab: "processes", label: "See processes" }, ask: "Memory is almost full. What is using it?" });
  if (stats?.battery?.status === "Discharging") out.push({ id: "battery", tone: stats.battery.capacity <= 25 ? "bad" : "warn", title: "Running on battery", detail: `${stats.battery.capacity}% left. Plug the charger in.` });
  if (updates?.reboot_required) out.push({ id: "reboot", tone: "warn", title: "Restart needed", detail: "Installed updates finish after a reboot", open: { tab: "system", label: "Open System" } });
  if (updates && updates.count > 0) out.push({ id: "updates", tone: "info", title: `${updates.count} update${updates.count === 1 ? "" : "s"} ready`, detail: updates.packages.slice(0, 3).join(", "), open: { tab: "system", label: "Review" } });
  return out;
}

/** Polls while the page is visible, and once straight away when it becomes visible again. */
function usePoll(run: () => void, ms: number, on: boolean) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!on) return;
    const tick = () => { if (!document.hidden) latest.current(); };
    latest.current();
    const timer = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [ms, on]);
}

export function ServerProvider({ on, onSignedOut, children }: { on: boolean; onSignedOut: () => void; children: React.ReactNode }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [units, setUnits] = useState<Unit[] | null>(null);
  const [apps, setApps] = useState<{ apps: AppInfo[]; lan_ip: string | null } | null>(null);
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [updates, setUpdates] = useState<Updates | null>(null);
  const [misses, setMisses] = useState(0);

  const loadStats = () => { api<Stats>("/api/stats").then((s) => { setStats(s); setMisses(0); }).catch((e) => { if (e instanceof AuthError) onSignedOut(); else setMisses((n) => n + 1); }); };
  const loadUnits = () => { api<Unit[]>("/api/services").then(setUnits).catch(() => {}); };
  const loadApps = () => { api<{ apps: AppInfo[]; lan_ip: string | null }>("/api/apps").then(setApps).catch(() => {}); };
  const loadAgents = () => { api<AgentInfo[]>("/api/agents").then(setAgents).catch(() => {}); };
  const loadUpdates = () => { api<Updates>("/api/updates").then(setUpdates).catch(() => {}); };
  usePoll(loadStats, 2000, on);
  usePoll(loadAgents, 4000, on);
  usePoll(loadApps, 12_000, on);
  usePoll(loadUnits, 15_000, on);
  usePoll(loadUpdates, 15 * 60_000, on);
  const refresh = useCallback(() => { loadUnits(); loadApps(); loadAgents(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo<Server>(() => {
    const hot = stats?.temps.reduce((m, t) => Math.max(m, t.temp || 0), 0) ?? 0;
    const issues = findIssues(stats, units, updates, hot);
    const loud = issues.filter((i) => i.tone !== "info");
    const running = agents.filter((a) => a.status === "running");
    const health: Health = misses >= 3 ? "offline" : !stats ? "connecting"
      : loud.some((i) => i.tone === "bad") ? "trouble" : loud.length ? "attention"
      : running.length || stats.cpu_usage > 85 ? "busy" : "well";
    const headline = {
      offline: "Can’t reach the server.",
      connecting: "Connecting…",
      trouble: loud.length === 1 ? `${loud[0].title}.` : `${loud.length} problems need you.`,
      attention: loud.length === 1 ? `${loud[0].title}.` : `${loud.length} problems need you.`,
      busy: running.length === 1 ? `Working on ${running[0].name}.` : running.length ? `${running.length} agents are working.` : "Working hard, nothing wrong.",
      well: "Everything is running well.",
    }[health];
    const installed = (id: string) => apps?.apps.some((a) => a.id === id && a.installed);
    const suggestions = [
      ...issues.flatMap((i) => (i.ask ? [i.id.startsWith("unit-") ? `Why did ${unitName(i.id.slice(5))} stop?` : i.id.startsWith("disk-") ? "What can I safely clean up?" : i.id === "heat" ? "Why is it running hot?" : "What is using the memory?"] : [])),
      ...(apps && !installed("jellyfin") ? ["Install Jellyfin for my movies"] : []),
      ...(apps && !installed("immich") ? ["Back up my phone’s photos here"] : []),
      "How did the server do this week?", "Set up nightly backups of my files", "Is anything exposed to the internet?",
    ].filter((s, i, all) => all.indexOf(s) === i).slice(0, 4);
    return { stats, units, apps: apps?.apps ?? null, appHost: apps?.lan_ip ?? (typeof location === "undefined" ? "server" : location.hostname), agents, updates, issues, health, headline, suggestions, hot, refresh };
  }, [stats, units, apps, agents, updates, misses, refresh]);

  // The whole page follows the state: CSS reads data-health, and the browser tab shows it too.
  useEffect(() => {
    const root = document.documentElement;
    if (!on) { delete root.dataset.health; document.title = "Home Server"; return; }
    root.dataset.health = value.health;
    document.title = ["trouble", "attention", "offline"].includes(value.health) ? `${value.headline.replace(/\.$/, "")} · Home Server` : "Home Server";
  }, [on, value.health, value.headline]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** A page's own data: polled while visible, with the error kept so the page can say so. */
export function useLoad<T>(path: string, ms = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => api<T>(path).then((d) => { setData(d); setError(""); }).catch((e) => setError((e as Error).message)), [path]);
  useEffect(() => {
    load();
    if (!ms) return;
    const timer = setInterval(() => { if (!document.hidden) load(); }, ms);
    return () => clearInterval(timer);
  }, [load, ms]);
  return { data, error, reload: load };
}

/** Shown instead of a page's content when its first load fails. */
export function LoadFailed({ what, error, retry }: { what: string; error: string; retry: () => void }) {
  return (
    <div className="load-failed" role="alert">
      <h2>Couldn’t load {what}</h2>
      <p>{!error || /failed to fetch|load failed|networkerror/i.test(error) ? "The server didn’t answer." : error}</p>
      <button className="btn" onClick={retry}>Try again</button>
    </div>
  );
}

/** The one status light. Colour comes from data-health, so it needs no props. */
export function LiveDot({ className = "" }: { className?: string }) {
  return <span className={`live-dot ${className}`} aria-hidden />;
}
