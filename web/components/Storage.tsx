"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronRight, Download, File, FileArchive, FileAudio, FileCode, FileImage, FileText, FileVideo,
  Folder, FolderPlus, HardDrive, Pencil, Share2, Upload,
} from "lucide-react";
import { api, fmtBytes } from "./api";
import { Ring } from "./Chart";
import { AnimatePresence, motion, ARRIVE } from "./motion";
import { Empty, FolderIllo } from "./Illustrations";
import { toast } from "./ui/toast";
import { DeleteButton } from "./ui/delete-button";

type Item = { name: string; dir: boolean; size: number; modified: string | null };
type Nas = {
  root: string; samba: boolean; lan_ip: string | null; hostname: string | null;
  shares: { name: string; path: string }[];
  devices: { name: string; size: number; type: string; model: string | null; rota: boolean; tran: string | null; children?: { name: string; size: number; mountpoint: string | null }[] }[];
  health: { disk: string; healthy: boolean | null }[];
};

const ext = (n: string) => n.split(".").pop()?.toLowerCase() ?? "";
function FileGlyph({ item }: { item: Item }) {
  const e = ext(item.name);
  const I = item.dir ? Folder
    : ["jpg", "jpeg", "png", "gif", "webp", "heic", "svg"].includes(e) ? FileImage
    : ["mp4", "mkv", "mov", "avi", "webm"].includes(e) ? FileVideo
    : ["mp3", "flac", "wav", "m4a", "ogg"].includes(e) ? FileAudio
    : ["zip", "tar", "gz", "7z", "rar", "xz"].includes(e) ? FileArchive
    : ["js", "ts", "rs", "py", "sh", "json", "yml", "yaml", "toml"].includes(e) ? FileCode
    : ["txt", "md", "pdf", "doc", "docx"].includes(e) ? FileText : File;
  return <span className="file-icon" data-kind={item.dir ? "dir" : "file"}><I size={15} strokeWidth={1.75} /></span>;
}

