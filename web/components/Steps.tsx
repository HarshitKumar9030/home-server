"use client";
import { Check, ChevronRight, SquareTerminal, X } from "lucide-react";

export type Step = { kind: "tool" | "text" | "delta" | "status"; name?: string; args?: Record<string, unknown>; result?: Record<string, unknown>; text?: string };

function label(s: Step) {
  const a = s.args ?? {};
  if (s.name === "run_command") return String(a.command ?? "");
  if (s.name === "read_file" || s.name === "write_file") return String(a.path ?? "");
  if (s.name === "spawn_agent") return String(a.name ?? "");
  return String(a.query ?? "");
}

export function ToolStep({ s }: { s: Step }) {
  const r = s.result ?? {};
  const failed = "error" in r || (typeof r.exit_code === "number" && r.exit_code !== 0);
  const body = [r.stdout, r.stderr, r.content, r.error].filter(Boolean).join("\n") || JSON.stringify(r, null, 2);
  return (
    <details className="tool">
      <summary>
        {failed ? <X size={13} color="var(--ss-danger)" /> : <Check size={13} color="var(--ss-success)" />}
        <SquareTerminal size={13} />
        <span>{s.name?.replaceAll("_", " ")}</span>
        {label(s) && <code>{label(s)}</code>}
        <ChevronRight size={13} style={{ marginLeft: "auto", flex: "none" }} />
      </summary>
      <pre>{body}</pre>
    </details>
  );
}
