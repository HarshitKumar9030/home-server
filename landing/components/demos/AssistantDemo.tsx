"use client";

import { Badge, Bar, Card, Check, Collapse, Field, Stage, Stream, Text, Window, type Act } from "@/kit";
import { IconBrandDocker, IconCube, IconPlayerPlay } from "@tabler/icons-react";
import "./demos.css";

// The hero: one sentence to the assistant and a Minecraft server is running. Beats: the request
// is typed and sent; three tool steps tick through (pull, write, start); the answer streams in;
// the app's own card arrives over the window's corner, Running. Loops; the poster is the payoff.

const Q = "Set up a Minecraft server for me and my friends";
const A = "Done. Minecraft is running on port 25565 with 10 player slots, and its world is saved in Apps/minecraft so it survives updates.";
const WORDS = A.split(" ").length;
const STEPS = ["Pulled itzg/minecraft-server", "Wrote compose.yaml", "Started on port 25565"];

type S = { draft: string; sent: boolean; steps: number; doing: number; words: number; card: boolean };

const initial: S = { draft: "", sent: false, steps: 0, doing: -1, words: 0, card: false };
const poster: S = { draft: "", sent: true, steps: 3, doing: -1, words: WORDS, card: true };

async function script(a: Act<S>) {
  await a.wait(700);
  await a.type("draft", Q, { interval: 34 });
  await a.wait(350);
  a.put({ sent: true, draft: "" });
  await a.wait(500);
  for (let i = 0; i < STEPS.length; i++) {
    a.put({ doing: i });
    await a.wait(i === 0 ? 1100 : 750);
    a.put({ steps: i + 1 });
    await a.wait(180);
  }
  a.put({ doing: -1 });
  await a.wait(250);
  for (let i = 1; i <= WORDS; i++) {
    a.put({ words: i });
    await a.wait(38);
  }
  await a.wait(300);
  a.put({ card: true });
  await a.wait(3600);
  // the card leaves and the thread clears, so the loop restarts on an empty chat
  a.put({ card: false });
  await a.wait(400);
  a.put({ ...initial, sent: false });
  await a.wait(600);
}

export function AssistantDemo() {
  return (
    <Stage
      width={760}
      height={430}
      compact={{ below: 640, width: 358, height: 560 }}
      initial={initial}
      poster={poster}
      script={script}
      theme="dark"
      className="dm dm-ai"
    >
      {(s) => (
        <>
          <Window title="Home Server" className="ai-win">
            <div className="ai-body">
              <div className="ai-thread">
                <div className="ai-past">
                  <Bar w={190} h={30} r={15} tone={1} className="ai-past-q" />
                  <Bar w="82%" h={8} r={4} tone={2} />
                  <Bar w="58%" h={8} r={4} tone={2} />
                </div>
                <Collapse open={s.sent} reveal="drop" from="below">
                  <div className="ai-q">
                    <Text>{Q}</Text>
                  </div>
                </Collapse>
                <Collapse open={s.sent && (s.doing >= 0 || s.steps > 0)}>
                  <ul className="ai-steps">
                    {STEPS.map((t, i) => (
                      <li key={t} data-on={s.steps > i || s.doing === i || undefined}>
                        <Check on={s.steps > i} pending={s.doing === i} size={14} />
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </Collapse>
                <Collapse open={s.words > 0}>
                  <Stream className="ai-stream" text={A} count={s.words} />
                </Collapse>
              </div>
              <Field className="ai-composer" value={s.draft} placeholder="Ask your server anything" focused={!s.sent} />
            </div>
          </Window>

          <div className="ai-card" data-show={s.card || undefined}>
            <Card pad="medium" gap={12} lift>
              <div className="ai-card-head">
                <span className="ai-card-ico"><IconCube size={18} stroke={1.75} /></span>
                <div className="ai-card-name">
                  <b>Minecraft</b>
                  <span>Java server · Docker</span>
                </div>
                <Badge tone="success" dot>Running</Badge>
              </div>
              <div className="ai-card-meta">
                <span><IconPlayerPlay size={13} /> 0 / 10 players</span>
                <span><IconBrandDocker size={13} /> :25565</span>
              </div>
            </Card>
          </div>
        </>
      )}
    </Stage>
  );
}
