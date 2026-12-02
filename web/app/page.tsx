"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity, AppWindow, AudioLines, Bot, Boxes, Globe, FolderOpen, Gauge, LogOut, Menu, Monitor, Network as NetIcon,
  ScrollText, Server, Settings2, SquareTerminal, Workflow,
} from "lucide-react";
import { api, AuthError } from "@/components/api";
import { MotionRoot, Page, Sheet, motion } from "@/components/motion";
import { Toaster } from "@/components/ui/toast";
import Notifications from "@/components/Notifications";
import { DialogHost } from "@/components/ui/kit";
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
  { id: "overview", label: "Overview", icon: Gauge, sub: "Live health and history", group: "" },
  { id: "ai", label: "Assistant", icon: Bot, sub: "Ask the assistant to check, install or fix things", group: "" },
  { id: "voice", label: "Voice", icon: AudioLines, sub: "Talk to your server", group: "" },
  { id: "agents", label: "Agents", icon: Workflow, sub: "Background jobs run by Gemini", group: "" },
  { id: "apps", label: "Apps", icon: AppWindow, sub: "Launch Minecraft, Jellyfin and more in one click", group: "Server" },
  { id: "games", label: "Game servers", icon: Server, sub: "Provision and manage servers with Pterodactyl", group: "Server" },
  { id: "storage", label: "Storage", icon: FolderOpen, sub: "NAS files, shares and disks", group: "Server" },
  { id: "docker", label: "Containers", icon: Boxes, sub: "Docker", group: "Server" },
  { id: "services", label: "Services", icon: Server, sub: "systemd units", group: "Server" },
  { id: "processes", label: "Processes", icon: Activity, sub: "Top by CPU", group: "Server" },
  { id: "logs", label: "Logs", icon: ScrollText, sub: "journald", group: "Server" },
  { id: "network", label: "Network", icon: NetIcon, sub: "Interfaces, tunnels and ports", group: "Server" },
  { id: "terminal", label: "Terminal", icon: SquareTerminal, sub: "A full shell in the browser", group: "Access" },
  { id: "browser", label: "Browser", icon: Globe, sub: "Remote browsers that keep running", group: "Access" },
  { id: "desktop", label: "Desktop", icon: Monitor, sub: "XFCE over VNC", group: "Access" },
  { id: "system", label: "System", icon: Settings2, sub: "Updates, power and access", group: "Access" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const THEMES = [
  { id: "light", label: "Light", bg: "#f6f5f4", dot: "#3b82f6" },
  { id: "dark", label: "Dark", bg: "#111113", dot: "#3b82f6" },
  { id: "pink", label: "Hot pink", bg: "#fbf3f7", dot: "#ff2e93" },
  { id: "pink-dark", label: "Hot pink dark", bg: "#1a1116", dot: "#ff4fa7" },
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

function Nav({ tab, go, running, theme, setTheme, signOut, pillId }: {
  tab: Tab; go: (t: Tab) => void; running: number; theme: Theme; setTheme: (t: Theme) => void; signOut: () => void; pillId: string;
}) {
  let lastGroup = "";
  return (
    <>
      <div className="wordmark">Home Server</div>
      {TABS.map((t) => {
        const header = t.group && t.group !== lastGroup ? <div className="nav-group">{t.group}</div> : null;
        lastGroup = t.group;
        const on = tab === t.id;
        return (
          <div key={t.id} style={{ display: "contents" }}>
            {header}
            <button className="nav" data-active={on || undefined} onClick={() => go(t.id)}>
              {on && <motion.span layoutId={pillId} className="nav-pill" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
              <t.icon size={16} strokeWidth={1.75} />
              <span>{t.label}</span>
              {t.id === "agents" && running > 0 && (
                <motion.span className="count" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>{running}</motion.span>
              )}
            </button>
          </div>
        );
      })}
      <div className="side-foot">
        <div className="nav-group" style={{ paddingTop: 0 }}>Theme</div>
        <div className="themes">
          {THEMES.map((t) => (
            <button key={t.id} className="theme-swatch" title={t.label} aria-label={t.label} data-on={theme === t.id || undefined}
              style={{ background: t.bg }} onClick={() => setTheme(t.id)}><i style={{ background: t.dot }} /></button>
          ))}
        </div>
        <button className="nav" onClick={signOut}><LogOut size={16} strokeWidth={1.75} /> <span>Sign out</span></button>
        <div className="powered">Powered by <a href="https://folioo.tech" target="_blank" rel="noopener"><b>Folioo</b></a><br />Made by <a href="https://harshit.page" target="_blank" rel="noopener">Harshit</a></div>
      </div>
    </>
  );
}

export default function Home() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [running, setRunning] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [theme, setTheme] = useTheme();

  useEffect(() => {
    const sync = () => { const h = location.hash.slice(1) as Tab; if (TABS.some((t) => t.id === h)) setTab(h); };
    sync();
    addEventListener("hashchange", sync);
    api("/api/stats").then(() => setAuthed(true)).catch((e) => setAuthed(!(e instanceof AuthError)));
    return () => removeEventListener("hashchange", sync);
  }, []);

  useEffect(() => {
    if (!authed) return;
    const poll = () => api<{ status: string }[]>("/api/agents")
      .then((a) => setRunning(a.filter((x) => x.status === "running").length)).catch(() => {});
    poll();
    const t = setInterval(poll, 4000);
    return () => clearInterval(t);
  }, [authed]);

  const go = (t: Tab) => { setTab(t); setSheet(false); history.replaceState(null, "", `#${t}`); };
  const closeSheet = useCallback(() => setSheet(false), []);
  const signOut = () => api("/api/logout", { method: "POST" }).then(() => setAuthed(false));

  if (authed === null) return null;
  if (!authed) return <MotionRoot><Login onDone={() => setAuthed(true)} /><Toaster position="bottom-right" /></MotionRoot>;

  const cur = TABS.find((t) => t.id === tab)!;
  const navProps = { tab, go, running, theme, setTheme, signOut };

  return (
    <MotionRoot>
      <div className="shell">
        <aside className="side"><Nav {...navProps} pillId="nav-pill" /></aside>
        <Sheet open={sheet} onClose={closeSheet}><Nav {...navProps} pillId="sheet-pill" /></Sheet>
        <main className="main">
          <div className="mobile-bar">
            <button className="btn ghost icon" aria-label="Open menu" onClick={() => setSheet(true)}><Menu size={18} /></button>
            <div className="top-title">{cur.label}</div>
            <div style={{ marginLeft: "auto" }} className="row-gap">
              {running > 0 && <span className="badge" data-tone="accent">{running} running</span>}
              <Notifications size={32} />
            </div>
          </div>
          <header className="top">
            <div className="top-title">{cur.label}</div>
            <div className="top-sub">{cur.sub}</div>
            <div className="top-right"><Notifications size={34} /></div>
          </header>
          <Page id={tab}>
            {tab === "ai" ? <Assistant onAgents={() => go("agents")} /> : (
              <div className="content">
                {tab === "overview" && <Overview onAsk={() => go("ai")} go={(t) => go(t as Tab)} />}
                {tab === "voice" && <Voice />}
                {tab === "agents" && <Agents />}
                {tab === "apps" && <Apps />}
                {tab === "games" && <GameServers />}
                {tab === "browser" && <Browser />}
                {tab === "storage" && <Storage />}
                {tab === "docker" && <Docker />}
                {tab === "services" && <Services />}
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
      <Toaster position="bottom-right" />
      <DialogHost />
    </MotionRoot>
  );
}
