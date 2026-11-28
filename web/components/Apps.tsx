"use client";
import { useEffect, useMemo, useState } from "react";
import {
  Box, Camera, Code2, Download, ExternalLink, Film, FolderSync, Gamepad2, Home as HomeIcon, KeyRound,
  Activity, Play, RefreshCw, ScrollText, Shield, Square, SquareTerminal, Cloud, LayoutGrid, Settings2,
  Network as NetIcon, Plug, Globe, Monitor, Zap,
} from "lucide-react";
import { api } from "./api";
import { toast } from "./ui/toast";
import { DeleteButton } from "./ui/delete-button";
import { Modal, motion, AnimatePresence, Item, item, Stagger } from "./motion";
import { BrandIcon, Chip, CopyChip, GridSkeleton, Tabs, Tooltip } from "./ui/kit";

type Opt = { key: string; label: string; default: string; choices: string[] };
type App = { id: string; name: string; category: string; about: string; port: number; web: boolean; installed: boolean; running: boolean; options: Opt[] };

const FALLBACK: Record<string, typeof Box> = {
  minecraft: Gamepad2, "minecraft-bedrock": Gamepad2, jellyfin: Film, nextcloud: Cloud, immich: Camera,
  vaultwarden: KeyRound, "uptime-kuma": Activity, adguard: Shield, "home-assistant": HomeIcon,
  "code-server": Code2, qbittorrent: Download, syncthing: FolderSync,
};
const CAT_ICON: Record<string, React.ReactNode> = {
  All: <LayoutGrid size={14} />, Games: <Gamepad2 size={14} />, Media: <Film size={14} />, Files: <FolderSync size={14} />,
  Photos: <Camera size={14} />, Security: <KeyRound size={14} />, Monitoring: <Activity size={14} />, Network: <NetIcon size={14} />,
  "Smart home": <HomeIcon size={14} />, Dev: <Code2 size={14} />, Downloads: <Download size={14} />,
};

