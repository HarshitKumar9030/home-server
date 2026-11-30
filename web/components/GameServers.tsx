"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ExternalLink, Gamepad2, Play, Plus, RefreshCw, RotateCcw, Server, Square } from "lucide-react";
import { api, fmtBytes } from "./api";
import { Modal } from "./motion";
import { Bone, Chip, CopyChip, Select, dialog } from "./ui/kit";
import { toast } from "./ui/toast";

type Limits = { cpu: number; memory: number; disk: number };
type Game = { id: number; identifier: string; name: string; status: string | null; limits: Limits; address: string | null };
type Connection =
  | { configured: false }
  | { configured: true; panel: string; create_enabled: boolean; client_enabled: boolean; servers: Game[] };
type Named = { id: number; name: string };
type Allocation = { id: number; ip: string; port: number };
type Egg = { images: string[]; variables: { key: string; name: string; default: string; description: string }[] };
type Usage = { state: string; cpu: number; memory_bytes: number; disk_bytes: number };
const BASE = "/api/game-servers";
const DEFAULT_LIMITS = { cpu: 100, memory: 2048, disk: 10240 };

function LimitsFields({ limits, change, allowUnlimited = false }: { limits: Limits; change: (limits: Limits) => void; allowUnlimited?: boolean }) {
  return <div className="game-fields">
    {([["cpu", "CPU (%)"], ["memory", "Memory (MiB)"], ["disk", "Disk (MiB)"]] as const).map(([key, label]) => (
      <label key={key}>{label}<input className="input" type="number" autoFocus={allowUnlimited && key === "cpu"} required step={1} min={allowUnlimited ? 0 : 1} max={2147483647}
        value={allowUnlimited ? limits[key] : limits[key] || ""} onChange={(event) => change({ ...limits, [key]: Number(event.currentTarget.value) })} /></label>
    ))}
  </div>;
}

function useCatalog<T>(query: string | null) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState("");
  useEffect(() => {
    setValue(undefined);
    setError("");
    if (query === null) return;
    const controller = new AbortController();
    api<T>(`${BASE}/catalog${query}`, { signal: controller.signal }).then(setValue)
      .catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [query]);
  return { value, error };
}

function CreateGame({ close, saved, busy, setBusy }: { close: () => void; saved: () => void; busy: boolean; setBusy: (value: boolean) => void }) {
  const catalog = useCatalog<{ nodes: Named[]; nests: Named[] }>("");
  const [name, setName] = useState("");
  const [node, setNode] = useState("");
  const [nest, setNest] = useState("");
  const [egg, setEgg] = useState("");
  const [allocation, setAllocation] = useState("");
  const [image, setImage] = useState("");
  const [environment, setEnvironment] = useState<Record<string, string>>({});
  const [limits, setLimits] = useState(DEFAULT_LIMITS);
  const [failure, setFailure] = useState("");
  const allocations = useCatalog<{ allocations: Allocation[] }>(node ? `?node=${node}` : null);
  const eggs = useCatalog<{ eggs: Named[] }>(nest ? `?nest=${nest}` : null);
  const spec = useCatalog<Egg>(egg && nest ? `?nest=${nest}&egg=${egg}` : null);
  const imageChoice = image || spec.value?.images[0] || "";
  const error = failure || catalog.error || allocations.error || eggs.error || spec.error;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !imageChoice || !allocation) return;
    setBusy(true);
    setFailure("");
    try {
      await api(BASE, { method: "POST", body: JSON.stringify({ name, nest: Number(nest), egg: Number(egg),
        allocation: Number(allocation), image: imageChoice, environment, limits }) });
      toast.success("Server created", { description: "Pterodactyl is installing the server." });
      saved();
    } catch (error) { setFailure((error as Error).message); }
    finally { setBusy(false); }
  };
  return <form className="game-dialog stack" onSubmit={submit} role="dialog" aria-modal="true" aria-label="Create game server">
    <h2>Create game server</h2>
    {!catalog.value && !catalog.error && <Bone w="45%" />}
    {catalog.value && <>
      <label>Server name<input autoFocus className="input" value={name} required maxLength={64} onChange={(e) => setName(e.target.value)} /></label>
      <div className="game-fields">
        <div className="game-select"><label htmlFor="game-node">Node</label>
          <Select id="game-node" value={node} placeholder={"Choose a node"}
            options={(catalog.value.nodes).map((item) => ({ value: String(item.id), label: item.name }))}
            onChange={(value) => { setNode(value); setAllocation(""); }} />
        </div>
        <div className="game-select"><label htmlFor="game-nest">Game group</label>
          <Select id="game-nest" value={nest} placeholder={"Choose a group"}
            options={(catalog.value.nests).map((item) => ({ value: String(item.id), label: item.name }))}
            onChange={(value) => { setNest(value); setEgg(""); setImage(""); setEnvironment({}); }} />
        </div>
        <div className="game-select"><label htmlFor="game-egg">Game template</label>
          <Select id="game-egg" value={egg} placeholder={"Choose a template"}
            options={(eggs.value?.eggs ?? []).map((item) => ({ value: String(item.id), label: item.name }))}
            onChange={(value) => { setEgg(value); setImage(""); setEnvironment({}); }} />
        </div>
      </div>
      <div className="game-select"><label htmlFor="game-allocation">Join address</label>
          <Select id="game-allocation" value={allocation} placeholder={allocations.value?.allocations.length === 0 ? "No free allocations on this node" : "Choose an IP and port"}
            options={(allocations.value?.allocations ?? []).map((item) => ({ value: String(item.id), label: `${item.ip}:${item.port}` }))}
            onChange={(value) => { setAllocation(value); }} />
        </div>
      <LimitsFields limits={limits} change={setLimits} />
      {spec.value && <>
        <div className="game-select"><label htmlFor="game-imageChoice">Container image</label>
          <Select id="game-imageChoice" value={imageChoice} placeholder={"Choose an image"}
            options={spec.value.images.map((item) => ({ value: item, label: item }))}
            onChange={(value) => { setImage(value); }} />
        </div>
        {!!spec.value.variables.length && <details className="game-options"><summary>Game settings</summary>
          <div className="game-fields">{spec.value.variables.map((variable) => (
            <label key={variable.key} title={variable.description}>{variable.name}
              <input className="input" type={/password|token|secret|api.?key/i.test(variable.key) ? "password" : "text"}
                value={environment[variable.key] ?? variable.default ?? ""} onChange={(event) => setEnvironment({ ...environment, [variable.key]: event.target.value })} />
            </label>
          ))}</div>
        </details>}
      </>}
    </>}
    {error && <p className="err" role="alert">{error}</p>}
    <div className="row-gap game-actions">
      <button type="button" className="btn ghost" disabled={busy} onClick={close}>Cancel</button>
      <button type="submit" className="btn primary" disabled={busy || !allocation || !imageChoice}>{busy ? "Creating…" : "Create server"}</button>
    </div>
  </form>;
}

