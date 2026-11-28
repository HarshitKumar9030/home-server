"use client";
// AI providers beyond Gemini, plus the assistant's scheduled tasks. The assistant can manage
// both itself ("add Ollama with llama3", "back up Photos every night"); this is the manual view.
import { useEffect, useState } from "react";
import { CalendarBlank, Cpu, Key, Link, Plus, Robot, Terminal } from "@phosphor-icons/react";
import { api } from "./api";
import { BrandIcon, Chip, Bone, Tooltip, providerBrand, dialog } from "./ui/kit";
import { DeleteButton } from "./ui/delete-button";
import { toast } from "./ui/toast";
import { AnimatePresence, motion } from "./motion";

type Provider = { id: string; name: string; base_url: string; has_key: boolean; models: string[] };
type Task = { id: string; on_calendar: string; command: string; next: number | null; last: number | null };

const PRESETS = [
  { name: "Ollama", base_url: "http://127.0.0.1:11434/v1", key: false },
  { name: "LM Studio", base_url: "http://127.0.0.1:1234/v1", key: false },
  { name: "OpenRouter", base_url: "https://openrouter.ai/api/v1", key: true },
  { name: "OpenAI", base_url: "https://api.openai.com/v1", key: true },
  { name: "Grok (xAI)", base_url: "https://api.x.ai/v1", key: true },
  { name: "Groq", base_url: "https://api.groq.com/openai/v1", key: true },
  { name: "Anthropic", base_url: "https://api.anthropic.com/v1", key: true },
];

function ProviderIcon({ p }: { p: { name: string; base_url: string } }) {
  const b = providerBrand(`${p.name} ${p.base_url}`);
  return <span className="ico-tile" style={{ ["--t" as string]: "var(--ss-accent)" }}>{b ? <BrandIcon name={b} size={16} /> : <Cpu size={16} weight="duotone" />}</span>;
}