function AppIcon({ a }: { a: App }) {
  const I = FALLBACK[a.id] ?? Box;
  return <span className="app-icon">{a.id.startsWith("minecraft") || ["jellyfin", "nextcloud", "immich", "vaultwarden", "uptime-kuma", "adguard", "home-assistant", "code-server", "qbittorrent", "syncthing"].includes(a.id)
    ? <BrandIcon name={a.id} size={22} /> : <I size={18} strokeWidth={1.75} />}</span>;
}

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

  /** One click: installs with the defaults. The gear opens the options first. */
  const install = async (a: App, options: Record<string, string> = Object.fromEntries(a.options.map((o) => [o.key, o.default]))) => {
    setSetup(null); setBusy(a.id + "install");
    await toast.promise(api(`/api/apps/${a.id}/install`, { method: "POST", body: JSON.stringify({ options }) }), {
      loading: `Installing ${a.name}…`, success: `${a.name} is running on port ${a.port}`, error: (e) => `${a.name}: ${(e as Error).message}`,
    }, { description: "Pulling images can take a few minutes." }).catch(() => {});
    setBusy(""); load();
  };

  if (!data) return <div className="stack"><div className="tabs" style={{ width: 520, height: 38 }} /><GridSkeleton count={9} /></div>;

  const running = data.apps.filter((a) => a.running).length;

  return (
    <div className="stack">
      {!data.docker && (
        <div className="card row-gap" style={{ padding: "12px 16px" }}>
          <BrandIcon name="docker" size={20} />
          <span className="muted">Docker isn&apos;t installed yet, so apps can&apos;t start.</span>
          <span className="faint">Re-run</span><Chip mono icon={<SquareTerminal size={12} />}>deploy/install.sh</Chip>
          <span className="faint">or ask the assistant.</span>
        </div>
      )}
      <div className="row-gap" style={{ justifyContent: "space-between" }}>
        <Tabs items={cats.map((c) => ({ id: c, label: c, icon: CAT_ICON[c], count: c === "All" ? data.apps.length : undefined }))} value={cat} onChange={setCat} />
        <Chip tone={running ? "ok" : undefined} icon={<Zap size={12} />}>{running} running</Chip>
      </div>
      <AnimatePresence mode="wait">
        <Stagger key={cat} className="grid g3" gap={0.03}>
          {shown.map((a) => {
            const working = busy.startsWith(a.id);
            const addr = a.web ? `http://${host}:${a.port}` : `${host}:${a.port}`;
            return (
              <Item key={a.id} variants={item} className="card app-card">
                <div className="row-gap" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                  <AppIcon a={a} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="strong">{a.name}</div>
                    <div className="faint" style={{ fontSize: 12 }}>{a.category}</div>
                  </div>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span key={working ? "w" : a.running ? "r" : a.installed ? "s" : "n"} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
                      <Chip tone={working ? "accent" : a.running ? "ok" : a.installed ? "warn" : undefined}
                        icon={<span className="dot" data-tone={working ? "run" : a.running ? "ok" : a.installed ? "warn" : undefined} />}>
                        {working ? "Working" : a.running ? "Running" : a.installed ? "Stopped" : "Available"}
                      </Chip>
                    </motion.span>
                  </AnimatePresence>
                </div>
                <div className="muted" style={{ marginTop: 10, fontSize: 13, lineHeight: 1.5, flex: 1 }}>{a.about}</div>
                <div className="app-meta">
                  <Tooltip label={a.web ? "Web interface port" : "Game/client port"}><Chip icon={a.web ? <Globe size={12} /> : <Plug size={12} />}>Port {a.port}</Chip></Tooltip>
                  {a.web && <Tooltip label="Opens in your browser"><Chip icon={<Monitor size={12} />}>Web UI</Chip></Tooltip>}
                  {a.running && <CopyChip value={addr} icon={<Plug size={12} />} />}
                </div>
                <div className="row-gap" style={{ marginTop: 14 }}>
                  {!a.installed && <>
                    <motion.button whileTap={{ scale: 0.97 }} className="btn primary" disabled={working || !data.docker} onClick={() => install(a)}>
                      <Download size={14} /> Install
                    </motion.button>
                    {a.options.length > 0 && (
                      <Tooltip label="Choose options first">
                        <button className="btn ghost icon" disabled={working || !data.docker} aria-label="Install with options"
                          onClick={() => { setOpts(Object.fromEntries(a.options.map((o) => [o.key, o.default]))); setSetup(a); }}><Settings2 size={15} /></button>
                      </Tooltip>
                    )}
                  </>}
                  {a.installed && a.running && a.web && <a className="btn primary" href={addr} target="_blank" rel="noopener"><ExternalLink size={14} /> Open</a>}
                  {a.installed && !a.running && <button className="btn primary" disabled={working} onClick={() => run(a, "start")}><Play size={14} /> Start</button>}
                  {a.installed && a.running && <button className="btn" disabled={working} onClick={() => run(a, "stop")}><Square size={13} /> Stop</button>}
                  {a.installed && <>
                    <Tooltip label="Logs"><button className="btn ghost icon" aria-label="Logs" onClick={() => run(a, "logs")}><ScrollText size={14} /></button></Tooltip>
                    <Tooltip label="Pull the latest image"><button className="btn ghost icon" aria-label="Update" disabled={working} onClick={() => run(a, "update")}><RefreshCw size={14} /></button></Tooltip>
                    <Tooltip label="Uninstall, keeps data"><DeleteButton className="app-delete" onConfirm={() => run(a, "uninstall")} /></Tooltip>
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
      </AnimatePresence>
      <div className="row-gap faint" style={{ fontSize: 12.5 }}>
        <BrandIcon name="minecraft" size={14} /> Game servers behind CGNAT: friends on your
        <Chip icon={<BrandIcon name="tailscale" size={12} mono />}>Tailscale</Chip>
        network join at your Tailscale IP. For anyone else, ask the assistant to set up a playit.gg tunnel.
      </div>

      <Modal open={!!setup} onClose={() => setSetup(null)}>
        {setup && (
          <form onSubmit={(e) => { e.preventDefault(); install(setup, opts); }} style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
            <div className="row-gap" style={{ padding: "18px 18px 0", flexWrap: "nowrap" }}>
              <AppIcon a={setup} />
              <div><div className="strong" style={{ fontSize: 15 }}>Install {setup.name}</div><div className="faint" style={{ fontSize: 12.5 }}>Runs on port {setup.port}. You can change these later by reinstalling.</div></div>
            </div>
            <div style={{ padding: 18, display: "grid", gap: 14, overflow: "auto" }}>
              {setup.options.map((o) => (
                <label key={o.key} style={{ display: "grid", gap: 6 }}>
                  <span className="muted" style={{ fontSize: 12.5 }}>{o.label}</span>
                  {o.choices.length ? (
                    <Tabs size="sm" items={o.choices.map((c) => ({ id: c, label: c }))} value={opts[o.key] ?? o.default} onChange={(c) => setOpts({ ...opts, [o.key]: c })} />
                  ) : <input className="input" value={opts[o.key] ?? ""} onChange={(e) => setOpts({ ...opts, [o.key]: e.target.value })} />}
                </label>
              ))}
            </div>
            <div className="row-gap" style={{ padding: "0 18px 18px", justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost" onClick={() => setSetup(null)}>Cancel</button>
              <motion.button whileTap={{ scale: 0.97 }} className="btn primary" type="submit"><Download size={14} /> Install and start</motion.button>
            </div>
          </form>
        )}
      </Modal>
      <Modal open={!!out} onClose={() => setOut(null)}>
        {out && <><div className="card-head" style={{ padding: "12px 16px", margin: 0 }}><div className="card-title"><ScrollText size={14} /> {out.title}</div></div><pre>{out.text || "No output."}</pre></>}
      </Modal>
    </div>
  );
}
