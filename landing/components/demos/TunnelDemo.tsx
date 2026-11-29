"use client";

import { Badge, Caret, Collapse, Prompt, Stage, Window, type Act } from "@/kit";
import { IconWorld } from "@tabler/icons-react";
import "./demos.css";

// Remote access: one command in the terminal, three outbound steps, and a fixed address comes
// online. Nothing is opened on the router, which the last line says.

const CMD = "./deploy/tunnel.sh cloudflare-token";
const LINES = [
  { t: "Installing cloudflared", k: "dim" },
  { t: "Connecting out to the Cloudflare edge", k: "dim" },
  { t: "✓ Tunnel up: home.yourdomain.com", k: "ok" },
  { t: "No ports opened on your router.", k: "dim" },
];

type S = { cmd: string; lines: number; pill: boolean };
const initial: S = { cmd: "", lines: 0, pill: false };
const poster: S = { cmd: CMD, lines: LINES.length, pill: true };

async function script(a: Act<S>) {
  await a.wait(700);
  await a.type("cmd", CMD, { interval: 40 });
  await a.wait(300);
  await a.key("return");
  for (let i = 1; i <= LINES.length; i++) {
    await a.wait(i === 3 ? 1200 : 600);
    a.put({ lines: i });
    if (i === 3) a.put({ pill: true });
  }
  await a.wait(3400);
  a.put({ pill: false });
  await a.wait(400);
  a.put(initial);
  await a.wait(500);
}

export function TunnelDemo() {
  return (
    <Stage
      width={620}
      height={340}
      compact={{ below: 600, width: 358, height: 380 }}
      initial={initial}
      poster={poster}
      script={script}
      theme="dark"
      keys="bottom-left"
      className="dm dm-tun"
    >
      {(s) => (
        <>
          <Window chrome="terminal" title="home-server — bash" className="tn-win">
            <div className="tn-body">
              <Prompt path="~/home-server">
                {s.cmd}
                {s.lines === 0 && <Caret />}
              </Prompt>
              {LINES.map((l, i) => (
                <Collapse key={l.t} open={s.lines > i}>
                  <div className={l.k}>{l.t}</div>
                </Collapse>
              ))}
              {s.lines >= LINES.length && <Prompt path="~/home-server"><Caret /></Prompt>}
            </div>
          </Window>
          <div className="tn-pill" data-show={s.pill || undefined}>
            <IconWorld size={16} stroke={1.75} />
            <span>home.yourdomain.com</span>
            <Badge tone="success" dot>Online</Badge>
          </div>
        </>
      )}
    </Stage>
  );
}
