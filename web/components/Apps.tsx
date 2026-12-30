"use client";
// Apps: what you already have comes first and is one click away; everything else is a quiet list below.
import { useMemo, useState } from "react";
import {
  Activity, Box, Camera, Cloud, Code2, Download, ExternalLink, Film, FolderSync, Gamepad2, Home as HomeIcon, KeyRound,
  Play, Settings2, Shield, SquareTerminal,
} from "lucide-react";
import { api } from "./api";
import AppDashboard from "./AppDashboard";
import { toast } from "./ui/toast";
import { DeleteButton } from "./ui/delete-button";
import { Modal } from "./motion";
import { Bone, BrandIcon, Chip, CopyChip, Orb, Tabs, Tooltip } from "./ui/kit";
import { LoadFailed, useLoad, useServer } from "./server";

type Opt = { key: string; label: string; default: string; choices: string[] };
type App = { id: string; name: string; category: string; about: string; port: number; web: boolean; installed: boolean; running: boolean; options: Opt[] };

const FALLBACK: Record<string, typeof Box> = {
  minecraft: Gamepad2, "minecraft-bedrock": Gamepad2, jellyfin: Film, nextcloud: Cloud, immich: Camera,
  vaultwarden: KeyRound, "uptime-kuma": Activity, adguard: Shield, "home-assistant": HomeIcon,
  "code-server": Code2, qbittorrent: Download, syncthing: FolderSync,
};
function AppIcon({ a }: { a: App }) {
  const I = FALLBACK[a.id] ?? Box;
  return <span className="app-icon">{a.id.startsWith("minecraft") || ["jellyfin", "nextcloud", "immich", "vaultwarden", "uptime-kuma", "adguard", "home-assistant", "code-server", "qbittorrent", "syncthing"].includes(a.id)
    ? <BrandIcon name={a.id} size={22} /> : <I size={18} strokeWidth={1.75} />}</span>;
}

