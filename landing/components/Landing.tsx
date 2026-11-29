"use client";

import { AnimatePresence, animate, motion, useInView, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  IconArrowRight, IconBrandGithub, IconBrain, IconBrowser, IconCheck, IconCircleCheckFilled, IconCloud, IconCopy,
  IconCube, IconDeviceDesktop, IconGauge, IconHome, IconMovie, IconPalette, IconPhoto,
  IconShieldLock, IconTerminal2, IconBattery3, IconListDetails, IconRefresh, IconCode,
} from "@tabler/icons-react";
import { HorizonGradient } from "@/components/rare/horizon-gradient/HorizonGradient";
import { DiagonalBeams } from "@/components/rare/diagonal-beams/DiagonalBeams";
import { StackTrace, type StackFrame } from "@/components/rare/StackTrace";
import { SleepStages, type SleepNight, type SleepSegment } from "@/components/rare/SleepStages";
import { Marquee } from "@/components/rare/Marquee";
import { SilkCloth } from "@/components/rare/silk-cloth/SilkCloth";
import { AssistantDemo } from "@/components/demos/AssistantDemo";
import { AppsDemo } from "@/components/demos/AppsDemo";
import { TunnelDemo } from "@/components/demos/TunnelDemo";
import { FilesDemo } from "@/components/demos/FilesDemo";

const EASE = [0.22, 1, 0.36, 1] as const;
const REPO = "https://github.com/HarshitKumar9030/home-server";

/* ---------- motion helpers ---------- */

function Reveal({ children, delay = 0, y = 24, className }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y, filter: "blur(6px)" }}
      whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.8, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/** A headline whose words rise in one after another. */
function Words({ text, className, delay = 0 }: { text: string; className?: string; delay?: number }) {
  return (
    <span className={className}>
      {text.split(" ").map((w, i) => (
        <span key={i} style={{ display: "inline-block", overflow: "hidden", verticalAlign: "top", paddingBottom: "0.08em" }}>
          <motion.span
            style={{ display: "inline-block" }}
            initial={{ y: "105%" }}
            animate={{ y: 0 }}
            transition={{ duration: 0.9, ease: EASE, delay: delay + i * 0.06 }}
          >
            {w}
            {" "}
          </motion.span>
        </span>
      ))}
    </span>
  );
}

function Counter({ to, suffix = "", prefix = "" }: { to: number; suffix?: string; prefix?: string }) {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { once: true, margin: "-60px" });
  const mv = useMotionValue(0);
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const c = animate(mv, to, { duration: 1.6, ease: EASE, onUpdate: (x) => setV(Math.round(x)) });
    return () => c.stop();
  }, [seen, to, mv]);
  return <b ref={ref}>{prefix}{v}{suffix}</b>;
}

/* ---------- sections ---------- */

const LINKS = [
  ["Assistant", "#assistant"],
  ["Apps", "#apps"],
  ["Remote", "#remote"],
  ["Install", "#install"],
] as const;

function Nav() {
  const [hover, setHover] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <motion.header className="nav" initial={{ y: -30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.7, ease: EASE, delay: 0.2 }}>
      <div className="nav-box">
        <nav className="nav-in" onMouseLeave={() => setHover(null)} aria-label="Sections">
          <a href="#top" className="nav-brand"><img src="/images/icon.svg" alt="" width={22} height={22} />Home Server</a>
          {LINKS.map(([l, h]) => (
            <a key={h} href={h} className="nav-link" onMouseEnter={() => setHover(h)}>
              {hover === h && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: "spring", duration: 0.4, bounce: 0.1 }} />}
              {l}
            </a>
          ))}
          <a href={REPO} className="btn btn-primary btn-sm nav-gh"><IconBrandGithub size={16} />GitHub</a>
          <button className="nav-burger" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <motion.span animate={open ? { rotate: 45, y: 4 } : { rotate: 0, y: 0 }} transition={{ duration: 0.3, ease: EASE }} />
            <motion.span animate={open ? { rotate: -45, y: -4 } : { rotate: 0, y: 0 }} transition={{ duration: 0.3, ease: EASE }} />
          </button>
        </nav>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              className="nav-sheet"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ type: "spring", duration: 0.4, bounce: 0 }}
            >
              <div className="nav-sheet-in">
                {LINKS.map(([l, h], i) => (
                  <motion.a key={h} href={h} onClick={() => setOpen(false)} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 + i * 0.04, duration: 0.3, ease: EASE }}>
                    {l}
                  </motion.a>
                ))}
                <a href={REPO} className="btn btn-primary btn-sm" style={{ marginTop: 8, justifyContent: "center" }}><IconBrandGithub size={16} />GitHub</a>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.header>
  );
}

