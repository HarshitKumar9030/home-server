"use client";

import { Badge, Bar, Button, Spinner, Stage, Toast, Window, type Act } from "@/kit";
import { IconBrain, IconCube, IconMovie, IconPhoto, IconShieldLock, IconCloud, IconCheck } from "@tabler/icons-react";
import type { ComponentType } from "react";
import "./demos.css";

// One click: the cursor presses Install on Jellyfin, the button works on itself (Installing,
// then Open), the card's status turns Running and a toast confirms where it lives.

type Phase = "idle" | "installing" | "done";
type S = { phase: Phase; toast: boolean };
const initial: S = { phase: "idle", toast: false };
const poster: S = { phase: "done", toast: true };

type App = { name?: string; icon: ComponentType<{ size?: number; stroke?: number }>; running?: boolean; focus?: boolean };
const APPS: App[] = [
  { name: "Minecraft", icon: IconCube, running: true },
  { name: "Jellyfin", icon: IconMovie, focus: true },
  { name: "Immich", icon: IconPhoto, running: true },
  { icon: IconCloud },
  { icon: IconShieldLock },
  { icon: IconBrain },
];

async function script(a: Act<S>) {
  await a.wait(800);
  await a.move("install");
  await a.wait(250);
  await a.click();
  a.put({ phase: "installing" });
  await a.wait(2200);
  a.put({ phase: "done" });
  await a.wait(350);
  a.put({ toast: true });
  await a.move("rest");
  await a.wait(3000);
  a.put({ toast: false });
  await a.wait(500);
  a.put(initial);
  await a.wait(600);
}

export function AppsDemo() {
  return (
    <Stage
      width={620}
      height={400}
      compact={{ below: 600, width: 358, height: 440 }}
      initial={initial}
      poster={poster}
      script={script}
      theme="dark"
      cursor={{ at: { wide: { x: 560, y: 360 }, compact: { x: 320, y: 410 } } }}
      className="dm dm-apps"
    >
      {(s) => (
        <>
          <Window url="home.local/apps" className="ap-win">
            <div className="ap-body">
              <div className="ap-head">
                <b>Apps</b>
                <Bar w={120} h={26} r={8} tone={1} />
              </div>
              <div className="ap-grid">
                {APPS.map((app, i) => {
                  const Ico = app.icon;
                  const running = app.running || (app.focus && s.phase === "done");
                  return (
                    <div key={i} className="ap-tile" data-focus={app.focus || undefined}>
                      <div className="ap-tile-top">
                        <span className="ap-ico"><Ico size={20} stroke={1.6} /></span>
                        {app.name ? (
                          <div className="ap-name">
                            <b>{app.name}</b>
                            {running ? <Badge tone="success" dot>Running</Badge> : <span className="ap-sub">Media server</span>}
                          </div>
                        ) : (
                          <div className="ap-name"><Bar w={70} h={8} tone={3} /><Bar w={48} h={6} tone={2} /></div>
                        )}
                      </div>
                      {app.focus ? (
                        <Button
                          data-target="install"
                          data-cursor="pointer"
                          variant={s.phase === "done" ? "secondary" : "primary"}
                          size="medium"
                          icon={s.phase === "installing" ? <Spinner size={13} /> : s.phase === "done" ? <IconCheck size={14} /> : undefined}
                        >
                          {s.phase === "idle" ? "Install" : s.phase === "installing" ? "Installing" : "Open"}
                        </Button>
                      ) : (
                        <Bar w={app.name ? 64 : 56} h={24} r={7} tone={1} />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </Window>
          <Toast show={s.toast} className="ap-toast" icon={<IconMovie size={15} />}>
            Jellyfin is running on :8096
          </Toast>
          <span data-target="rest" className="ap-rest" />
        </>
      )}
    </Stage>
  );
}
