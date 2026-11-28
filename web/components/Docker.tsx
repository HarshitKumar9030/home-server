"use client";
import { useEffect, useState } from "react";
import { Boxes, Play, RotateCw, ScrollText, Square, X } from "lucide-react";
import { api } from "./api";

type C = { id: string; name: string; image: string; state: string; status: string; ports: string; cpu: string | null; mem: string | null };

export default function Docker() {
  const [data, setData] = useState<{ installed: boolean; containers: C[] } | null>(null);
  const [logs, setLogs] = useState<{ name: string; text: string } | null>(null);
  const [busy, setBusy] = useState("");

  const load = () => api<{ installed: boolean; containers: C[] }>("/api/docker").then(setData).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);

  const act = async (c: C, a: string) => {
    setBusy(c.id);
    try { await api(`/api/docker/${c.id}/${a}`, { method: "POST" }); } catch (e) { alert((e as Error).message); }
    setBusy(""); load();
  };

  if (!data) return <div className="faint">Loading containers…</div>;
  if (!data.installed) return (
    <div className="card empty-note">
      <Boxes size={22} color="var(--ss-icon)" />
      <div className="strong" style={{ marginTop: 8 }}>Docker isn&apos;t installed</div>
      <div style={{ marginTop: 4 }}>Ask the assistant: &ldquo;Install Docker and add me to the docker group&rdquo;.</div>
    </div>
  );

  const running = data.containers.filter((c) => c.state === "running").length;

  return (
    <>
      <div className="card card-flush">
        <div className="card-head" style={{ paddingBottom: 12 }}>
          <div className="card-title"><Boxes size={14} /> {running} of {data.containers.length} running</div>
        </div>
        <table>
          <thead><tr><th>Container</th><th>State</th><th>Ports</th><th className="num">CPU</th><th className="num">Memory</th><th /></tr></thead>
          <tbody>
            {data.containers.map((c) => (
              <tr key={c.id}>
                <td><div className="strong">{c.name}</div><div className="mono faint">{c.image}</div></td>
                <td><span className="badge" data-tone={c.state === "running" ? "ok" : c.state === "exited" ? undefined : "warn"}><span className="dot" data-tone={c.state === "running" ? "ok" : undefined} />{c.status}</span></td>
                <td className="mono faint" style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.ports || "none"}</td>
                <td className="num">{c.cpu ?? "-"}</td>
                <td className="num faint">{c.mem?.split(" / ")[0] ?? "-"}</td>
                <td className="num" style={{ whiteSpace: "nowrap" }}>
                  <button className="btn ghost icon" title="Logs" onClick={() => api<string>(`/api/docker/${c.id}/logs`).then((t) => setLogs({ name: c.name, text: t }))}><ScrollText size={14} /></button>
                  {c.state === "running" ? <>
                    <button className="btn ghost icon" disabled={busy === c.id} title="Restart" onClick={() => act(c, "restart")}><RotateCw size={14} /></button>
                    <button className="btn ghost icon" disabled={busy === c.id} title="Stop" onClick={() => act(c, "stop")}><Square size={14} /></button>
                  </> : <button className="btn ghost icon" disabled={busy === c.id} title="Start" onClick={() => act(c, "start")}><Play size={14} /></button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.containers.length && <div className="empty-note">No containers yet. Ask the assistant to set up Jellyfin, Immich or Nextcloud.</div>}
      </div>
      {logs && (
        <div className="modal-back" onClick={() => setLogs(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="card-head" style={{ padding: "12px 16px", margin: 0 }}>
              <div className="card-title"><ScrollText size={14} /> {logs.name}</div>
              <button className="btn ghost icon end" onClick={() => setLogs(null)}><X size={14} /></button>
            </div>
            <pre>{logs.text || "No output."}</pre>
          </div>
        </div>
      )}
    </>
  );
}