function Hero() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const lift = useTransform(scrollYProgress, [0, 1], [0, -80]);
  const tilt = useTransform(scrollYProgress, [0, 0.6], [0, 6]);
  const fade = useTransform(scrollYProgress, [0, 0.5], [1, 0]);
  return (
    <section className="hero" id="top" ref={ref}>
      <HorizonGradient
        direction="top"
        colors={["#050507", "#0b0610", "#240a1f", "#6e1846", "#cf3a76", "#ff9cc0"]}
        curve={1.1}
        reach={1.1}
        bulge={0.25}
        style={{ position: "absolute", inset: "30% 0 0 0", maskImage: "linear-gradient(to bottom, transparent, #000 22%)", WebkitMaskImage: "linear-gradient(to bottom, transparent, #000 22%)" }}
      />
      <div className="hero-fade" />
      <div className="wrap hero-in">
        <motion.div style={{ opacity: fade }}>
          <motion.span className="chip" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE, delay: 0.1 }}>
            <b>New</b> Saved chats, one-click updates and your own domain
          </motion.span>
          <h1>
            <Words text="That old laptop is a server." />
            <br />
            <Words text="Now it runs itself." className="dim" delay={0.35} />
          </h1>
          <motion.p className="lede" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE, delay: 0.7 }}>
            A NAS, an app host and a remote desktop on hardware you already own, with an AI assistant that installs, fixes and
            automates things for you. No static IP. No port forwarding.
          </motion.p>
          <motion.div className="cta" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE, delay: 0.85 }}>
            <a className="btn btn-primary" href="#install">Install in one command <IconArrowRight size={16} /></a>
            <a className="btn btn-ghost" href={REPO}><IconBrandGithub size={17} /> Star on GitHub</a>
          </motion.div>
        </motion.div>
        <motion.div
          className="hero-stage"
          style={{ y: lift, rotateX: tilt, transformPerspective: 1400 }}
          initial={{ opacity: 0, y: 60, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 1.1, ease: EASE, delay: 0.9 }}
        >
          <AssistantDemo />
        </motion.div>
      </div>
    </section>
  );
}

const APPS: [string, typeof IconCube][] = [
  ["Minecraft", IconCube], ["Jellyfin", IconMovie], ["Immich", IconPhoto], ["Nextcloud", IconCloud], ["Vaultwarden", IconShieldLock],
  ["AdGuard Home", IconShieldLock], ["Home Assistant", IconHome], ["VS Code", IconCode], ["Ollama", IconBrain], ["Uptime Kuma", IconGauge],
];

function AppStrip() {
  return (
    <Marquee speed={34} gap={44} fade={96} onHover="slow" draggable className="app-strip">
      {APPS.map(([n, I]) => (
        <span key={n} className="app-strip-item"><I size={18} stroke={1.5} />{n}</span>
      ))}
    </Marquee>
  );
}

function Stats() {
  return (
    <div className="wrap" style={{ marginTop: 72 }}>
      <Reveal className="stats">
        <div className="stat"><Counter to={1} /><span>Rust binary serves the API, terminal, desktop and UI</span></div>
        <div className="stat"><Counter to={0} /><span>Ports opened on your router, even behind CGNAT</span></div>
        <div className="stat"><Counter to={12} suffix="+" /><span>Apps in one click, and the assistant adds more</span></div>
        <div className="stat"><Counter to={60} suffix=" MB" /><span>Memory for the core on an 8th-gen i5</span></div>
      </Reveal>
    </div>
  );
}

function Ticks({ items }: { items: ReactNode[] }) {
  return (
    <ul className="ticks">
      {items.map((t, i) => (
        <motion.li key={i} initial={{ opacity: 0, x: -10 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ duration: 0.5, ease: EASE, delay: 0.15 + i * 0.07 }}>
          <IconCircleCheckFilled size={17} />
          <span>{t}</span>
        </motion.li>
      ))}
    </ul>
  );
}

