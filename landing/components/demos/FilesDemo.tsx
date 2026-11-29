"use client";

import { Bar, Collapse, Meter, Stage, Window, type Act } from "@/kit";
import { IconFolder, IconMovie, IconPhoto, IconFileText, IconDeviceLaptop, IconDeviceMobile } from "@tabler/icons-react";
import "./demos.css";

// The NAS: a video dropped from the phone lands at the top of the list, its progress fills on
// its own row, then the row settles as a file with its size, and the drive's meter moves with it.

type S = { row: boolean; progress: number; done: boolean };
const initial: S = { row: false, progress: 0, done: false };
const poster: S = { row: true, progress: 1, done: true };

async function script(a: Act<S>) {
  await a.wait(800);
  a.put({ row: true });
  await a.wait(400);
  for (let i = 1; i <= 20; i++) {
    a.put({ progress: i / 20 });
    await a.wait(90);
  }
  await a.wait(150);
  a.put({ done: true });
  await a.wait(3200);
  a.put({ row: false });
  await a.wait(500);
  a.put(initial);
  await a.wait(500);
}

const FILES = [
  { icon: IconFolder, name: "Photos", meta: "2,418 items" },
  { icon: IconFolder, name: "Media", meta: "312 items" },
  { icon: IconFileText },
  { icon: IconPhoto },
];

export function FilesDemo() {
  return (
    <Stage
      width={620}
      height={380}
      compact={{ below: 600, width: 358, height: 400 }}
      initial={initial}
      poster={poster}
      script={script}
      theme="dark"
      className="dm dm-files"
    >
      {(s, _rect, layout) => (
        <Window
          title="Files"
          className="fl-win"
          sidebarWidth={layout === "compact" ? 0 : 168}
          sidebar={
            layout === "compact" ? undefined : (
              <div className="fl-side">
                <span className="fl-side-row" data-on><IconFolder size={15} /> Shared</span>
                <span className="fl-side-row"><IconDeviceLaptop size={15} /> <Bar w={56} h={7} tone={2} /></span>
                <span className="fl-side-row"><IconDeviceMobile size={15} /> <Bar w={44} h={7} tone={2} /></span>
                <div className="fl-drive">
                  <span>Disk</span>
                  <Meter value={s.done ? 0.64 : 0.61} tone="accent" />
                  <small>{s.done ? "297" : "283"} of 465 GB</small>
                </div>
              </div>
            )
          }
        >
          <div className="fl-body">
            <div className="fl-head"><b>Shared</b><Bar w={140} h={26} r={8} tone={1} /></div>
            <div className="fl-list">
              <Collapse open={s.row} reveal="drop">
                <div className="fl-row fl-row--new" data-done={s.done || undefined}>
                  <IconMovie size={17} stroke={1.6} />
                  <span className="fl-name">Goa trip.mov</span>
                  {s.done ? <span className="fl-meta">1.4 GB · just now</span> : <Meter value={s.progress} className="fl-progress" />}
                </div>
              </Collapse>
              {FILES.map((f, i) => {
                const Ico = f.icon;
                return (
                  <div key={i} className="fl-row">
                    <Ico size={17} stroke={1.6} />
                    {f.name ? <span className="fl-name">{f.name}</span> : <Bar w={110 - i * 10} h={8} tone={2} />}
                    {f.meta ? <span className="fl-meta">{f.meta}</span> : <Bar w={60} h={7} tone={1} />}
                  </div>
                );
              })}
            </div>
          </div>
        </Window>
      )}
    </Stage>
  );
}
