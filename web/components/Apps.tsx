"use client";
import { useEffect, useMemo, useState } from "react";
import {
  Box, Camera, Code2, Download, ExternalLink, Film, FolderSync, Gamepad2, Home as HomeIcon, KeyRound,
  Activity, Play, RefreshCw, ScrollText, Shield, Square, SquareTerminal, Cloud,
} from "lucide-react";
import { api } from "./api";
import { toast } from "./ui/toast";
import { DeleteButton } from "./ui/delete-button";
import { Modal, motion, AnimatePresence, ARRIVE, Item, item, Stagger } from "./motion";

type Opt = { key: string; label: string; default: string; choices: string[] };
type App = { id: string; name: string; category: string; about: string; port: number; web: boolean; installed: boolean; running: boolean; options: Opt[] };

const ICONS: Record<string, typeof Box> = {
  minecraft: Gamepad2, "minecraft-bedrock": Gamepad2, jellyfin: Film, nextcloud: Cloud, immich: Camera,
  vaultwarden: KeyRound, "uptime-kuma": Activity, adguard: Shield, "home-assistant": HomeIcon,
  "code-server": Code2, qbittorrent: Download, syncthing: FolderSync,
};

export default function Apps() {
  const [data, setData] = useState<{ apps: App[]; lan_ip: string | null; docker: boolean } | null>(null);
  const [cat, setCat] = useState("All");
  const [setup, setSetup] = useState<App | null>(null);
  const [opts, setOpts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [out, setOut] = useState<{ title: string; text: string } | null>(null);
  const [mcCmd, setMcCmd] = useState("");

  const load = () => api<{ apps: App[]; lan_ip: string | null; docker: boolean }>("/api/apps").then(setData).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 6000); return () => clearInterval(t); }, []);

  const cats = useMemo(() => ["All", ...Array.from(new Set(data?.apps.map((a) => a.category) ?? []))], [data]);
  const shown = data?.apps.filter((a) => cat === "All" || a.category === cat) ?? [];
  const host = data?.lan_ip ?? (typeof location !== "undefined" ? location.hostname : "server");

  const run = async (a: App, action: string) => {
    setBusy(a.id + action);
    const labels: Record<string, [string, string]> = {
      start: [`Starting ${a.name}…`, `${a.name} is running`], stop: [`Stopping ${a.name}…`, `${a.name} stopped`],
      update: [`Updating ${a.name}…`, `${a.name} is up to date`], uninstall: [`Removing ${a.name}…`, `${a.name} removed, data kept`],
    };
    try {
      if (action === "logs") {
        const r = await api<string>(`/api/apps/${a.id}/${action}`, { method: "POST" });
        setOut({ title: `${a.name} logs`, text: r });
      } else {
        const [loading, success] = labels[action] ?? [`${action}…`, "Done"];
        await toast.promise(api<string>(`/api/apps/${a.id}/${action}`, { method: "POST" }), { loading, success, error: (e) => (e as Error).message });
      }
    } catch (e) { if (action === "logs") toast.error(`Couldn't load ${a.name} logs`, { description: (e as Error).message }); }
    setBusy(""); load();
  };
  const install = async () => {
    if (!setup) return;
    const a = setup; setSetup(null); setBusy(a.id + "install");
    await toast.promise(api(`/api/apps/${a.id}/install`, { method: "POST", body: JSON.stringify({ options: opts }) }), {
      loading: `Installing ${a.name}…`, success: `${a.name} is running`, error: (e) => `${a.name}: ${(e as Error).message}`,
    }, { description: "Pulling images can take a few minutes." }).catch(() => {});
    setBusy(""); load();
  };

  if (!data) return <div className="faint">Loading apps…</div>;

  return (
    <div className="stack">
      {!data.docker && <div className="card faint">Docker isn&apos;t installed yet. Re-run <span className="mono">deploy/install.sh</span>, or ask the assistant to install it.</div>}
      <div className="seg" style={{ alignSelf: "flex-start" }}>
        {cats.map((c) => <button key={c} data-on={cat === c || undefined} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <Stagger key={cat} className="grid g3" gap={0.03}>
        {shown.map((a) => {
          const I = ICONS[a.id] ?? Box;
          const working = busy.startsWith(a.id);
          return (
            <Item key={a.id} variants={item} className="card app-card" layout>
              <div className="row-gap" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                <span className="app-icon"><I size={18} strokeWidth={1.75} /></span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="strong">{a.name}</div>
                  <div className="faint" style={{ fontSize: 12 }}>{a.category}</div>
                </div>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span key={working ? "w" : a.running ? "r" : a.installed ? "s" : "n"} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}
                    className="badge" data-tone={working ? "accent" : a.running ? "ok" : a.installed ? "warn" : undefined}>
                    {working ? "Working…" : a.running ? "Running" : a.installed ? "Stopped" : "Not installed"}
                  </motion.span>
                </AnimatePresence>
              </div>
              <div className="muted" style={{ marginTop: 10, fontSize: 13, lineHeight: 1.5, flex: 1 }}>{a.about}</div>
              {a.running && (
                <div className="mono faint" style={{ marginTop: 10 }}>
                  {a.web ? `http://${host}:${a.port}` : `${host}:${a.port}`}
                </div>
              )}
              <div className="row-gap" style={{ marginTop: 12 }}>
                {!a.installed && <button className="btn primary" disabled={working || !data.docker}
                  onClick={() => { setOpts(Object.fromEntries(a.options.map((o) => [o.key, o.default]))); setSetup(a); }}>Install</button>}
                {a.installed && a.running && a.web && <a className="btn primary" href={`http://${host}:${a.port}`} target="_blank" rel="noopener"><ExternalLink size={14} /> Open</a>}
                {a.installed && !a.running && <button className="btn primary" disabled={working} onClick={() => run(a, "start")}><Play size={14} /> Start</button>}
                {a.installed && a.running && <button className="btn" disabled={working} onClick={() => run(a, "stop")}><Square size={13} /> Stop</button>}
                {a.installed && <>
                  <button className="btn ghost icon" title="Logs" onClick={() => run(a, "logs")}><ScrollText size={14} /></button>
                  <button className="btn ghost icon" title="Update" disabled={working} onClick={() => run(a, "update")}><RefreshCw size={14} /></button>
                  <DeleteButton className="app-delete" title="Uninstall (keeps data)" onConfirm={() => run(a, "uninstall")} />
                </>}
              </div>
              {a.id === "minecraft" && a.running && (
                <form className="row-gap" style={{ marginTop: 12, flexWrap: "nowrap" }} onSubmit={async (e) => {
                  e.preventDefault(); if (!mcCmd.trim()) return;
                  try { const r = await api<string>("/api/apps/minecraft/command", { method: "POST", body: JSON.stringify({ command: mcCmd }) }); toast.success(`/${mcCmd}`, { description: r.trim() || "Done." }); }
                  catch (er) { toast.error("Command failed", { description: (er as Error).message }); }
                  setMcCmd("");
                }}>
                  <SquareTerminal size={14} color="var(--ss-icon)" />
                  <input className="input" style={{ height: 30 }} placeholder="Console: whitelist add Steve" value={mcCmd} onChange={(e) => setMcCmd(e.target.value)} />
                </form>
              )}
            </Item>
          );
        })}
      </Stagger>
      <div className="faint" style={{ fontSize: 12.5 }}>
        Game servers behind CGNAT: friends on your Tailscale network join at your Tailscale IP. For anyone else, ask the assistant to set up a playit.gg tunnel.
      </div>

      <Modal open={!!setup} onClose={() => setSetup(null)}>
        {setup && (
          <form onSubmit={(e) => { e.preventDefault(); install(); }} style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
            <div className="card-head" style={{ padding: "16px 16px 0" }}><div className="strong" style={{ fontSize: 15 }}>Install {setup.name}</div></div>
            <div style={{ padding: 16, display: "grid", gap: 12, overflow: "auto" }}>
              {setup.options.length === 0 && <div className="muted">No settings needed. It will run on port {setup.port}.</div>}
              {setup.options.map((o) => (
                <label key={o.key} style={{ display: "grid", gap: 6 }}>
                  <span className="muted" style={{ fontSize: 12.5 }}>{o.label}</span>
                  {o.choices.length ? (
                    <div className="seg">{o.choices.map((c) => <button type="button" key={c} data-on={opts[o.key] === c || undefined} onClick={() => setOpts({ ...opts, [o.key]: c })}>{c}</button>)}</div>
                  ) : <input className="input" value={opts[o.key] ?? ""} onChange={(e) => setOpts({ ...opts, [o.key]: e.target.value })} />}
                </label>
              ))}
            </div>
            <div className="row-gap" style={{ padding: "0 16px 16px", justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost" onClick={() => setSetup(null)}>Cancel</button>
              <motion.button whileTap={{ scale: 0.97 }} className="btn primary" type="submit">Install and start</motion.button>
            </div>
          </form>
        )}
      </Modal>
      <Modal open={!!out} onClose={() => setOut(null)}>
        {out && <><div className="card-head" style={{ padding: "12px 16px", margin: 0 }}><div className="card-title">{out.title}</div></div><pre>{out.text || "No output."}</pre></>}
      </Modal>
    </div>
  );
}