function Feature({ id, flip, eyebrow, title, lede, ticks, children }: { id?: string; flip?: boolean; eyebrow: string; title: string; lede: string; ticks?: ReactNode[]; children: ReactNode }) {
  return (
    <section id={id} className={`wrap feature${flip ? " flip" : ""}`}>
      <div className="copy">
        <Reveal><span className="eyebrow">{eyebrow}</span></Reveal>
        <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12 }}>{title}</h2></Reveal>
        <Reveal delay={0.1}><p className="lede">{lede}</p></Reveal>
        {ticks && <Ticks items={ticks} />}
      </div>
      <Reveal delay={0.1} y={40}>{children}</Reveal>
    </section>
  );
}

function RemoteBand() {
  return (
    <section id="remote" className="band">
      <DiagonalBeams color="#ff4f8b" background="#08080a" count={8} intensity={0.9} style={{ position: "absolute", inset: 0 }} />
      <div className="wrap band-in">
        <div>
          <Reveal><span className="eyebrow">Remote access</span></Reveal>
          <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12 }}>Reach it from anywhere. Open nothing.</h2></Reveal>
          <Reveal delay={0.1}>
            <p className="lede" style={{ marginTop: 16 }}>
              Most home internet sits behind CGNAT, so nothing can connect in. Home Server only ever connects out: your own domain
              through a Cloudflare Tunnel, or a permanent <span className="mono">*.ts.net</span> address with Tailscale Funnel.
            </p>
          </Reveal>
          <Ticks items={["Paste a tunnel token in the dashboard, or run one script", "SSH, RDP and the XFCE desktop over Tailscale", "A full terminal and desktop right in the browser"]} />
        </div>
        <Reveal delay={0.15} y={40}><TunnelDemo /></Reveal>
      </div>
    </section>
  );
}

const FRAMES: StackFrame[] = [
  { fn: "writeAsset", file: "server/src/services/storage.service.ts", line: 142, column: 11, source: { start: 139, lines: ["  async writeAsset(path: string, data: Buffer) {", "    await this.ensureDir(dirname(path));", "    // fails when the disk is full", "    await fs.writeFile(path, data);", "  }"] } },
  { fn: "uploadAsset", file: "server/src/services/asset.service.ts", line: 88, column: 5 },
  { fn: "processTicksAndRejections", file: "node:internal/process/task_queues", line: 95, inApp: false },
  { fn: "Layer.handle", file: "node_modules/express/lib/router/layer.js", line: 95, inApp: false },
  { fn: "next", file: "node_modules/express/lib/router/route.js", line: 149, inApp: false },
];

function Fixes() {
  return (
    <section className="wrap feature">
      <div className="copy">
        <Reveal><span className="eyebrow">When something breaks</span></Reveal>
        <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12 }}>It reads the logs so you don't have to.</h2></Reveal>
        <Reveal delay={0.1}>
          <p className="lede">
            Photos stopped uploading? The assistant pulls the container's logs, finds the trace, sees the disk is full, empties the
            NAS trash and tells you what it did. Open any frame to see exactly where it failed.
          </p>
        </Reveal>
        <Ticks items={["Live journald and Docker logs with filters", "Alerts for heat, full disks and an unplugged charger", "Notifications on your phone when a job finishes"]} />
      </div>
      <Reveal delay={0.1} y={40}>
        <div style={{ display: "flex", justifyContent: "center" }}>
          <StackTrace
            type="Error"
            message="ENOSPC: no space left on device, write"
            frames={FRAMES}
            events={[0, 0, 1, 0, 2, 1, 4, 3, 9, 14, 22, 31]}
            eventsLabel="12h"
            users={3}
            tags={["immich-server", "v1.131", "Docker"]}
            color="#ff4f8b"
            width={520}
          />
        </div>
      </Reveal>
    </section>
  );
}

// A night on the laptop, drawn with the hypnogram: busy (backups), agents (scheduled jobs),
// idle and deep idle.
const NIGHT: SleepSegment[] = [
  { stage: "awake", minutes: 18 }, { stage: "light", minutes: 46 }, { stage: "deep", minutes: 64 }, { stage: "rem", minutes: 22 },
  { stage: "light", minutes: 38 }, { stage: "awake", minutes: 26 }, { stage: "deep", minutes: 52 }, { stage: "rem", minutes: 30 },
  { stage: "light", minutes: 44 }, { stage: "deep", minutes: 40 }, { stage: "rem", minutes: 18 }, { stage: "awake", minutes: 12 },
];
const rot = (n: number) => NIGHT.slice(n).concat(NIGHT.slice(0, n));
const NIGHTS: SleepNight[] = [
  { label: "Thu", bedtime: "23:30", score: 88, segments: rot(2) },
  { label: "Fri", bedtime: "00:10", score: 79, segments: rot(4) },
  { label: "Sat", bedtime: "23:50", score: 93, segments: rot(6) },
  { label: "Sun", bedtime: "23:20", score: 91, segments: rot(1) },
  { label: "Mon", bedtime: "23:40", score: 86, segments: NIGHT },
];

