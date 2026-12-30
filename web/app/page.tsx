"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity, AppWindow, AudioLines, Bot, Boxes, Globe, FolderOpen, Gauge, LogOut, Menu, Monitor, Network as NetIcon,
  ScrollText, Search, Server, Settings2, SquareTerminal, Swords, Workflow,
} from "lucide-react";
import { api, AuthError, fmtBytes } from "@/components/api";
import { LiveDot, realDisks, ServerProvider, usedPercent, useServer } from "@/components/server";
import CommandMenu from "@/components/CommandMenu";
import { ARRIVE, MotionRoot, Page, Sheet, motion } from "@/components/motion";
import { Toaster } from "@/components/ui/toast";
import Notifications from "@/components/Notifications";
import { DialogHost, Orb } from "@/components/ui/kit";
import Login from "@/components/Login";
import Overview from "@/components/Overview";
import Assistant from "@/components/Assistant";
import Voice from "@/components/Voice";
import Agents from "@/components/Agents";
import Services from "@/components/Services";
import Processes from "@/components/Processes";
import Storage from "@/components/Storage";
import Docker from "@/components/Docker";
import Logs from "@/components/Logs";
import Network from "@/components/Network";
import System from "@/components/System";
import Apps from "@/components/Apps";
import GameServers from "@/components/GameServers";

// Browser-only, heavy views load on demand so the dashboard paints instantly.
const Terminal = dynamic(() => import("@/components/Terminal"), { ssr: false });
const Browser = dynamic(() => import("@/components/Browser"), { ssr: false });
const Desktop = dynamic(() => import("@/components/Desktop"), { ssr: false });

