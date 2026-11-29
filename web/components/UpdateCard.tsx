"use client";
// Update an already-running server from the dashboard: shows how far behind GitHub it is and
// runs deploy/update.sh in a separate unit, so the restart at the end doesn't cut it off.
import { useEffect, useRef, useState } from "react";
import { ArrowsClockwise, CheckCircle, GitCommit } from "@phosphor-icons/react";
import { api } from "./api";
import { Bone, Chip } from "./ui/kit";
import { toast } from "./ui/toast";

type U = { current: string; date: string; behind: number; commits: { sha: string; subject: string; when: string }[]; running: boolean; log: string; rebuild?: boolean };

export default function UpdateCard() {
  const [u, setU] = useState<U | null>(null);
  const [starting, setStarting] = useState(false);
  const timer = useRef<number>(0);

  const load = () => api<U>("/api/update").then(setU).catch(() => {});
  useEffect(() => { load(); return () => clearInterval(timer.current); }, []);
  useEffect(() => {
    clearInterval(timer.current);
    // While updating, follow the log; the server restarts at the end, so retry quietly until it's back.
    if (u?.running || starting) timer.current = window.setInterval(() => api<U>("/api/update").then((n) => {
      setU(n);
      if (!n.running && starting) {
        setStarting(false);
        if (n.log.split("\n").at(-1)?.includes(`Done. Running ${n.current}`)) {
          toast.success("Updated", { description: `Now running ${n.current}` });
        } else {
          toast.error("Update did not finish", { description: "Check the update log." });
        }
      }
    }).catch(() => {}), 2500);
  }, [u?.running, starting]);

  const update = async () => {
    setStarting(true);
    try { await api("/api/update", { method: "POST" }); toast.info("Updating…", { description: "Pulling, rebuilding and restarting. The page reconnects by itself." }); }
    catch (e) { setStarting(false); toast.error("Couldn't start the update", { description: (e as Error).message }); }
  };

  const busy = starting || !!u?.running;
  return (
    <div className="card">
      <div className="card-head">
        <div className="card-title"><span className="ico-tile sm" style={{ ["--t" as string]: "var(--ss-accent)" }}><ArrowsClockwise size={14} weight="duotone" /></span> Home Server updates</div>
        {u && <Chip className="end" tone={u.behind || u.rebuild ? "accent" : "ok"} icon={u.behind ? <GitCommit size={12} weight="bold" /> : <CheckCircle size={12} weight="bold" />}>{u.behind ? `${u.behind} new` : u.rebuild ? "Rebuild available" : "Up to date"}</Chip>}
      </div>
      {!u ? <Bone w="40%" /> : (
        <>
          <div className="muted" style={{ fontSize: 13 }}>Running <span className="mono">{u.current || "unknown"}</span>{u.date ? ` · ${u.date}` : ""}. Settings, files, apps and chats are kept.</div>
          {u.commits.length > 0 && (
            <ul className="upd-list">
              {u.commits.map((c) => <li key={c.sha}><span className="mono faint">{c.sha}</span><span>{c.subject}</span><span className="faint">{c.when}</span></li>)}
            </ul>
          )}
          <div className="row-gap" style={{ marginTop: 12 }}>
            <button className="btn primary" disabled={busy || !(u.behind || u.rebuild)} onClick={update}><ArrowsClockwise size={14} weight="bold" className={busy ? "spin" : undefined} /> {busy ? "Updating…" : "Update now"}</button>
            <button className="btn ghost" disabled={busy} onClick={load}>Check again</button>
          </div>
          {(busy || u.log) && <pre className="upd-log">{u.log || "Starting…"}</pre>}
        </>
      )}
    </div>
  );
}