function Overnight() {
  return (
    <section className="wrap feature flip">
      <div className="copy">
        <Reveal><span className="eyebrow">While you sleep</span></Reveal>
        <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12 }}>Busy at 3 am, quiet by sunrise.</h2></Reveal>
        <Reveal delay={0.1}>
          <p className="lede">
            Schedules run as systemd timers that survive reboots: back up photos at 3, update apps on Sunday, prune Docker every
            week. Every night is kept, so you can scrub through what your server was doing and when.
          </p>
        </Reveal>
        <Ticks items={["Ask in plain words: “back up my photos every night at 3”", "Background agents for long jobs, with live progress", "CPU, memory, network and temperature kept for 24 hours"]} />
      </div>
      <Reveal delay={0.1} y={40}>
        <div style={{ display: "flex", justifyContent: "center" }}>
          <SleepStages
            nights={NIGHTS}
            title="Last night on the server"
            labels={{ awake: "Busy", rem: "Agents", light: "Idle", deep: "Rest" }}
            color="#ff4f8b"
            hour24
            width={500}
          />
        </div>
      </Reveal>
    </section>
  );
}

const TILES = [
  { span: "span-3", icon: IconBrain, t: "Any AI model", p: "Gemini built in. Add Ollama, OpenRouter, OpenAI or Grok, or ask the assistant to add one for you." },
  { span: "span-3", icon: IconBrowser, t: "A browser that never closes", p: "A remote Chromium with real tabs and logins that keeps running after you close the page." },
  { span: "span-2", icon: IconDeviceDesktop, t: "Desktop that just works", p: "XFCE over VNC and RDP, beside LightDM or fully headless." },
  { span: "span-2", icon: IconTerminal2, t: "Terminal in the browser", p: "A real PTY with copy, paste and resize." },
  { span: "span-2", icon: IconBattery3, t: "Laptop-aware", p: "Ignores the lid and warns when the charger is out." },
  { span: "span-2", icon: IconListDetails, t: "Memory and to-dos", p: "It remembers your setup and keeps a shared list." },
  { span: "span-2", icon: IconRefresh, t: "One-click updates", p: "Pulls, rebuilds and restarts, keeping everything." },
  { span: "span-2", icon: IconPalette, t: "Four themes", p: "Light, dark and two hot pink ones." },
];

function Bento() {
  return (
    <section className="wrap" style={{ paddingTop: 140 }}>
      <Reveal><span className="eyebrow">And the rest</span></Reveal>
      <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12, maxWidth: 640 }}>Everything a home server should do, in one place.</h2></Reveal>
      <div className="bento">
        {TILES.map(({ span, icon: I, t, p }, i) => (
          <motion.article
            key={t}
            className={`tile ${span}`}
            initial={{ opacity: 0, y: 28 }}
            whileInView={{ opacity: 1, y: 0 }}
            whileHover={{ y: -4 }}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: 0.6, ease: EASE, delay: (i % 4) * 0.06 }}
          >
            <span className="tile-ico"><I size={19} stroke={1.6} /></span>
            <h3>{t}</h3>
            <p>{p}</p>
          </motion.article>
        ))}
      </div>
    </section>
  );
}

const SHOTS = [
  ["overview-dark.jpg", "Overview: live CPU, memory, disk and network", 1440, 696],
  ["assistant.jpg", "The assistant with saved chats, tables and code", 1270, 760],
  ["apps.jpg", "Apps in the pink theme", 1440, 762],
  ["system.jpg", "Updates, AI providers and schedules", 1012, 524],
] as const;