const TABS = [
  { id: "overview", label: "Overview", icon: Gauge, sub: "How the server is doing", group: "" },
  { id: "ai", label: "Assistant", icon: Bot, sub: "Ask, install and fix things", group: "" },
  { id: "voice", label: "Voice", icon: AudioLines, sub: "Live conversation with Gemini", group: "" },
  { id: "agents", label: "Agents", icon: Workflow, sub: "Longer jobs that run on their own", group: "" },
  { id: "apps", label: "Apps", icon: AppWindow, sub: "Install and open apps", group: "Server" },
  { id: "games", label: "Game servers", icon: Swords, sub: "Servers managed by Pterodactyl", group: "Server" },
  { id: "storage", label: "Storage", icon: FolderOpen, sub: "Files, shares and drives", group: "Server" },
  { id: "docker", label: "Containers", icon: Boxes, sub: "Docker containers", group: "Server" },
  { id: "services", label: "Services", icon: Server, sub: "What systemd is running", group: "Server" },
  { id: "processes", label: "Processes", icon: Activity, sub: "What is using the CPU and memory", group: "Server" },
  { id: "logs", label: "Logs", icon: ScrollText, sub: "The system journal", group: "Server" },
  { id: "network", label: "Network", icon: NetIcon, sub: "Addresses, tunnels and ports", group: "Server" },
  { id: "terminal", label: "Terminal", icon: SquareTerminal, sub: "A shell on the server", group: "Access" },
  { id: "browser", label: "Browser", icon: Globe, sub: "Browsers that keep running here", group: "Access" },
  { id: "desktop", label: "Desktop", icon: Monitor, sub: "The XFCE desktop over VNC", group: "Access" },
  { id: "system", label: "System", icon: Settings2, sub: "Updates, AI models, access and power", group: "Access" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const PAGES = [...TABS];

const THEMES = [
  { id: "light", label: "Light", bg: "#ffffff", dot: "#17181a" },
  { id: "dark", label: "Dark", bg: "#17181a", dot: "#f1f1ee" },
  { id: "pink", label: "Hot pink", bg: "#fffdfa", dot: "#c92f69" },
  { id: "pink-dark", label: "Hot pink dark", bg: "#1c1519", dot: "#ec5c92" },
] as const;
type Theme = (typeof THEMES)[number]["id"];

function useTheme() {
  const [theme, setTheme] = useState<Theme>("dark");
  useEffect(() => {
    let t: Theme = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    try { const s = localStorage.getItem("hs-theme") as Theme | null; if (s && THEMES.some((x) => x.id === s)) t = s; } catch {}
    setTheme(t);
  }, []);
  useEffect(() => {
    const el = document.documentElement;
    el.dataset.theme = theme === "dark" || theme === "pink-dark" ? "dark" : "light";
    if (theme.startsWith("pink")) el.dataset.accent = "pink"; else delete el.dataset.accent;
    try { localStorage.setItem("hs-theme", theme); } catch {}
  }, [theme]);
  return [theme, setTheme] as const;
}

/** What each page would tell you if you opened it, in a few characters. */
function useNavNotes(): Partial<Record<Tab, React.ReactNode>> {
  const { units, apps, agents, updates, stats } = useServer();
  const failed = units?.filter((u) => u.active === "failed").length ?? 0;
  const working = agents.filter((a) => a.status === "running").length;
  const up = apps?.filter((a) => a.running).length ?? 0;
  const full = Math.max(0, ...realDisks(stats).map(usedPercent));
  return {
    agents: working > 0 && <span className="nav-note" aria-label={`${working} running`}><Orb />{working > 1 && working}</span>,
    apps: up > 0 && <span className="nav-note" aria-label={`${up} running`}>{up}</span>,
    services: failed > 0 && <span className="nav-note" data-tone="bad" aria-label={`${failed} failed`}>{failed}</span>,
    storage: full >= 85 && <span className="nav-note" data-tone={full >= 95 ? "bad" : "warn"} aria-label={`${full.toFixed(0)}% full`}>{full.toFixed(0)}%</span>,
    system: !!updates?.count && <span className="nav-note" aria-label={`${updates.count} updates`}>{updates.count}</span>,
  };
}

function Nav({ tab, go, theme, setTheme, signOut, openMenu, pillId, bell }: {
  tab: Tab; go: (t: Tab) => void; theme: Theme; setTheme: (t: Theme) => void; signOut: () => void; openMenu: () => void; pillId: string; bell?: boolean;
}) {
  const { stats, health } = useServer();
  const notes = useNavNotes();
  const status = { connecting: "Connecting", well: "Running well", busy: "Working", attention: "Needs a look", trouble: "Needs you", offline: "Offline" }[health];
  let lastGroup = "";
  return (
    <>
      <div className="side-head">
        <button className="identity" onClick={() => go("overview")}>
          <LiveDot />
          <span><strong>{stats?.hostname ?? "Home Server"}</strong><small>{status}</small></span>
        </button>
        {bell && <Notifications size={32} />}
      </div>
      <button className="side-search" onClick={openMenu}><Search size={15} /><span>Search or ask</span><kbd>⌘K</kbd></button>
      <nav className="side-nav" aria-label="Pages">
        {TABS.map((t) => {
          const header = t.group && t.group !== lastGroup ? <div className="nav-group">{t.group}</div> : null;
          lastGroup = t.group;
          const on = tab === t.id;
          return (
            <div key={t.id} style={{ display: "contents" }}>
              {header}
              <button className="nav" data-active={on || undefined} aria-current={on ? "page" : undefined} onClick={() => go(t.id)}>
                {on && <motion.span layoutId={pillId} className="nav-pill" transition={{ duration: 0.2, ease: ARRIVE }} />}
                <t.icon size={16} strokeWidth={1.75} />
                <span>{t.label}</span>
                {notes[t.id]}
              </button>
            </div>
          );
        })}
      </nav>
      <div className="side-foot">
        <div className="side-foot-row">
          <div className="themes" role="group" aria-label="Theme">
            {THEMES.map((t) => (
              <button key={t.id} className="theme-swatch" title={t.label} aria-label={t.label} aria-pressed={theme === t.id}
                style={{ background: t.bg }} onClick={() => setTheme(t.id)}><i style={{ background: t.dot }} /></button>
            ))}
          </div>
          <button className="btn ghost icon" title="Sign out" aria-label="Sign out" onClick={signOut}><LogOut size={15} strokeWidth={1.75} /></button>
        </div>
        <div className="powered">Powered by <a href="https://folioo.tech" target="_blank" rel="noopener">Folioo</a> · Made by <a href="https://harshit.page" target="_blank" rel="noopener">Harshit</a></div>
      </div>
    </>
  );
}

/** The page title, and one live sentence instead of a static description. */
function PageHead({ tab }: { tab: Tab }) {
  const { stats, units, apps, agents, updates } = useServer();
  const cur = TABS.find((t) => t.id === tab)!;
  const live = useMemo(() => {
    switch (tab) {
      case "apps": return apps && (apps.some((a) => a.installed) ? `${apps.filter((a) => a.running).length} running, ${apps.filter((a) => a.installed && !a.running).length} stopped` : "Nothing installed yet. Pick one to start.");
      case "services": return units?.length ? `${units.filter((u) => u.active === "active").length} running${units.some((u) => u.active === "failed") ? `, ${units.filter((u) => u.active === "failed").length} failed` : ", none failed"}` : null;
      case "storage": { const d = realDisks(stats); return d.length ? `${fmtBytes(d.reduce((n, x) => n + x.free, 0))} free of ${fmtBytes(d.reduce((n, x) => n + x.total, 0))}` : null; }
      case "processes": return stats && `CPU at ${stats.cpu_usage.toFixed(0)}%, ${fmtBytes(stats.mem_used)} of ${fmtBytes(stats.mem_total)} memory in use`;
      case "agents": { const n = agents.filter((a) => a.status === "running").length; return n ? `${n} working now` : null; }
      case "system": return updates?.count ? `${updates.count} system update${updates.count === 1 ? "" : "s"} ready` : null;
      default: return null;
    }
  }, [tab, stats, units, apps, agents, updates]);
  return <header className="page-head"><h1>{cur.label}</h1><p>{live || cur.sub}</p></header>;
}

export default function Home() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const signedOut = useCallback(() => setAuthed(false), []);
  const check = useCallback(() => {
    setFailed(false);
    api("/api/stats").then(() => setAuthed(true)).catch((e) => { if (e instanceof AuthError) setAuthed(false); else setFailed(true); });
  }, []);
  useEffect(check, [check]);

  return (
    <MotionRoot>
      <ServerProvider on={authed === true} onSignedOut={signedOut}>
        {authed ? <Shell onSignedOut={signedOut} />
          : authed === false ? <Login onDone={() => setAuthed(true)} />
          : failed ? <div className="login"><div className="login-card"><div className="login-title">Can’t reach the server</div><p className="muted">It may be starting up, or this device is on a different network.</p><button className="btn primary" onClick={check}>Try again</button></div></div>
          : null}
      </ServerProvider>
      <Toaster position="bottom-right" />
      <DialogHost />
    </MotionRoot>
  );
}

function Shell({ onSignedOut }: { onSignedOut: () => void }) {
  const [tab, setTab] = useState<Tab>("overview");
  const [sheet, setSheet] = useState(false);
  const [menu, setMenu] = useState(false);
  const [question, setQuestion] = useState<{ id: number; text: string } | null>(null);
  const [theme, setTheme] = useTheme();
  const narrow = useNarrow();
  const { health } = useServer();

  const go = useCallback((t: Tab) => { setTab(t); setSheet(false); history.replaceState(null, "", `#${t}`); }, []);
  const ask = useCallback((text: string) => { setQuestion({ id: Date.now(), text }); go("ai"); }, [go]);
  const asked = useCallback(() => setQuestion(null), []);
  const goAny = useCallback((t: string) => go(t as Tab), [go]);

  useEffect(() => {
    const sync = () => { const h = location.hash.slice(1) as Tab; if (TABS.some((t) => t.id === h)) setTab(h); };
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setMenu((v) => !v); } };
    sync();
    addEventListener("hashchange", sync); addEventListener("keydown", key);
    return () => { removeEventListener("hashchange", sync); removeEventListener("keydown", key); };
  }, []);

  const closeSheet = useCallback(() => setSheet(false), []);
  const closeMenu = useCallback(() => setMenu(false), []);
  const openMenu = () => { setSheet(false); setMenu(true); };
  const signOut = () => api("/api/logout", { method: "POST" }).then(onSignedOut);
  const cur = TABS.find((t) => t.id === tab)!;
  const navProps = { tab, go, theme, setTheme, signOut, openMenu };

  return (
    <>
      <div className="shell">
        {!narrow && <aside className="side"><Nav {...navProps} pillId="nav-pill" bell /></aside>}
        <Sheet open={sheet && narrow} onClose={closeSheet}><Nav {...navProps} pillId="sheet-pill" /></Sheet>
        <main className="main">
          {narrow && <div className="mobile-bar">
            <button className="btn ghost icon" aria-label="Open menu" onClick={() => setSheet(true)}><Menu size={18} /></button>
            <div className="top-title">{cur.label}</div><LiveDot />
            <div className="mobile-end">
              <button className="btn ghost icon" aria-label="Search or ask" onClick={openMenu}><Search size={17} /></button>
              <Notifications size={32} />
            </div>
          </div>}
          {health === "offline" && <div className="offline" role="status"><Orb state="connecting" /> Can’t reach the server. Trying again. What you see here may be out of date.</div>}
          <Page id={tab}>
            {tab === "ai" ? <Assistant onAgents={() => go("agents")} question={question} onAsked={asked} /> : (
              <div className="content" data-page={tab}>
                {tab !== "overview" && <PageHead tab={tab} />}
                {tab === "overview" && <Overview ask={ask} go={goAny} />}
                {tab === "voice" && <Voice />}
                {tab === "agents" && <Agents />}
                {tab === "apps" && <Apps />}
                {tab === "games" && <GameServers />}
                {tab === "browser" && <Browser />}
                {tab === "storage" && <Storage />}
                {tab === "docker" && <Docker />}
                {tab === "services" && <Services ask={ask} />}
                {tab === "processes" && <Processes />}
                {tab === "logs" && <Logs />}
                {tab === "network" && <Network />}
                {tab === "terminal" && <Terminal />}
                {tab === "desktop" && <Desktop />}
                {tab === "system" && <System />}
              </div>
            )}
          </Page>
        </main>
      </div>
      <CommandMenu open={menu} onClose={closeMenu} pages={PAGES} go={goAny} ask={ask} />
    </>
  );
}

/** One layout at a time, so the bell and its toasts are never mounted twice. */
function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(max-width: 760px)").matches);
  useEffect(() => {
    const m = matchMedia("(max-width: 760px)");
    const sync = () => setNarrow(m.matches);
    sync(); m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, []);
  return narrow;
}
