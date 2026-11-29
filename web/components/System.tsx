"use client";
import { useEffect, useState } from "react";
import { Bot, KeyRound, MonitorSmartphone, Package, Power, RotateCcw, Timer, X } from "lucide-react";
import { api } from "./api";
import { dialog } from "./ui/kit";
import { toast } from "./ui/toast";
import { AiProviders, Schedules } from "./AiProviders";
import UpdateCard from "./UpdateCard";
import { GmailOutbox, LocalAccess } from "./SystemConnections";
import { PasswordInput } from "./ui/password-input";
import { DurationPicker, type DurationValue } from "./ui/duration-picker";

type Sched = { scheduled: boolean; at: number | null; mode: string | null };

export default function System() {
  const [u, setU] = useState<{ count: number; packages: string[]; reboot_required: boolean } | null>(null);
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [dur, setDur] = useState<DurationValue>({ hours: 0, minutes: 30 });
  const [sched, setSched] = useState<Sched | null>(null);
  const [now, setNow] = useState(Date.now());

  const loadSched = () => api<Sched>("/api/power/schedule").then(setSched).catch(() => {});
  useEffect(() => {
    api<typeof u>("/api/updates").then(setU).catch(() => {});
    loadSched();
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const power = async (a: "reboot" | "shutdown") => {
    const ok = await dialog.confirm(a === "reboot"
      ? { title: "Reboot the server?", body: "Everything stops for about a minute, then the dashboard comes back on its own. Browsers and apps restart too.", confirm: "Reboot", icon: <RotateCcw size={18} /> }
      : { title: "Shut the server down?", body: "You'll need to press the laptop's power button to turn it back on. Nothing can wake it remotely.", confirm: "Shut down", danger: true, icon: <Power size={18} /> });
    if (!ok) return;
    toast.promise(api(`/api/power/${a}`, { method: "POST" }), {
      loading: a === "reboot" ? "Rebooting…" : "Shutting down…",
      success: a === "reboot" ? "Rebooting. Back in about a minute." : "Shutting down. Goodbye for now.",
      error: (e) => (e as Error).message,
    });
  };

  const schedule = async (action: "reboot" | "shutdown") => {
    const minutes = dur.hours * 60 + dur.minutes;
    if (!minutes) { toast.warning("Pick a duration first"); return; }
    await toast.promise(api("/api/power/schedule", { method: "POST", body: JSON.stringify({ action, minutes }) }), {
      loading: "Scheduling…",
      success: `${action === "reboot" ? "Reboot" : "Shutdown"} in ${dur.hours ? `${dur.hours} h ` : ""}${dur.minutes ? `${dur.minutes} min` : ""}`.trim(),
      error: (e) => (e as Error).message,
    }).catch(() => {});
    loadSched();
  };

  const spawnUpgrade = async () => {
    await api("/api/agents", { method: "POST", body: JSON.stringify({ name: "System upgrade", goal: "Run a full apt update and upgrade non-interactively with sudo, then autoremove. Report what changed and whether a reboot is required. Do not reboot." }) });
    toast.success("Upgrade agent started", { description: "Watch it in Agents. You'll get a notification when it's done." });
  };

  const changePw = async (e: React.FormEvent) => {
    e.preventDefault();
    await toast.promise(api("/api/password", { method: "POST", body: JSON.stringify({ current: cur, new: next }) }), {
      loading: "Updating password…",
      success: "Password changed",
      error: (er) => (er as Error).message,
    }).then(() => { setCur(""); setNext(""); }).catch(() => {});
  };

  const left = sched?.at ? Math.max(0, Math.round((sched.at - now) / 1000)) : 0;

  return (
    <div className="stack" style={{ maxWidth: 980 }}>
      <div className="card">
        <div className="card-head"><div className="card-title"><Package size={14} /> Software updates</div>
          {u?.reboot_required && <span className="badge end" data-tone="warn">Reboot required</span>}</div>
        <div className="big">{u?.count ?? "…"}<small>packages can be upgraded</small></div>
        {u && u.count > 0 && <div className="sub" style={{ marginTop: 8, lineHeight: 1.6 }}>{u.packages.slice(0, 24).join(", ")}{u.count > 24 ? `, and ${u.count - 24} more` : ""}</div>}
        <div className="row-gap" style={{ marginTop: 14 }}>
          <button className="btn primary" onClick={spawnUpgrade} disabled={!u?.count}><Bot size={14} /> Upgrade with an agent</button>
        </div>
      </div>

      <UpdateCard />
      <LocalAccess />
      <AiProviders />
      <GmailOutbox />
      <Schedules />

      <div className="grid g2">
        <div className="card">
          <div className="card-head"><div className="card-title"><Timer size={14} /> Scheduled power</div>
            {sched?.scheduled && <span className="badge end" data-tone="warn">{sched.mode === "reboot" ? "Reboot" : "Shutdown"} in {Math.floor(left / 3600) ? `${Math.floor(left / 3600)}h ` : ""}{Math.floor((left % 3600) / 60)}m {left % 60}s</span>}
          </div>
          <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Tap the pencil, set a time, tap the tick, then choose what happens.</div>
          <DurationPicker defaultValue={dur} onChange={setDur} onConfirm={setDur} maxHours={24} maxMinutes={59} className="justify-start" />
          <div className="row-gap" style={{ marginTop: 14 }}>
            <button className="btn" onClick={() => schedule("reboot")}><RotateCcw size={14} /> Reboot after</button>
            <button className="btn" onClick={() => schedule("shutdown")}><Power size={14} /> Shut down after</button>
            {sched?.scheduled && <button className="btn ghost" onClick={() => api("/api/power/schedule", { method: "DELETE" }).then(() => { toast.info("Cancelled"); loadSched(); }).catch((e) => toast.error((e as Error).message))}><X size={14} /> Cancel</button>}
          </div>
        </div>

        <form className="card" onSubmit={changePw} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="card-head" style={{ marginBottom: 2 }}><div className="card-title"><KeyRound size={14} /> Dashboard password</div></div>
          <PasswordInput placeholder="Current password" value={cur} onChange={setCur} strength={false} className="max-w-none" />
          <PasswordInput placeholder="New password (10+ characters)" value={next} onChange={setNext} autoComplete="new-password" className="max-w-none" />
          <div style={{ height: 44 }} />
          <button className="btn primary" disabled={!cur || next.length < 10} style={{ alignSelf: "flex-start" }}>Change password</button>
        </form>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title"><MonitorSmartphone size={14} /> Connect from anywhere</div></div>
        <div className="grid g2">
          <div><div className="strong">SSH</div><div className="mono faint" style={{ marginTop: 4 }}>tailscale ssh {"<user>"}@{"<host>"}</div></div>
          <div><div className="strong">Remote Desktop (RDP)</div><div className="faint" style={{ marginTop: 4 }}>Microsoft Remote Desktop to your Tailscale IP, port 3389 (xrdp, XFCE)</div></div>
          <div><div className="strong">Files (SMB)</div><div className="faint" style={{ marginTop: 4 }}>Mount the NAS share over Tailscale exactly as on your LAN</div></div>
          <div><div className="strong">Browser</div><div className="faint" style={{ marginTop: 4 }}>Terminal, Desktop and Browser tabs work through the Cloudflare URL too</div></div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title"><Power size={14} /> Power now</div></div>
        <div className="row-gap">
          <button className="btn" onClick={() => power("reboot")}><RotateCcw size={14} /> Reboot</button>
          <button className="btn danger" onClick={() => power("shutdown")}><Power size={14} /> Shut down</button>
        </div>
      </div>
    </div>
  );
}