function ServerCard({ server, panel, clientEnabled, reload }: { server: Game; panel: string; clientEnabled: boolean; reload: () => void }) {
  const [usage, setUsage] = useState<Usage>();
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [command, setCommand] = useState("");
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const [limits, setLimits] = useState(server.limits);
  const [limitError, setLimitError] = useState("");
  const prefix = `${BASE}/${server.id}`;
  useEffect(() => {
    if (!editing) return;
    return () => editButton.current?.focus();
  }, [editing]);

  const readUsage = useCallback(async (signal?: AbortSignal) => {
    try { const value = await api<Usage>(`${prefix}/resources`, { signal }); if (!signal?.aborted) { setUsage(value); setError(""); } }
    catch (error) { if (!signal?.aborted) setError((error as Error).message); }
  }, [prefix]);

  useEffect(() => {
    if (!expanded || !clientEnabled) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await readUsage(controller.signal);
      if (!controller.signal.aborted) timer = setTimeout(poll, 8000);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [expanded, clientEnabled, readUsage]);

  const perform = async (path: string, body: object, message: string) => {
    setBusy(true);
    try { await api(`${prefix}/${path}`, { method: "POST", body: JSON.stringify(body) }); toast.success(message); return true; }
    catch (error) { toast.error((error as Error).message); return false; }
    finally { setBusy(false); }
  };

  return <article className="card game-server-card">
    <div className="card-head"><h3 className="card-title"><Server size={15} /> {server.name}</h3>
      {(usage?.state || server.status) && <Chip className="end" tone={usage?.state === "running" ? "ok" : undefined}>{usage?.state ?? server.status}</Chip>}
    </div>
    {server.address && <CopyChip value={server.address} />}
    <div className="game-resource-grid">
      <div><span>CPU limit</span><strong>{server.limits.cpu ? `${server.limits.cpu}%` : "Unlimited"}</strong></div>
      <div><span>Memory limit</span><strong>{server.limits.memory ? `${server.limits.memory} MiB` : "Unlimited"}</strong></div>
      <div><span>Disk limit</span><strong>{server.limits.disk ? `${server.limits.disk} MiB` : "Unlimited"}</strong></div>
    </div>
    <div className="row-gap">
      {server.identifier && <a className="btn" href={new URL(`server/${encodeURIComponent(server.identifier)}`, panel).href} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open in Panel</a>}
      <button ref={editButton} className="btn" disabled={busy} onClick={() => { setLimits(server.limits); setLimitError(""); setEditing(true); }}>Edit limits</button>
      <button className="btn ghost" disabled={busy} onClick={async () => {
        if (!await dialog.confirm({ title: `Delete ${server.name}?`, body: "This permanently deletes the server and its files.", confirm: "Delete server", danger: true })) return;
        setBusy(true);
        try {
          await api(prefix, { method: "DELETE" });
          toast.success("Server deleted");
          reload();
        } catch (error) { toast.error((error as Error).message); }
        finally { setBusy(false); }
      }}>Delete server</button>
      {clientEnabled && <button className="btn ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Hide controls" : "Server controls"}</button>}
    </div>
    {expanded && <div className="game-live stack">
      {usage && <p className="muted">CPU {usage.cpu.toFixed(1)}% · Memory {fmtBytes(usage.memory_bytes)} · Disk {fmtBytes(usage.disk_bytes)}</p>}
      {error && <p role="alert" className="err">{error}</p>}
      <div className="row-gap">
        {([["start", "Start", Play], ["stop", "Stop", Square], ["restart", "Restart", RotateCcw]] as const).map(([signal, label, Icon]) =>
          <button className="btn" key={signal} disabled={busy} onClick={async () => {
            if (signal !== "start" && !await dialog.confirm({ title: `${label} ${server.name}?`, body: "Connected players will be disconnected.", confirm: label })) return;
            if (await perform("power", { signal }, `${label} requested`)) void readUsage();
          }}><Icon size={14} /> {label}</button>)}
      </div>
      <form className="game-command" onSubmit={async (event) => {
        event.preventDefault();
        if (await perform("command", { command }, "Command sent. View its output in the Panel console.")) setCommand("");
      }}>
        <label htmlFor={`game-command-${server.id}`}>Console command</label>
        <div className="row-gap"><input id={`game-command-${server.id}`} className="input mono" value={command}
          onChange={(event) => setCommand(event.target.value)} maxLength={1024} />
          <button className="btn primary" disabled={busy || !command.trim()}>Send</button></div>
      </form>
    </div>}
    <Modal open={editing} onClose={() => { if (!busy) setEditing(false); }}>
      {editing && <form className="game-dialog stack" role="dialog" aria-modal="true" aria-label={`Edit limits for ${server.name}`} onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true); setLimitError("");
        try { await api(`${prefix}/limits`, { method: "POST", body: JSON.stringify(limits) }); toast.success("Resource limits updated"); setEditing(false); reload(); }
        catch (error) { setLimitError((error as Error).message); }
        finally { setBusy(false); }
      }}>
        <h2>Edit resource limits</h2>
        <p className="muted">Use 0 for an unlimited resource.</p>
        <LimitsFields limits={limits} change={setLimits} allowUnlimited />
        {limitError && <p role="alert" className="err">{limitError}</p>}
        <div className="row-gap game-actions"><button type="button" className="btn ghost" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save limits"}</button></div>
      </form>}
    </Modal>
  </article>;
}

