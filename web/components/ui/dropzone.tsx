"use client";
// File dropzone for the NAS, adapted from the showcase FileDropzone: the zone lifts while a file
// hovers, each file gets a row with a preview and its own progress ring, and finished uploads tick
// to a check. Uploads are real: one XHR per file into the folder being viewed.
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CircleCheck, ImagePlus, X, CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

type Upload = { id: number; name: string; size: number; progress: number; preview?: string; error?: string; xhr?: XMLHttpRequest };

const formatSize = (bytes: number) => (bytes > 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

export function Dropzone({ path, onUploaded, className }: { path: string; onUploaded: () => void; className?: string }) {
  const reduce = useReducedMotion();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const next = useRef(0);
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const patch = (id: number, p: Partial<Upload>) => setUploads((l) => l.map((u) => (u.id === id ? { ...u, ...p } : u)));

  function send(file: File, id: number) {
    const fd = new FormData();
    fd.append("file", file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/files/upload?path=${encodeURIComponent(path)}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && patch(id, { progress: Math.min(0.99, e.loaded / e.total) });
    xhr.onload = () => {
      if (xhr.status < 300) { patch(id, { progress: 1 }); onUploaded(); }
      else patch(id, { error: xhr.responseText || "Upload failed" });
    };
    xhr.onerror = () => patch(id, { error: "Connection lost" });
    xhr.send(fd);
    return xhr;
  }

  function add(files: FileList | null) {
    if (!files?.length) return;
    const added: Upload[] = [...files].map((file) => {
      const id = next.current++;
      let preview: string | undefined;
      if (file.type.startsWith("image/") && file.size < 25e6) { preview = URL.createObjectURL(file); previews.current.push(preview); }
      return { id, name: file.name, size: file.size, progress: 0, preview, xhr: send(file, id) };
    });
    setUploads((l) => [...added, ...l].slice(0, 8));
  }

  // Finished rows clear themselves after a moment; failed ones stay until dismissed.
  useEffect(() => {
    const done = uploads.filter((u) => u.progress >= 1);
    if (!done.length) return;
    const t = setTimeout(() => setUploads((l) => l.filter((u) => u.progress < 1 || !done.some((d) => d.id === u.id))), 4000);
    return () => clearTimeout(t);
  }, [uploads]);

  return (
    <div className={cn("dz", className)}>
      <motion.div
        className="dz-zone" data-over={over || undefined} role="button" tabIndex={0}
        aria-label="Upload files. Drop files here or press Enter to browse."
        animate={{ scale: over && !reduce ? 1.015 : 1 }} transition={{ type: "spring", stiffness: 400, damping: 26 }}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click(); } }}
        onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
      >
        <motion.span className="dz-icon" animate={{ y: over && !reduce ? -5 : 0 }}><ImagePlus size={22} strokeWidth={1.75} /></motion.span>
        <strong>{over ? "Let go to upload" : "Drop files here"}</strong>
        <small>or click to browse · saved to <span className="mono">/{path || ""}</span></small>
        <input ref={input} type="file" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </motion.div>

      <ul className="dz-list">
        <AnimatePresence initial={false}>
          {uploads.map((u) => {
            const done = u.progress >= 1;
            const ext = u.name.includes(".") ? u.name.split(".").pop() : "";
            return (
              <motion.li key={u.id} layout={!reduce} className="dz-row"
                initial={{ opacity: 0, y: -8, height: 0 }} animate={{ opacity: 1, y: 0, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                transition={{ type: "spring", stiffness: 400, damping: 34 }}>
                <div className="dz-inner">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {u.preview ? <img src={u.preview} alt="" className="dz-thumb" /> : <span className="dz-thumb" data-ext={ext} />}
                  <span className="dz-meta">
                    <strong>{u.name}</strong>
                    <small>{u.error ? u.error : done ? `${formatSize(u.size)} · uploaded` : `${Math.round(u.progress * 100)}% · ${formatSize(u.size * u.progress)} of ${formatSize(u.size)}`}</small>
                  </span>
                  <span className="dz-state" aria-label={done ? "Uploaded" : `${Math.round(u.progress * 100)} percent`}>
                    {u.error ? <CircleAlert size={18} color="var(--ss-danger)" />
                      : done ? (
                        <motion.span initial={{ scale: reduce ? 1 : 0.4 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 16 }} style={{ display: "grid", color: "var(--ss-success)" }}>
                          <CircleCheck size={18} />
                        </motion.span>
                      ) : (
                        <svg viewBox="0 0 20 20" className="dz-ring"><circle cx="10" cy="10" r="8" /><circle cx="10" cy="10" r="8" style={{ strokeDasharray: 50.3, strokeDashoffset: 50.3 * (1 - u.progress) }} /></svg>
                      )}
                  </span>
                  <button type="button" aria-label={done ? `Hide ${u.name}` : `Cancel ${u.name}`} onClick={() => { if (!done) u.xhr?.abort(); setUploads((l) => l.filter((x) => x.id !== u.id)); }}>
                    <X size={14} />
                  </button>
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
  );
}
