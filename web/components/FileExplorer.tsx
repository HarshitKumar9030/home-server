"use client";
// NAS file explorer: breadcrumb path, search, sort, list or grid view, type-coloured icons,
// drag a file anywhere on it to upload, inline actions on hover, and a trash that's recoverable.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownAZ, ArrowLeft, CalendarClock, ChevronRight, Download, File, FileArchive, FileAudio, FileCode,
  FileImage, FileText, FileVideo, Folder, FolderPlus, HardDrive, LayoutGrid, List, Pencil, Ruler, Search, Upload, X,
} from "lucide-react";
import { api, fmtBytes } from "./api";
import { FileAudioPlayer, FileImageViewer, FilePlayer } from "./FileMedia";
import { AnimatePresence, motion, ARRIVE, Modal } from "./motion";
import { Folder as FolderArt } from "./ui/folder";
import { Dropzone } from "./ui/dropzone";
import { dialog, Select, Tabs, Tooltip, Bone } from "./ui/kit";
import { toast } from "./ui/toast";
import { DeleteButton } from "./ui/delete-button";

export type Item = { name: string; dir: boolean; size: number; modified: string | null };
type Sort = "name" | "modified" | "size";

const ext = (n: string) => (n.includes(".") ? n.split(".").pop()!.toLowerCase() : "");
const KINDS: [RegExp, string, typeof File, string][] = [
  [/^(jpe?g|png|gif|webp|heic|svg|avif|bmp)$/, "image", FileImage, "#14b8a6"],
  [/^(mp4|mkv|mov|avi|webm|m4v)$/, "video", FileVideo, "#8b5cf6"],
  [/^(mp3|flac|wav|m4a|ogg|aac)$/, "audio", FileAudio, "#f59e0b"],
  [/^(zip|tar|gz|7z|rar|xz|bz2|iso)$/, "archive", FileArchive, "#a16207"],
  [/^(js|ts|tsx|rs|py|sh|json|ya?ml|toml|go|c|cpp|html|css)$/, "code", FileCode, "#0ea5e9"],
  [/^(txt|md|pdf|docx?|xlsx?|pptx?|odt|csv)$/, "doc", FileText, "#ef4444"],
];
function previewKind(name: string) {
  const suffix = ext(name);
  if (/^(jpg|jpeg|png|gif|webp|avif|bmp)$/.test(suffix)) return "image";
  if (/^(mp3|m4a|wav|ogg|opus|flac)$/.test(suffix)) return "audio";
  if (/^(mp4|m4v|webm|ogv)$/.test(suffix)) return "video";
}
function kindOf(it: Item) {
  if (it.dir) return { label: "Folder", Icon: Folder, color: "var(--ss-accent)" };
  const e = ext(it.name);
  const k = KINDS.find(([re]) => re.test(e));
  return k ? { label: e.toUpperCase(), Icon: k[2], color: k[3] } : { label: e ? e.toUpperCase() : "File", Icon: File, color: "var(--ss-icon)" };
}
function Glyph({ it, size = 30 }: { it: Item; size?: number }) {
  const k = kindOf(it);
  return (
    <span className="fx-glyph" style={{ width: size, height: size, ["--k" as string]: k.color }}>
      <k.Icon size={Math.round(size * 0.52)} strokeWidth={1.75} />
    </span>
  );
}
const when = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
};

