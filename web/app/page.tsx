"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Activity, Bot, Cpu, LayoutGrid, LogOut, Monitor, Server, SquareTerminal, Workflow } from "lucide-react";
import { api, AuthError } from "@/components/api";
import Login from "@/components/Login";
import Overview from "@/components/Overview";
import Assistant from "@/components/Assistant";
import Agents from "@/components/Agents";
import Services from "@/components/Services";
import Processes from "@/components/Processes";

// Heavy, browser-only views load on demand so the dashboard paints instantly.
const Terminal = dynamic(() => import("@/components/Terminal"), { ssr: false });
const Desktop = dynamic(() => import("@/components/Desktop"), { ssr: false });

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid, sub: "Live health of your server" },
  { id: "ai", label: "Folioo AI", icon: Bot, sub: "Ask anything, it can act on the server" },
  { id: "agents", label: "Agents", icon: Workflow, sub: "Background AI jobs" },
  { id: "terminal", label: "Terminal", icon: SquareTerminal, sub: "Full shell in the browser" },
  { id: "desktop", label: "Desktop", icon: Monitor, sub: "XFCE session over VNC" },
  { id: "services", label: "Services", icon: Server, sub: "systemd units" },
  { id: "processes", label: "Processes", icon: Activity, sub: "Top by CPU" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export default function Home() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [running, setRunning] = useState(0);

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
  const full = tab === "ai";

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <div className="brand-mark"><span /></div>
          <div>Folioo<small>home server</small></div>
        </div>
        {TABS.map((t) => (
          <button key={t.id} className={`nav ${tab === t.id ? "on" : ""}`} onClick={() => go(t.id)}>
            <t.icon size={16} strokeWidth={1.75} />
            {t.label}
            {t.id === "agents" && running > 0 && <span className="count">{running}</span>}
          </button>
        ))}
        <div className="side-foot">
          <button className="nav" onClick={() => api("/api/logout", { method: "POST" }).then(() => setAuthed(false))}>
            <LogOut size={16} strokeWidth={1.75} /> Sign out
          </button>
          <div className="powered"><Cpu size={13} /> Powered by <b>Folioo</b></div>
        </div>
      </aside>
      <main className="main">
        <header className="top">
          <h1>{cur.label}</h1>
          <span className="sub">{cur.sub}</span>
        </header>
        <div className={full ? "" : "content"}>
          {tab === "overview" && <Overview onAsk={() => go("ai")} />}
          {tab === "ai" && <Assistant onAgents={() => go("agents")} />}
          {tab === "agents" && <Agents />}
          {tab === "terminal" && <Terminal />}
          {tab === "desktop" && <Desktop />}
          {tab === "services" && <Services />}
          {tab === "processes" && <Processes />}
        </div>
      </main>
    </div>
  );
}