export function AiProviders() {
  const [list, setList] = useState<Provider[] | null>(null);
  const [form, setForm] = useState({ name: "", base_url: "", api_key: "" });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () => api<Provider[]>("/api/ai/providers").then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await toast.promise(api<{ models: string[] }>("/api/ai/providers", { method: "POST", body: JSON.stringify(form) }), {
      loading: `Connecting to ${form.name}…`,
      success: (r) => r.models.length ? `${form.name} added with ${r.models.length} models` : `${form.name} added, but it listed no models`,
      error: (er) => (er as Error).message,
    }).then(() => { setForm({ name: "", base_url: "", api_key: "" }); setOpen(false); load(); }).catch(() => {});
    setBusy(false);
  };

  return (
    <div className="card">
      <div className="card-head">
        <div className="card-title"><span className="ico-tile sm" style={{ ["--t" as string]: "var(--ss-accent)" }}><Robot size={14} weight="duotone" /></span> AI models</div>
        <button className="btn end" onClick={() => setOpen((o) => !o)}><Plus size={14} weight="bold" /> Add provider</button>
      </div>
      <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
        Gemini is built in. Add any OpenAI-compatible service, or just ask the assistant: &ldquo;install Ollama and add llama3&rdquo;.
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.form onSubmit={add} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: "hidden" }}>
            <div className="prov-form">
              <div className="chips">
                {PRESETS.map((p) => (
                  <button type="button" key={p.name} className="chip chip-button" onClick={() => setForm((f) => ({ ...f, name: p.name, base_url: p.base_url }))}>
                    <span className="chip-icon">{providerBrand(p.name) ? <BrandIcon name={providerBrand(p.name)!} size={12} /> : <Cpu size={12} />}</span>{p.name}
                  </button>
                ))}
              </div>
              <div className="grid g3" style={{ gap: 8 }}>
                <input className="input" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                <input className="input" placeholder="Base URL, ends in /v1" value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} required />
                <input className="input" type="password" placeholder="API key (blank for local)" value={form.api_key} onChange={(e) => setForm({ ...form, api_key: e.target.value })} />
              </div>
              <div className="row-gap" style={{ justifyContent: "flex-end" }}>
                <span className="faint" style={{ fontSize: 12, marginRight: "auto" }}>Models are discovered automatically. Keys stay on the server.</span>
                <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn primary" disabled={busy || !form.name || !form.base_url}>Connect</button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="list-row" style={{ padding: "10px 4px" }}>
        <span className="ico-tile" style={{ ["--t" as string]: "#1c7dff" }}><BrandIcon name="gemini" size={16} /></span>
        <div style={{ flex: 1, minWidth: 0 }}><div className="strong">Google Gemini</div><div className="faint" style={{ fontSize: 12 }}>Built in · web search · thinking levels</div></div>
        <Chip tone="ok" icon={<span className="dot" data-tone="ok" />}>Default</Chip>
      </div>
      {list === null && <div className="row-gap" style={{ padding: "10px 4px" }}><Bone w={28} h={28} r={8} /><Bone w="40%" /></div>}
      {list?.map((p) => (
        <div key={p.id} className="list-row" style={{ padding: "10px 4px", alignItems: "flex-start" }}>
          <ProviderIcon p={p} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row-gap"><span className="strong">{p.name}</span>
              <Tooltip label={p.base_url}><Chip mono icon={<Link size={11} weight="bold" />}>{p.base_url.replace(/^https?:\/\//, "")}</Chip></Tooltip>
              {p.has_key && <Tooltip label="API key stored on the server"><Chip icon={<Key size={11} weight="bold" />}>Key</Chip></Tooltip>}
            </div>
            <div className="chips" style={{ marginTop: 6 }}>
              {p.models.slice(0, 8).map((m) => <Chip key={m} mono>{m}</Chip>)}
              {p.models.length > 8 && <Chip>+{p.models.length - 8} more</Chip>}
              {p.models.length === 0 && <span className="faint" style={{ fontSize: 12 }}>No models found. Is it running?</span>}
            </div>
          </div>
          <Tooltip label="Remove provider"><DeleteButton className="row-delete" onConfirm={() => api(`/api/ai/providers/${p.id}`, { method: "DELETE" }).then(() => { toast.success(`Removed ${p.name}`); load(); })} /></Tooltip>
        </div>
      ))}
    </div>
  );
}

export function Schedules() {
  const [list, setList] = useState<Task[] | null>(null);
  const load = () => api<Task[]>("/api/schedules").then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const fmt = (us: number | null) => (us ? new Date(us / 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "never");

  return (
    <div className="card">
      <div className="card-head">
        <div className="card-title"><span className="ico-tile sm" style={{ ["--t" as string]: "#14b8a6" }}><CalendarBlank size={14} weight="duotone" /></span> Scheduled tasks</div>
      </div>
      {list === null && <Bone w="50%" />}
      {list?.length === 0 && <div className="faint" style={{ fontSize: 13 }}>None yet. Ask the assistant: &ldquo;back up /srv/nas/Photos every night at 3&rdquo;.</div>}
      {list?.map((t) => (
        <div key={t.id} className="list-row" style={{ padding: "10px 4px", alignItems: "flex-start" }}>
          <span className="ico-tile" style={{ ["--t" as string]: "#14b8a6" }}><Terminal size={16} weight="duotone" /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row-gap"><span className="strong">{t.id}</span><Chip icon={<CalendarBlank size={11} weight="bold" />}>{t.on_calendar}</Chip></div>
            <div className="mono faint" style={{ marginTop: 4, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{t.command}</div>
            <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Next: {fmt(t.next)} · Last: {fmt(t.last)}</div>
          </div>
          <Tooltip label="Delete task"><DeleteButton className="row-delete" onConfirm={() => api(`/api/schedules/${t.id}`, { method: "DELETE" }).then(() => { toast.success(`Removed ${t.id}`); load(); })} /></Tooltip>
        </div>
      ))}
    </div>
  );
}

export { dialog };
