"use client";
// The owner's to-do list, shared with the assistant (it can add follow-ups with add_todo).
import { useEffect, useRef, useState } from "react";
import { CornerDownLeft, ListTodo, Plus } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { api } from "./api";
import { TaskList, type Task } from "./ui/task-list";
import { toast } from "./ui/toast";
import { Bone, Tooltip } from "./ui/kit";

type Todo = { id: string; label: string; done: boolean };

export default function Todos() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [label, setLabel] = useState("");
  const [focused, setFocused] = useState(false);
  const [version, setVersion] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const load = (remount = false) => api<Todo[]>("/api/todos").then((t) => {
    setTasks(t.map((x) => ({ id: x.id, label: x.label, done: x.done })));
    if (remount) setVersion((v) => v + 1);
  }).catch(() => setTasks([]));
  useEffect(() => { load(true); }, []);

  const change = (next: Task[]) => {
    const prev = tasks ?? [];
    setTasks(next);
    next.forEach((t) => {
      const p = prev.find((x) => x.id === t.id);
      if (p && p.done !== t.done) api(`/api/todos/${t.id}`, { method: "PATCH", body: JSON.stringify({ done: !!t.done }) }).catch(() => toast.error("Couldn't save that change"));
    });
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    try {
      const t = await api<Todo>("/api/todos", { method: "POST", body: JSON.stringify({ label }) });
      setTasks((v) => [...(v ?? []), { id: t.id, label: t.label, done: false }]);
      setLabel("");
    } catch { toast.error("Couldn't add that"); }
  };

  const total = tasks?.length ?? 0;
  const done = tasks?.filter((t) => t.done).length ?? 0;

  return (
    <div className="card todo-card">
      <div className="card-head" style={{ marginBottom: 10 }}>
        <div className="card-title"><ListTodo size={14} /> To-do</div>
        <div className="end">
          {total > 0 && <span className="faint" style={{ fontSize: 12, fontVariantNumeric: "tabular-nums" }}>{done} of {total} done</span>}
          <AnimatePresence>
            {done > 0 && (
              <motion.button initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
                className="btn ghost" style={{ height: 26 }} onClick={() => api("/api/todos", { method: "DELETE" }).then(() => load(true))}>Clear done</motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>
      {total > 0 && <div className="todo-progress"><motion.i animate={{ width: `${(done / total) * 100}%` }} transition={{ type: "spring", stiffness: 200, damping: 30 }} /></div>}

      <form onSubmit={add} className="todo-add" data-focus={focused || undefined} onClick={() => input.current?.focus()}>
        <span className="todo-add-icon"><Plus size={14} /></span>
        <input ref={input} placeholder="Add a task" value={label} onChange={(e) => setLabel(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
        <AnimatePresence>
          {label.trim() && (
            <motion.span initial={{ opacity: 0, x: 4 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 4 }}>
              <Tooltip label="Add (Enter)"><button className="todo-enter" aria-label="Add task"><CornerDownLeft size={13} /></button></Tooltip>
            </motion.span>
          )}
        </AnimatePresence>
      </form>

      {tasks === null && <div className="stack" style={{ gap: 8, marginTop: 10 }}>{[60, 44].map((w) => <div key={w} className="row-gap"><Bone w={20} h={20} r={10} /><Bone w={`${w}%`} h={9} /></div>)}</div>}
      {tasks && tasks.length > 0 && (
        <TaskList key={version} tasks={tasks} onTasksChange={change} size="sm" accent="var(--ss-accent)" className="todo-list" />
      )}
      {tasks && tasks.length === 0 && <div className="faint" style={{ fontSize: 12.5, marginTop: 10 }}>Nothing on the list. The assistant adds follow-ups here when a job needs you.</div>}
    </div>
  );
}
