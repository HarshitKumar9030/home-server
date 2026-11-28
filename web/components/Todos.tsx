"use client";
// The owner's to-do list, shared with the assistant (it can add follow-ups with add_todo).
import { useEffect, useState } from "react";
import { ListTodo, Plus } from "lucide-react";
import { api } from "./api";
import { TaskList, type Task } from "./ui/task-list";
import { toast } from "./ui/toast";

type Todo = { id: string; label: string; done: boolean };

export default function Todos() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [label, setLabel] = useState("");
  const [version, setVersion] = useState(0);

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

  const done = tasks?.filter((t) => t.done).length ?? 0;

  return (
    <div className="card">
      <div className="card-head">
        <div className="card-title"><ListTodo size={14} /> To-do</div>
        <div className="end">
          {done > 0 && <button className="btn ghost" style={{ height: 26 }} onClick={() => api("/api/todos", { method: "DELETE" }).then(() => load(true))}>Clear {done} done</button>}
        </div>
      </div>
      <form onSubmit={add} className="row-gap" style={{ flexWrap: "nowrap", marginBottom: 12 }}>
        <input className="input" placeholder="Add something to do, or ask the assistant to" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button className="btn icon" style={{ width: 34, height: 34 }} aria-label="Add"><Plus size={15} /></button>
      </form>
      {tasks && tasks.length > 0 && (
        <TaskList key={version} tasks={tasks} onTasksChange={change} size="sm" accent="var(--ss-accent)" className="w-full" />
      )}
      {tasks && tasks.length === 0 && <div className="faint" style={{ fontSize: 12.5 }}>Nothing on the list. The assistant adds follow-ups here when a job needs you.</div>}
    </div>
  );
}