export default function FileExplorer({ folderColor }: { folderColor: "black" | "white" | "pink" }) {
  const [preview, setPreview] = useState<{ name: string; path: string; kind: "image" | "audio" | "video" }>();
  const previewTrigger = useRef<HTMLElement | null>(null);
  const previewClose = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!preview) return;
    previewClose.current?.focus();
    const trigger = previewTrigger.current;
    return () => trigger?.focus();
  }, [preview]);
  const [previewError, setPreviewError] = useState(false);
  const [path, setPath] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [view, setView] = useState<"list" | "grid">("list");
  const [showDrop, setShowDrop] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => { try { const v = localStorage.getItem("hs-fx-view"); if (v === "grid" || v === "list") setView(v); } catch {} }, []);
  useEffect(() => { try { localStorage.setItem("hs-fx-view", view); } catch {} }, [view]);

  const load = useCallback((p = path) => {
    api<{ items: Item[] }>(`/api/files?path=${encodeURIComponent(p)}`)
      .then((r) => { setItems(r.items.filter((i) => i.name !== ".trash")); setErr(""); setLoaded(true); })
      .catch((e) => { setErr(e.message); setLoaded(true); });
  }, [path]);
  useEffect(() => { setLoaded(false); setQ(""); load(path); }, [path, load]);

  const join = (n: string) => (path ? `${path}/${n}` : n);
  const open = (item: Item) => {
    const file = join(item.name);
    if (item.dir) { setPath(file); return; }
    const kind = previewKind(item.name);
    if (kind) {
      previewTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setPreviewError(false);
      setPreview({ name: item.name, path: encodeURIComponent(file), kind });
    } else {
      location.href = `/api/files/download?path=${encodeURIComponent(file)}`;
    }
  };


  const op = async (body: object) => {
    try { await api("/api/files", { method: "POST", body: JSON.stringify(body) }); load(); }
    catch (e) { toast.error("That didn't work", { description: (e as Error).message }); throw e; }
  };
  const noSlash = (v: string) => (/[\\/]/.test(v) ? "Slashes aren't allowed" : null);
  const newFolder = async () => {
    const n = await dialog.prompt({ title: "New folder", label: "Name", placeholder: "Holiday photos", confirm: "Create", icon: <FolderPlus size={18} />, validate: noSlash });
    if (n) op({ op: "mkdir", path: join(n) }).then(() => toast.success(`Created ${n}`)).catch(() => {});
  };
  const rename = async (it: Item) => {
    const n = await dialog.prompt({ title: `Rename ${it.dir ? "folder" : "file"}`, label: "New name", value: it.name, confirm: "Rename", icon: <Pencil size={18} />, validate: noSlash });
    if (n && n !== it.name) op({ op: "rename", path: join(it.name), to: join(n) }).then(() => toast.success(`Renamed to ${n}`)).catch(() => {});
  };
  const trash = (it: Item) => op({ op: "trash", path: join(it.name) }).then(() => toast.success(`Moved ${it.name} to trash`, { description: "Restore it from the .trash folder." })).catch(() => {});

  const shown = useMemo(() => {
    const f = q ? items.filter((i) => i.name.toLowerCase().includes(q.toLowerCase())) : items;
    const by = (a: Item, b: Item) => sort === "size" ? b.size - a.size : sort === "modified" ? (b.modified ?? "").localeCompare(a.modified ?? "") : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    return [...f].sort((a, b) => (a.dir === b.dir ? by(a, b) : a.dir ? -1 : 1));
  }, [items, q, sort]);

  const crumbs = path ? path.split("/") : [];
  const files = items.filter((i) => !i.dir);
  const used = files.reduce((a, b) => a + b.size, 0);

  return (
    <div className="card card-flush fx" data-over={dragOver || undefined}
      onDragEnter={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragOver(true); setShowDrop(true); } }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false); }}
      onDrop={() => setDragOver(false)}>
      {/* Toolbar: where you are, then what you can do */}
      <div className="fx-bar">
        <div className="fx-path">
          <Tooltip label="Up one folder">
            <button className="btn ghost icon" aria-label="Up one folder" disabled={!path} onClick={() => setPath(crumbs.slice(0, -1).join("/"))}><ArrowLeft size={15} /></button>
          </Tooltip>
          <nav className="crumbs" aria-label="Path">
            <button onClick={() => setPath("")}><HardDrive size={13} /> NAS</button>
            {crumbs.map((c, k) => (
              <span key={k} style={{ display: "contents" }}>
                <ChevronRight size={13} color="var(--ss-icon-faint)" />
                <button onClick={() => setPath(crumbs.slice(0, k + 1).join("/"))}>{c}</button>
              </span>
            ))}
          </nav>
        </div>
        <div className="fx-actions">
          <label className="fx-search">
            <Search size={14} />
            <input placeholder="Search this folder" value={q} onChange={(e) => setQ(e.target.value)} />
            {q && <button aria-label="Clear search" onClick={() => setQ("")}><X size={13} /></button>}
          </label>
          <Select width={150} className="fx-sort" value={sort} onChange={setSort} options={[
            { value: "name", label: "Name", icon: <ArrowDownAZ size={14} /> },
            { value: "modified", label: "Last changed", icon: <CalendarClock size={14} /> },
            { value: "size", label: "Size", icon: <Ruler size={14} /> },
          ]} />
          <Tabs size="sm" value={view} onChange={setView} items={[{ id: "list", label: "", icon: <List size={14} /> }, { id: "grid", label: "", icon: <LayoutGrid size={14} /> }]} />
          <Tooltip label="New folder"><button className="btn icon" aria-label="New folder" onClick={newFolder}><FolderPlus size={15} /></button></Tooltip>
          <button className="btn primary" data-open={showDrop || undefined} onClick={() => setShowDrop((v) => !v)}><Upload size={14} /> Upload</button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {showDrop && (
          <motion.div key="dz" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: "spring", duration: 0.45, bounce: 0.08 }} style={{ overflow: "hidden" }}>
            <div style={{ padding: "12px 16px 4px" }}><Dropzone path={path} onUploaded={() => load()} /></div>
          </motion.div>
        )}
      </AnimatePresence>

      {err && <div className="err" style={{ padding: "12px 16px" }}>{err}</div>}

      {!loaded && (
        <div className="fx-list">
          {[54, 38, 62, 44, 50].map((w, i) => (
            <div key={i} className="fx-row" style={{ pointerEvents: "none" }}>
              <span className="fx-name"><Bone w={30} h={30} r={9} /><Bone w={`${w}%`} h={9} /></span><Bone w={46} h={8} /><Bone w={70} h={8} /><span />
            </div>
          ))}
        </div>
      )}

      {loaded && !err && shown.length > 0 && (
        <AnimatePresence mode="wait" initial={false}>
          {view === "list" ? (
            <motion.div key={`list-${path}`} className="fx-list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              <div className="fx-row fx-head"><span>Name</span><span className="num">Size</span><span>Changed</span><span /></div>
              {shown.map((it, k) => {
                const kind = kindOf(it);
                return (
                  <motion.div key={it.name} layout className="fx-row" role="button" tabIndex={0}
                    initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0, transition: { duration: 0.3, ease: ARRIVE, delay: Math.min(k, 14) * 0.015 } }}
                    onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest(".fx-name, .fx-row-actions")) open(it); }}
                    onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(it); } }}
                    onClick={(e) => { if (e.detail === 1 && (e.target as HTMLElement).closest(".fx-name")) { e.currentTarget.focus(); open(it); } }}>
                    <span className="fx-name">
                      <Glyph it={it} />
                      <span className="fx-title"><span className="strong">{it.name}</span><small>{kind.label}</small></span>
                    </span>
                    <span className="num faint">{it.dir ? "" : fmtBytes(it.size)}</span>
                    <Tooltip label={it.modified ? new Date(it.modified).toLocaleString() : "Unknown"}><span className="faint">{when(it.modified)}</span></Tooltip>
                    <span className="fx-row-actions" onClick={(e) => e.stopPropagation()}>
                      {!it.dir && <Tooltip label="Download"><a className="btn ghost icon" aria-label="Download" href={`/api/files/download?path=${encodeURIComponent(join(it.name))}`}><Download size={14} /></a></Tooltip>}
                      <Tooltip label="Rename"><button className="btn ghost icon" aria-label="Rename" onClick={() => rename(it)}><Pencil size={14} /></button></Tooltip>
                      <Tooltip label="Move to trash"><DeleteButton className="row-delete" onConfirm={() => trash(it)} /></Tooltip>
                    </span>
                  </motion.div>
                );
              })}
            </motion.div>
          ) : (
            <motion.div key={`grid-${path}`} className="fx-grid" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              {shown.map((it, k) => (
                <motion.button key={it.name} type="button" className="fx-tile" onClick={() => open(it)}
                  initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1, transition: { duration: 0.3, ease: ARRIVE, delay: Math.min(k, 18) * 0.015 } }}>
                  <Glyph it={it} size={44} />
                  <span className="fx-tile-name">{it.name}</span>
                  <small className="faint">{it.dir ? "Folder" : fmtBytes(it.size)}</small>
                  <span className="fx-tile-actions" onClick={(e) => e.stopPropagation()}>
                    <Tooltip label="Rename"><span role="button" tabIndex={0} className="btn ghost icon" onClick={() => rename(it)}><Pencil size={13} /></span></Tooltip>
                  </span>
                </motion.button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {loaded && !err && items.length > 0 && shown.length === 0 && (
        <div className="empty-block"><span className="ico"><Search size={18} /></span><span className="strong">Nothing matches “{q}”</span><span style={{ fontSize: 12.5 }}>Search only looks inside this folder.</span></div>
      )}
      {loaded && !err && items.length === 0 && (
        <div className="empty-block">
          <div className="folder-empty"><FolderArt size="sm" color={folderColor} /></div>
          <span className="strong">This folder is empty</span>
          <span style={{ fontSize: 12.5 }}>Drag files onto this card, or use Upload.</span>
        </div>
      )}

      <Modal className="media-modal" open={!!preview} onClose={() => setPreview(undefined)}>
        {preview && <section className="file-preview" role="dialog" aria-modal="true" aria-label={preview.name}>
          <div className="row-gap file-preview-head">
            <strong title={preview.name}>{preview.name}</strong>
            <a className="btn" href={`/api/files/download?path=${preview.path}`}><Download size={14} /> Download</a>
            <button ref={previewClose} type="button" className="btn ghost icon" aria-label="Close preview" onClick={() => setPreview(undefined)}><X size={16} /></button>
          </div>
          {previewError && <p className="err" role="alert">This file could not be previewed. You can still download it.</p>}
          {!previewError && (preview.kind === "image"
            ? <FileImageViewer key={preview.path} source={`/api/files/preview?path=${preview.path}`} name={preview.name} onError={() => setPreviewError(true)} />
            : preview.kind === "audio"
              ? <FileAudioPlayer key={preview.path} source={`/api/files/preview?path=${preview.path}`} name={preview.name} onError={() => setPreviewError(true)} />
              : <FilePlayer key={preview.path} source={`/api/files/preview?path=${preview.path}`} name={preview.name} onError={() => setPreviewError(true)} />)}
        </section>}
      </Modal>

      <div className="fx-foot">
        <span>{items.filter((i) => i.dir).length} folders · {files.length} files · {fmtBytes(used)}</span>
        <span>Deleted files go to <span className="mono">.trash</span> · double-click to open</span>
      </div>
    </div>
  );
}