function Gallery() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const x = useSpring(useTransform(scrollYProgress, [0, 1], ["4%", "-38%"]), { stiffness: 120, damping: 30 });
  const reduced = useReducedMotion();
  return (
    <section ref={ref} style={{ paddingTop: 140, overflow: "hidden" }} aria-label="Screenshots">
      <div className="wrap">
        <Reveal><span className="eyebrow">The real thing</span></Reveal>
        <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12, marginBottom: 40 }}>Built to be lived in.</h2></Reveal>
      </div>
      <motion.div className="gallery" style={{ x: reduced ? 0 : x }}>
        {SHOTS.map(([src, cap, w, h]) => (
          <figure key={src} className="shot">
            <img src={`/images/${src}`} alt={cap} width={w} height={h} loading="lazy" />
            <figcaption>{cap}</figcaption>
          </figure>
        ))}
      </motion.div>
    </section>
  );
}

const INSTALL = `git clone ${REPO}.git
cd home-server && ./deploy/install.sh`;

const SCRIPT = [
  "# 1. Install: builds everything and sets up services", `git clone ${REPO}.git`, "cd home-server && ./deploy/install.sh", "",
  "# 2. Share files on your network", "./deploy/nas.sh", "",
  "# 3. Reach it from anywhere", "./deploy/tunnel.sh tailscale", "",
  "# Later: update in place, or click Update in the dashboard", "./deploy/update.sh",
];

function Install() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(INSTALL); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch {}
  };
  return (
    <section id="install" className="install">
      <SilkCloth folds={0.7} sheen={0.8} style={{ position: "absolute", inset: 0 }} />
      <div className="install-shade" />
      <div className="wrap install-in">
      <div style={{ textAlign: "center" }}>
        <Reveal><span className="eyebrow">Install</span></Reveal>
        <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12 }}>Ten minutes on Ubuntu Server.</h2></Reveal>
        <Reveal delay={0.1}><p className="lede" style={{ margin: "16px auto 36px", maxWidth: 560 }}>Any spare machine works. It was built on an 8th-gen i5 laptop with 16 GB of RAM.</p></Reveal>
      </div>
      <Reveal delay={0.15} y={30}>
        <div className="code">
          <div className="code-bar">
            <i /><i /><i />
            <button className="copy-btn" onClick={copy} aria-label="Copy install commands">
              {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
<pre><code>{SCRIPT.map((l, i) => (
            <span key={i} style={{ display: "block", minHeight: "1.75em" }}>
              {l.startsWith("#") ? <span className="c">{l}</span> : l ? <><span className="p">$</span> {l}</> : null}
            </span>
          ))}</code></pre>
        </div>
      </Reveal>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <div className="foot-brand">
          <a href="#top" className="nav-brand"><img src="/images/icon.svg" alt="" width={22} height={22} />Home Server</a>
          <p>Your old laptop, now a server that runs itself. Free and open source.</p>
        </div>
        <nav className="foot-links" aria-label="Footer">
          {LINKS.map(([l, h]) => <a key={h} href={h}>{l}</a>)}
          <a href={REPO}><IconBrandGithub size={15} />GitHub</a>
        </nav>
      </div>
      <div className="wrap foot-base">
        <span>Powered by <a href="https://folioo.tech" target="_blank" rel="noopener">Folioo</a></span>
        <span>Made by <a href="https://harshit.page" target="_blank" rel="noopener">Harshit</a></span>
      </div>
      <motion.div className="foot-mark" aria-hidden initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 1.1, ease: EASE }}>
        Home Server
      </motion.div>
    </footer>
  );
}

export function Landing() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <div style={{ marginTop: 40 }}><AppStrip /></div>
        <Stats />
        <Feature
          id="assistant"
          eyebrow="The assistant"
          title="Ask it. It does the work."
          lede="“Why is the fan so loud?” “Install Jellyfin and point it at my Media folder.” It runs commands, edits files and calls APIs on your server, and shows every step as it goes."
          ticks={["Hold send to think harder; long jobs run as background agents", "Chats are saved on the server, with markdown, tables and code", "Adds new AI providers on its own: “install Ollama and add llama3”"]}
        >
          <AppsDemo />
        </Feature>
        <Feature
          id="apps"
          flip
          eyebrow="NAS"
          title="Your files, on every device."
          lede="One folder, shared over Samba to your Mac, PC and phone, and browsable in the dashboard with search, grid view and drag-to-upload. Deletes go to a trash you can undo."
          ticks={[<>Drives report their <b>SMART health</b></>, "Uninstalling an app keeps its data", "Upload straight from your phone's browser"]}
        >
          <FilesDemo />
        </Feature>
        <RemoteBand />
        <Fixes />
        <Overnight />
        <Bento />
        <Gallery />
        <Install />
      </main>
      <Footer />
    </>
  );
}