export default function GameServers() {
  const [data, setData] = useState<Connection>();
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setBusy(true);
    api<Connection>(BASE).then((data) => { setData(data); setError(""); })
      .catch((error: Error) => setError(error.message)).finally(() => setBusy(false));
  }, []);
  useEffect(load, [load]);
  return <div className="stack">
    <div className="card">
      <div className="card-head"><h2 className="card-title"><Gamepad2 size={16} /> Pterodactyl</h2></div>
      {error && <p className="err" role="alert">{error}</p>}
      {!data && !error && <Bone w="38%" />}
      {data?.configured === false && <p className="muted">Connect your Panel and a Wings node to create and manage game servers. <a href="https://github.com/HarshitKumar9030/home-server#pterodactyl-game-servers" target="_blank" rel="noreferrer">Setup guide</a></p>}
      {data?.configured && !data.create_enabled && <p className="muted">Set a default Pterodactyl owner to create servers here.</p>}
      {data?.configured && !data.client_enabled && <p className="muted">Add a Client API key to use server controls here.</p>}
      <div className="row-gap">
        {data?.configured && data.create_enabled && <button className="btn primary" onClick={() => setCreating(true)}><Plus size={15} /> Create server</button>}
        {data?.configured && <a className="btn" href={data.panel} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open Panel</a>}
        {(data?.configured || error) && <button className="btn ghost" disabled={busy} onClick={load}><RefreshCw size={14} /> Refresh</button>}
      </div>
    </div>
    {data?.configured && (data.servers.length ? <div className="grid g2">{data.servers.map((server) =>
      <ServerCard key={server.id} server={server} panel={data.panel} clientEnabled={data.client_enabled} reload={load} />)}</div>
      : <div className="card muted">No game servers yet.</div>)}
    <Modal open={creating} onClose={() => { if (!provisioning) setCreating(false); }}>
      {creating && <CreateGame busy={provisioning} setBusy={setProvisioning} close={() => setCreating(false)} saved={() => { setCreating(false); load(); }} />}
    </Modal>
  </div>;
}
