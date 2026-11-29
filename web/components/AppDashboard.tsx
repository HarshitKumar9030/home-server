"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Download, ExternalLink, Play, RefreshCw, RotateCcw, ScrollText, Server, Square, SquareTerminal, Users } from "lucide-react";
import { api } from "./api";
import { toast } from "./ui/toast";
import { Bone, Chip, CopyChip, Tabs, dialog } from "./ui/kit";

type Service = { id: string; service: string; name: string; image: string; state: string; health: string; cpu: string | null; memory: string | null };
type Details = { services: Service[]; players: { online: number; max: number; names: string[] } | null };
type App = { id: string; name: string; about: string; running: boolean; installed: boolean; web: boolean; port: number };
type View = "overview" | "logs" | "console";
type Action = "start" | "stop" | "restart" | "update";

export default function AppDashboard({ app, icon, host, busy, close, action }: {
  app: App; icon: ReactNode; host: string; busy: boolean; close: () => void;
  action: (action: Action) => Promise<void>;
}) {
  const java = app.id === "minecraft";
  const game = java || app.id === "minecraft-bedrock";
  const [view, setView] = useState<View>("overview");
  const [details, setDetails] = useState<Details>();
  const [error, setError] = useState("");
  const [logs, setLogs] = useState<string>();
  const [logsBusy, setLogsBusy] = useState(false);
  const [logsError, setLogsError] = useState("");
  const [command, setCommand] = useState("");
  const [sending, setSending] = useState(false);
  const [replies, setReplies] = useState<{ command: string; result: string; error?: boolean }[]>([]);
  const addr = app.web ? `http://${host}:${app.port}` : `${host}:${app.port}`;

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const details = await api<Details>(`/api/apps/${app.id}/details`, { signal });
      if (!signal?.aborted) { setDetails(details); setError(""); }
    } catch (error) {
      if (!signal?.aborted) setError((error as Error).message);
    }
  }, [app.id]);

  const readLogs = useCallback(async (signal?: AbortSignal) => {
    setLogsBusy(true);
    try {
      const output = await api<string>(`/api/apps/${app.id}/logs`, { method: "POST", signal });
      if (!signal?.aborted) { setLogs(output); setLogsError(""); }
    } catch (error) {
      if (!signal?.aborted) setLogsError((error as Error).message);
    } finally {
      if (!signal?.aborted) setLogsBusy(false);
    }
  }, [app.id]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      await refresh(controller.signal);
      if (!controller.signal.aborted) timer = setTimeout(poll, 10000);
    }
    if (view === "overview") void poll();
    if (view === "logs") void readLogs(controller.signal);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [refresh, readLogs, view]);

  const run = async (verb: Action) => {
    if ((verb === "stop" || verb === "restart") && game && !await dialog.confirm({
      title: verb === "stop" ? "Stop this Minecraft server?" : "Restart this Minecraft server?",
      body: "Connected players will be disconnected. The server is given time to save the world.",
      confirm: verb === "stop" ? "Stop server" : "Restart server",
    })) return;
    await action(verb);
    if (view === "overview") void refresh();
    if (view === "logs") void readLogs();
  };

  const consoleCommand = async (value: string) => {
    if (!value.trim() || sending || busy || !app.running) return;
    setSending(true);
    try {
      const result = await api<string>(`/api/apps/${app.id}/console`, { method: "POST", body: JSON.stringify({ command: value }) });
      setReplies((history) => [...history.slice(-19), { command: value, result: result.trim() || "Command accepted. Check logs for server output." }]);
      if (value === command) setCommand("");
    } catch (error) {
      setReplies((history) => [...history.slice(-19), { command: value, result: (error as Error).message, error: true }]);
      toast.error("Console command failed");
    } finally {
      setSending(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void consoleCommand(command);
  };

  return (
    <div className="stack">
      <div><button className="btn ghost" onClick={close}><ArrowLeft size={14} /> All apps</button></div>
      <section className="card" aria-labelledby="app-dashboard-title">
        <div className="card-head">
          <div className="row-gap">
            {icon}
            <div>
              <h2 id="app-dashboard-title" className="strong app-dashboard-title">{app.name}</h2>
              <div className="muted">{app.about}</div>
            </div>
          </div>
          <Chip className="end" tone={busy ? "accent" : app.running ? "ok" : "warn"}>{busy ? "Working" : app.running ? "Running" : "Stopped"}</Chip>
        </div>
        <div className="row-gap">
          <CopyChip value={addr} icon={<Server size={12} />} />
          {app.running && app.web && <a className="btn primary" href={addr} target="_blank" rel="noopener"><ExternalLink size={14} /> Open app</a>}
          {app.running
            ? <>
              <button className="btn" disabled={busy} onClick={() => run("stop")}><Square size={13} /> Stop</button>
              <button className="btn" disabled={busy} onClick={() => run("restart")}><RotateCcw size={14} /> Restart</button>
            </>
            : <button className="btn primary" disabled={busy} onClick={() => run("start")}><Play size={14} /> Start</button>}
          <button className="btn" disabled={busy} onClick={() => run("update")}><Download size={14} /> Update</button>
        </div>
      </section>
      <div><Tabs<View> items={[
        { id: "overview", label: "Overview", icon: <Server size={14} /> },
        { id: "logs", label: "Logs", icon: <ScrollText size={14} /> },
        ...(game ? [{ id: "console" as const, label: "Console", icon: <SquareTerminal size={14} /> }] : []),
      ]} value={view} onChange={setView} /></div>
      {view === "overview" && <>
        {java && <section className="card" aria-labelledby="players-title">
          <div className="card-head"><h2 className="card-title" id="players-title"><Users size={14} /> Players online</h2></div>
          {details?.players
            ? <>
              <div className="big">{details.players.online}<small> of {details.players.max} slots</small></div>
              <div className="row-gap" style={{ marginTop: 10 }}>
                {details.players.names.map((name) => <Chip key={name}>{name}</Chip>)}
                {details.players.online === 0 && <span className="faint">Nobody is connected.</span>}
              </div>
            </>
            : <p className="muted">{app.running ? "Waiting for the Minecraft server to respond." : "Start the server to see its players."}</p>}
        </section>}
        <section className="card" aria-labelledby="services-title">
          <div className="card-head"><h2 className="card-title" id="services-title"><Server size={14} /> Services</h2></div>
          {error && <p className="err" role="alert">{error}</p>}
          {!details && !error && <Bone w="40%" />}
          {details && !details.services.length && <p className="muted">No containers have been created for this app.</p>}
          {details && details.services.length > 0 && <div className="app-services">
            <table>
              <thead><tr><th scope="col">Service</th><th scope="col">Status</th><th scope="col">CPU</th><th scope="col">Memory</th></tr></thead>
              <tbody>{details.services.map((service) => <tr key={service.id}>
                <td><div className="strong">{service.service}</div><div className="faint">{service.image}</div></td>
                <td><Chip tone={service.state === "running" ? "ok" : "warn"}>{service.state}</Chip>{service.health && <div className="faint">{service.health}</div>}</td>
                <td>{service.cpu ?? "—"}</td>
                <td>{service.memory ?? "—"}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </section>
      </>}
      {view === "logs" && <section className="card" aria-labelledby="app-logs-title">
        <div className="card-head">
          <h2 className="card-title" id="app-logs-title"><ScrollText size={14} /> Recent logs</h2>
          <button className="btn end" disabled={logsBusy} onClick={() => readLogs()}><RefreshCw size={14} /> Refresh</button>
        </div>
        {logsError && <p className="err" role="alert">{logsError}</p>}
        {logsBusy && logs === undefined && <Bone w="40%" />}
        {logs !== undefined && <pre className="app-console-output app-log" tabIndex={0}>{logs.trim() || "No log output."}</pre>}
      </section>}
      {view === "console" && <section className="card" aria-labelledby="app-console-title">
        <div className="card-head"><h2 className="card-title" id="app-console-title"><SquareTerminal size={14} /> {java ? "Java" : "Bedrock"} console</h2></div>
        <div className="row-gap" style={{ marginBottom: 12 }}>
          <button className="btn" disabled={!app.running || sending || busy} onClick={() => consoleCommand("list")}><Users size={14} /> List players</button>
          {java && <button className="btn" disabled={!app.running || sending || busy} onClick={() => consoleCommand("save-all flush")}>Save world</button>}
          <button className="btn" disabled={!app.running || sending || busy} onClick={() => setCommand(java ? "whitelist add " : "allowlist add ")}>Allow a player</button>
        </div>
        <form className="app-command" onSubmit={submit}>
          <label htmlFor="app-command" className="muted">Command</label>
          <div className="row-gap">
            <input id="app-command" className="input mono" placeholder={java ? "whitelist list" : "allowlist list"} value={command}
              maxLength={200} disabled={!app.running || busy || sending} onChange={(event) => setCommand(event.target.value)} />
            <button className="btn primary" disabled={!app.running || busy || sending || !command.trim()}>{sending ? "Running…" : "Run"}</button>
          </div>
        </form>
        {!app.running && <p className="muted">Start the server to use the console.</p>}
        <div role="log" aria-label="Console output">
          {replies.map((reply, index) => <div className="app-review" key={index}>
            <strong className="mono">/{reply.command}</strong>
            <div className={`app-console-output ${reply.error ? "err" : "muted"}`}>{reply.result}</div>
          </div>)}
        </div>
      </section>}
    </div>
  );
}
