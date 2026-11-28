"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity, Bot, Boxes, FolderOpen, Gauge, LogOut, Monitor, Moon, Network as NetIcon,
  ScrollText, Server, Settings2, SquareTerminal, Sun, Workflow,
} from "lucide-react";
import { api, AuthError } from "@/components/api";
import Login from "@/components/Login";
import Overview from "@/components/Overview";
import Assistant from "@/components/Assistant";
import Agents from "@/components/Agents";
import Services from "@/components/Services";
import Processes from "@/components/Processes";
import Storage from "@/components/Storage";
import Docker from "@/components/Docker";
import Logs from "@/components/Logs";
import Network from "@/components/Network";
import System from "@/components/System";

// Browser-only, heavy views load on demand so the dashboard paints instantly.
const Terminal = dynamic(() => import("@/components/Terminal"), { ssr: false });
const Desktop = dynamic(() => import("@/components/Desktop"), { ssr: false });

const TABS = [
  { id: "overview", label: "Overview", icon: Gauge, sub: "Live health and history", group: "" },
  { id: "ai", label: "Assistant", icon: Bot, sub: "Ask Folioo to check, install or fix things", group: "" },
  { id: "agents", label: "Agents", icon: Workflow, sub: "Background jobs run by Gemini", group: "" },
  { id: "storage", label: "Storage", icon: FolderOpen, sub: "NAS files, shares and disks", group: "Server" },
  { id: "docker", label: "Containers", icon: Boxes, sub: "Docker", group: "Server" },
  { id: "services", label: "Services", icon: Server, sub: "systemd units", group: "Server" },
  { id: "processes", label: "Processes", icon: Activity, sub: "Top by CPU", group: "Server" },
  { id: "logs", label: "Logs", icon: ScrollText, sub: "journald", group: "Server" },
  { id: "network", label: "Network", icon: NetIcon, sub: "Interfaces, tunnels and ports", group: "Server" },
  { id: "terminal", label: "Terminal", icon: SquareTerminal, sub: "A full shell in the browser", group: "Access" },
  { id: "desktop", label: "Desktop", icon: Monitor, sub: "XFCE over VNC", group: "Access" },
  { id: "system", label: "System", icon: Settings2, sub: "Updates, power and access", group: "Access" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  useEffect(() => {
    let t: "light" | "dark" = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    try { const s = localStorage.getItem("folioo-theme"); if (s === "light" || s === "dark") t = s; } catch {}
    setTheme(t);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("folioo-theme", theme); } catch {}
  }, [theme]);
  return [theme, () => setTheme((t) => (t === "dark" ? "light" : "dark"))] as const;
}

export default function Home() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [running, setRunning] = useState(0);
  const [theme, toggleTheme] = useTheme();

  useEffect(() => {
    const h = location.hash.slice(1) as Tab;
    if (TABS.some((t) => t.id === h)) setTab(h);
    api("/api/stats").then(() => setAuthed(true)).catch((e) => setAuthed(!(e instanceof AuthError)));
  }, []);

  useEffect(() => {
    if (!authed) return;
    const poll = () => api<{ status: string }[]>("/api/agents")
      .then((a) => setRunning(a.filter((x) => x.status === "running").length)).catch(() => {});
    poll();
    const t = setInterval(poll, 4000);
    return () => clearInterval(t);
  }, [authed]);

  const go = (t: Tab) => { setTab(t); history.replaceState(null, "", `#${t}`); };

  if (authed === null) return null;
  if (!authed) return <Login onDone={() => setAuthed(true)} />;

  const cur = TABS.find((t) => t.id === tab)!;
  let lastGroup = "";

  return (
    <div className="shell">
      <aside className="side">
        <div className="wordmark">Folioo <span>home server</span></div>
        {TABS.map((t) => {
          const header = t.group && t.group !== lastGroup ? <div className="nav-group">{t.group}</div> : null;
          lastGroup = t.group;
          return (
            <div key={t.id} style={{ display: "contents" }}>
              {header}
              <button className="nav" data-active={tab === t.id || undefined} onClick={() => go(t.id)}>
                <t.icon size={16} strokeWidth={1.75} />
                {t.label}
                {t.id === "agents" && running > 0 && <span className="count">{running}</span>}
              </button>
            </div>
          );
        })}
        <div className="side-foot">
          <button className="nav" onClick={toggleTheme}>
            {theme === "dark" ? <Sun size={16} strokeWidth={1.75} /> : <Moon size={16} strokeWidth={1.75} />}
            {theme === "dark" ? "Light mode" : "Dark mode"}
          </button>
          <button className="nav" onClick={() => api("/api/logout", { method: "POST" }).then(() => setAuthed(false))}>
            <LogOut size={16} strokeWidth={1.75} /> Sign out
          </button>
          <div className="powered">Powered by <b>Folioo</b></div>
        </div>
      </aside>
      <main className="main">
        <header className="top">
          <div className="top-title">{cur.label}</div>
          <div className="top-sub">{cur.sub}</div>
        </header>
        {tab === "ai" ? <Assistant onAgents={() => go("agents")} /> : (
          <div className="content">
            {tab === "overview" && <Overview onAsk={() => go("ai")} go={(t) => go(t as Tab)} />}
            {tab === "agents" && <Agents />}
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
      </main>
    </div>
  );
}