export default function Apps() {
  const { data, error, reload } = useLoad<{ apps: App[]; lan_ip: string | null; tailscale_ip?: string | null; docker: boolean }>("/api/apps", 6000);
  const { refresh } = useServer();
  const [cat, setCat] = useState("All");
  const [setup, setSetup] = useState<App | null>(null);
  const [opts, setOpts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [managed, setManaged] = useState<string | null>(null);

  const load = async () => { await reload(); refresh(); };

  const cats = useMemo(() => ["All", ...Array.from(new Set(data?.apps.filter((a) => !a.installed).map((a) => a.category) ?? []))], [data]);
  const host = data?.lan_ip ?? (typeof location !== "undefined" ? location.hostname : "server");

  const run = async (a: App, action: string) => {
    setBusy(`${a.id}/${action}`);
    const labels: Record<string, [string, string]> = {
      restart: [`Restarting ${a.name}…`, `${a.name} restarted`],
      start: [`Starting ${a.name}…`, `${a.name} is running`], stop: [`Stopping ${a.name}…`, `${a.name} stopped`],
      update: [`Updating ${a.name}…`, `${a.name} is up to date`], uninstall: [`Removing ${a.name}…`, `${a.name} removed, data kept`],
    };
    const [loading, success] = labels[action] ?? [`${action}…`, "Done"];
    try {
      await toast.promise(api<string>(`/api/apps/${a.id}/${action}`, { method: "POST" }), {
        loading, success, error: (error) => (error as Error).message,
      });
    } catch {
      // The toast shows the API error.
    } finally {
      setBusy("");
      await load();
    }
  };

  /** One click: installs with the defaults. The gear opens the options first. */
  const install = async (a: App, options: Record<string, string> = Object.fromEntries(a.options.map((o) => [o.key, o.default]))) => {
    setSetup(null); setBusy(`${a.id}/install`);
    await toast.promise(api(`/api/apps/${a.id}/install`, { method: "POST", body: JSON.stringify({ options }) }), {
      loading: `Installing ${a.name}…`, success: `${a.name} container started`, error: (e) => `${a.name}: ${(e as Error).message}`,
    }, { description: "Pulling images can take a few minutes." }).catch(() => {});
    setBusy(""); load();
  };

  if (!data) return error ? <LoadFailed what="apps" error={error} retry={reload} /> : (
    <div aria-busy="true"><Bone w={110} h={15} style={{ margin: "8px 0 18px" }} />
      <div className="app-shelf">{[0, 1, 2].map((i) => <div key={i} className="app-live"><div className="app-live-head"><Bone w={40} h={40} r={12} /><Bone w="45%" /></div><Bone w={150} h={34} r={10} /></div>)}</div>
    </div>
  );

  const selected = data.apps.find((app) => app.id === managed && app.installed);
  if (selected) return <AppDashboard key={selected.id} app={selected} icon={<AppIcon a={selected} />}
    host={host} lanHost={data.lan_ip} tailscaleHost={data.tailscale_ip} busy={!!busy} close={() => setManaged(null)} action={(verb) => run(selected, verb)} />;

  const mine = data.apps.filter((a) => a.installed || busy === `${a.id}/install`).sort((a, b) => Number(b.running) - Number(a.running));
  const category = cats.includes(cat) ? cat : "All";
  const offers = data.apps.filter((a) => !mine.includes(a) && (category === "All" || a.category === category));
  const choose = (a: App) => { setOpts(Object.fromEntries(a.options.map((o) => [o.key, o.default]))); setSetup(a); };

  return (
    <div className="stack-lg">
      {!data.docker && (
        <div className="notice" role="status">
          <BrandIcon name="docker" size={20} />
          <span>Apps need Docker, which isn&apos;t installed. Run <Chip mono icon={<SquareTerminal size={12} />}>deploy/install.sh</Chip> again, or ask the assistant.</span>
        </div>
      )}

      {mine.length > 0 && <section aria-labelledby="your-apps">
        <h2 className="section-title" id="your-apps">Your apps</h2>
        <div className="app-shelf">
          {mine.map((a) => {
            const verb = busy.startsWith(`${a.id}/`) ? busy.split("/")[1] : "";
            const addr = `${a.web ? "http://" : ""}${host}:${a.port}`;
            const status = verb ? { install: "Installing. This can take a few minutes.", start: "Starting", stop: "Stopping", restart: "Restarting", update: "Updating", uninstall: "Removing" }[verb] : a.running ? "Running" : "Stopped";
            return (
              <article key={a.id} className="app-live" data-on={a.running || undefined}>
                <div className="app-live-head">
                  <AppIcon a={a} />
                  <div className="row-text"><b>{a.name}</b><span className="state" role="status">{verb ? <Orb /> : <i className="dot" data-tone={a.running ? "ok" : undefined} />}{status}</span></div>
                </div>
                <div className="app-live-actions">
                  {a.installed && <>
                    {a.running && a.web && <a className="btn primary" href={addr} target="_blank" rel="noopener"><ExternalLink size={14} /> Open</a>}
                    {a.running && !a.web && <CopyChip value={addr} />}
                    {!a.running && <button className="btn primary" disabled={!!verb} onClick={() => run(a, "start")}><Play size={14} /> Start</button>}
                    {a.running && a.web && <button className="btn" disabled={!!verb} onClick={() => run(a, "stop")}>Stop</button>}
                    <button className="btn" onClick={() => setManaged(a.id)}>Manage</button>
                    <Tooltip label="Uninstall, keeps data"><DeleteButton className="app-delete" onConfirm={() => run(a, "uninstall")} /></Tooltip>
                  </>}
                </div>
              </article>
            );
          })}
        </div>
      </section>}

      {(offers.length > 0 || category !== "All") && <section aria-labelledby="more-apps">
        <h2 className="section-title" id="more-apps">{mine.length ? "Add another" : "Pick your first app"}</h2>
        {cats.length > 3 && <div className="toolbar"><Tabs size="sm" items={cats.map((c) => ({ id: c, label: c }))} value={category} onChange={setCat} /></div>}
        <div className="app-find">
          {offers.map((a) => (
            <div key={a.id} className="app-offer">
              <AppIcon a={a} />
              <div className="row-text"><b>{a.name}</b><span>{a.about}</span><small>{a.category} · {a.web ? "opens in the browser" : "game server"} · port {a.port}</small></div>
              <div className="row-end">
                {a.options.length > 0 && a.id !== "code-server" && <Tooltip label="Choose options first"><button className="btn ghost icon" disabled={!data.docker || !!busy} aria-label={`Install ${a.name} with options`} onClick={() => choose(a)}><Settings2 size={15} /></button></Tooltip>}
                <button className="btn" aria-label={`Install ${a.name}`} disabled={!data.docker || !!busy} onClick={() => { if (a.id === "code-server") choose(a); else void install(a); }}>Install</button>
              </div>
            </div>
          ))}
        </div>
      </section>}

      <p className="faint" style={{ margin: 0, fontSize: 13, maxWidth: "70ch" }}>Friends on your Tailscale network can join game servers at your Tailscale address. For anyone else, ask the assistant to set up a playit.gg tunnel.</p>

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
                  ) : <input className="input" type={o.key === "PASSWORD" ? "password" : "text"} required={o.key === "PASSWORD"} minLength={o.key === "PASSWORD" ? 10 : undefined} autoComplete={o.key === "PASSWORD" ? "new-password" : undefined} value={opts[o.key] ?? ""} onChange={(e) => setOpts({ ...opts, [o.key]: e.target.value })} />}
                </label>
              ))}
            </div>
            <div className="row-gap" style={{ padding: "0 18px 18px", justifyContent: "flex-end" }}>
              <button type="button" className="btn ghost" onClick={() => setSetup(null)}>Cancel</button>
              <button className="btn primary" type="submit"><Download size={14} /> Install and start</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