export default function Storage() {
  const [nas, setNas] = useState<Nas | null>(null);
  const [path, setPath] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback((p = path) => {
    api<{ items: Item[] }>(`/api/files?path=${encodeURIComponent(p)}`)
      .then((r) => { setItems(r.items.filter((i) => i.name !== ".trash")); setErr(""); })
      .catch((e) => setErr(e.message));
  }, [path]);

  useEffect(() => { api<Nas>("/api/nas").then(setNas).catch(() => {}); }, []);
  useEffect(() => { load(path); }, [path, load]);

  const join = (n: string) => (path ? `${path}/${n}` : n);
  const op = async (body: object) => {
    try { await api("/api/files", { method: "POST", body: JSON.stringify(body) }); load(); } catch (e) { toast.error("That didn't work", { description: (e as Error).message }); throw e; }
  };

  const upload = (files: FileList | null) => {
    if (!files?.length) return;
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("file", f, f.name));
    // XHR for upload progress, which fetch can't report.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/files/upload?path=${encodeURIComponent(path)}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress((e.loaded / e.total) * 100);
    xhr.onload = () => { setProgress(null); if (xhr.status >= 300) toast.error("Upload failed", { description: xhr.responseText }); else toast.success(`Uploaded ${files.length} file${files.length === 1 ? "" : "s"}`); load(); };
    xhr.onerror = () => { setProgress(null); toast.error("Upload failed"); };
    setProgress(0);
    xhr.send(fd);
  };

  const crumbs = path ? path.split("/") : [];
  const used = items.filter((i) => !i.dir).reduce((a, b) => a + b.size, 0);
  const disks = nas?.devices?.filter((d) => d.type === "disk") ?? [];

  return (
    <div className="stack">
      <div className="grid g3">
        <div className="card">
          <div className="card-head"><div className="card-title"><Share2 size={14} /> Network shares</div>
            <span className="badge end" data-tone={nas?.samba ? "ok" : "warn"}>{nas?.samba ? "Samba running" : "Samba off"}</span></div>
          {nas?.shares.length ? nas.shares.map((s) => (
            <div key={s.name} style={{ marginBottom: 10 }}>
              <div className="strong">{s.name}</div>
              <div className="mono faint" style={{ marginTop: 2 }}>smb://{nas.lan_ip ?? nas.hostname}/{s.name}</div>
            </div>
          )) : <div className="faint">No shares yet. Run <span className="mono">deploy/nas.sh</span> to share {nas?.root ?? "/srv/nas"} on your network.</div>}
          <div className="sub" style={{ marginTop: 10 }}>Windows: <span className="mono">\\{nas?.lan_ip ?? "server"}\{nas?.shares[0]?.name ?? "nas"}</span></div>
        </div>
        <div className="card" style={{ gridColumn: "span 2" }}>
          <div className="card-head"><div className="card-title"><HardDrive size={14} /> Drives</div></div>
          <div className="grid g2">
            {disks.map((d) => {
              const h = nas?.health.find((x) => x.disk === d.name);
              const mounted = d.children?.filter((c) => c.mountpoint) ?? [];
              return (
                <div key={d.name} className="row-gap" style={{ alignItems: "flex-start", gap: 12, flexWrap: "nowrap" }}>
                  <span className="file-icon" style={{ width: 36, height: 36 }}><HardDrive size={17} strokeWidth={1.75} /></span>
                  <div style={{ minWidth: 0 }}>
                    <div className="strong">{d.model?.trim() || d.name} <span className="faint" style={{ fontWeight: 400 }}>· {fmtBytes(d.size)}</span></div>
                    <div className="sub">/dev/{d.name} · {d.rota ? "HDD" : "SSD"}{d.tran ? ` · ${d.tran.toUpperCase()}` : ""}{mounted.length ? ` · ${mounted.map((m) => m.mountpoint).join(", ")}` : ""}</div>
                    <div style={{ marginTop: 6 }}>
                      <span className="badge" data-tone={h?.healthy === true ? "ok" : h?.healthy === false ? "bad" : undefined}>
                        {h?.healthy === true ? "SMART healthy" : h?.healthy === false ? "SMART failing" : "SMART unknown"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
            {!disks.length && <div className="faint">{nas ? "No drives reported (lsblk unavailable)." : "Reading drives…"}</div>}
          </div>
        </div>
      </div>

      <div className={`card card-flush ${drag ? "drop" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files); }}>
        <div className="card-head" style={{ paddingBottom: 12, borderBottom: "1px solid var(--ss-line)", margin: 0 }}>
          <div className="crumbs">
            <button onClick={() => setPath("")}>NAS</button>
            {crumbs.map((c, k) => (
              <span key={k} style={{ display: "contents" }}>
                <ChevronRight size={13} color="var(--ss-icon-faint)" />
                <button onClick={() => setPath(crumbs.slice(0, k + 1).join("/"))}>{c}</button>
              </span>
            ))}
          </div>
          <div className="end">
            {progress !== null && <span className="row-gap faint"><Ring value={progress} size={22} /> {progress.toFixed(0)}%</span>}
            <button className="btn" onClick={() => { const n = prompt("Folder name"); if (n) op({ op: "mkdir", path: join(n) }); }}><FolderPlus size={14} /> New folder</button>
            <button className="btn primary" onClick={() => input.current?.click()}><Upload size={14} /> Upload</button>
            <input ref={input} type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
          </div>
        </div>
        {err && <div className="err" style={{ padding: "10px 16px" }}>{err}</div>}
        <table>
          <thead><tr><th>Name</th><th className="num">Size</th><th>Modified</th><th style={{ width: 120 }} /></tr></thead>
          <tbody>
            <AnimatePresence initial={false}>{items.map((it, k) => (
              <motion.tr key={path + "/" + it.name} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { duration: 0.35, ease: ARRIVE, delay: Math.min(k, 12) * 0.02 } }} exit={{ opacity: 0, transition: { duration: 0.15 } }}>
                <td>
                  <div className="file-name" onClick={() => it.dir ? setPath(join(it.name)) : (location.href = `/api/files/download?path=${encodeURIComponent(join(it.name))}`)}>
                    <FileGlyph item={it} /><span className="strong">{it.name}</span>
                  </div>
                </td>
                <td className="num faint">{it.dir ? "" : fmtBytes(it.size)}</td>
                <td className="faint">{it.modified ? new Date(it.modified).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : ""}</td>
                <td>
                  <div className="row-actions">
                    {!it.dir && <a className="btn ghost icon" title="Download" href={`/api/files/download?path=${encodeURIComponent(join(it.name))}`}><Download size={14} /></a>}
                    <button className="btn ghost icon" title="Rename" onClick={() => { const n = prompt("Rename to", it.name); if (n && n !== it.name) op({ op: "rename", path: join(it.name), to: join(n) }); }}><Pencil size={14} /></button>
                    <DeleteButton className="row-delete" title="Move to trash" onConfirm={() => op({ op: "trash", path: join(it.name) }).then(() => toast.success(`Moved ${it.name} to trash`, { description: "Restore it from the .trash folder." }))} />
                  </div>
                </td>
              </motion.tr>
            ))}</AnimatePresence>
          </tbody>
        </table>
        {!items.length && !err && <Empty illo={<FolderIllo />} title="This folder is empty">Drop files anywhere on this card, or use Upload.</Empty>}
        <div className="faint" style={{ padding: "10px 16px", borderTop: "1px solid var(--ss-line)", fontSize: 12 }}>
          {items.length} items · {fmtBytes(used)} · deleted files go to <span className="mono">.trash</span>
        </div>
      </div>
    </div>
  );
}
