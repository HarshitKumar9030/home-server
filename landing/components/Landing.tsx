"use client";

import { AnimatePresence, animate, motion, useInView, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  IconArrowRight, IconBrandGithub, IconBrain, IconBrowser, IconCheck, IconCircleCheckFilled, IconCloud, IconCopy,
  IconCube, IconDeviceDesktop, IconGauge, IconHome, IconMovie, IconPalette, IconPhoto,
  IconShieldLock, IconTerminal2, IconMail, IconBattery3, IconListDetails, IconRefresh, IconCode, IconStarFilled,
} from "@tabler/icons-react";
import { HorizonGradient } from "@/components/rare/horizon-gradient/HorizonGradient";
import { DiagonalBeams } from "@/components/rare/diagonal-beams/DiagonalBeams";
import { StackTrace, type StackFrame } from "@/components/rare/StackTrace";
import { SleepStages, type SleepNight, type SleepSegment } from "@/components/rare/SleepStages";
import ShatterText from "@/components/rare/ShatterText";
import { ElasticSlider } from "@/components/rare/ElasticSlider";
import { TreeView, type TreeNode } from "@/components/rare/TreeView";
import { Marquee } from "@/components/rare/Marquee";
import { SilkCloth } from "@/components/rare/silk-cloth/SilkCloth";
import { AssistantDemo } from "@/components/demos/AssistantDemo";
import { AppsDemo } from "@/components/demos/AppsDemo";
import { TunnelDemo } from "@/components/demos/TunnelDemo";
import { FilesDemo } from "@/components/demos/FilesDemo";

const EASE = [0.22, 1, 0.36, 1] as const;
const BLOG = "https://www.harshit.page/scrawl/building-my-own-home-server";
const REPO = "https://github.com/HarshitKumar9030/home-server";

/* ---------- GitHub stars ---------- */

/** Star count from the public GitHub API, cached for an hour in the browser. */
function useStars() {
  const [stars, setStars] = useState<number | null>(null);
  useEffect(() => {
    const KEY = "hs-stars";
    try {
      const c = JSON.parse(localStorage.getItem(KEY) || "null");
      if (c && Date.now() - c.t < 3600_000) { setStars(c.n); return; }
    } catch {}
    fetch("https://api.github.com/repos/HarshitKumar9030/home-server")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (typeof d?.stargazers_count !== "number") return;
        setStars(d.stargazers_count);
        try { localStorage.setItem(KEY, JSON.stringify({ n: d.stargazers_count, t: Date.now() })); } catch {}
      })
      .catch(() => {});
  }, []);
  return stars;
}

function Stars({ n }: { n: number | null }) {
  return (
    <AnimatePresence>
      {n !== null && (
        <motion.span className="stars" initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: "auto" }} transition={{ duration: 0.4, ease: EASE }}>
          <IconStarFilled size={12} />
          {n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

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
  ["Storage", "#apps"],
  ["Games", "#games"],
  ["Remote", "#remote"],
  ["Install", "#install"],
] as const;
const NAV = [...LINKS, ["Blog", BLOG]] as const;

function Nav() {
  const stars = useStars();
  const [hover, setHover] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <motion.header className="nav" initial={{ y: -30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.7, ease: EASE, delay: 0.2 }}>
      <div className="nav-box">
        <nav className="nav-in" onMouseLeave={() => setHover(null)} aria-label="Sections">
          <a href="#top" className="nav-brand"><img src="/images/icon.svg" alt="" width={22} height={22} />Home Server</a>
          {NAV.map(([l, h]) => (
            <a key={h} href={h} className="nav-link" onMouseEnter={() => setHover(h)}>
              {hover === h && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: "spring", duration: 0.4, bounce: 0.1 }} />}
              {l}
            </a>
          ))}
          <a href={REPO} className="btn btn-primary btn-sm nav-gh"><IconBrandGithub size={16} />GitHub<Stars n={stars} /></a>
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
                {NAV.map(([l, h], i) => (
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
  const stars = useStars();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const lift = useTransform(scrollYProgress, [0, 1], [0, -80]);
  const tilt = useTransform(scrollYProgress, [0, 0.6], [0, 6]);
  const fade = useTransform(scrollYProgress, [0, 0.5], [1, 0]);
  return (
    <section className="hero" id="top" ref={ref}>
      <HorizonGradient
        direction="top"
        colors={["#050507", "#14081a", "#4a0f36", "#c22e6b", "#ff8db5", "#ffe1ec"]}
        curve={1.1}
        reach={1.1}
        bulge={0.25}
        style={{ position: "absolute", inset: "30% 0 0 0", maskImage: "linear-gradient(to bottom, transparent, #000 22%)", WebkitMaskImage: "linear-gradient(to bottom, transparent, #000 22%)" }}
      />
      <div className="hero-fade" />
      <div className="wrap hero-in">
        <motion.div style={{ opacity: fade }}>
          <motion.a href={BLOG} target="_blank" rel="noopener" className="chip" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE, delay: 0.1 }}>
            <b>Story</b> How it was built on a 6-year-old laptop <IconArrowRight size={13} />
          </motion.a>
          <h1>
            <Words text="Your old laptop," />
            <br />
            <Words text="now a home server." delay={0.3} />
          </h1>
          <motion.div className="hero-shatter" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.8 }}>
            <ShatterText
              phrases={["Installing Minecraft", "Backing up your photos", "Opening a secure tunnel", "Freeing up disk space"]}
              fontSize={20}
              fontWeight={500}
              color="#ff8db5"
              particleCount={5000}
              displayDuration={2.2}
              scatterRadius={[10, 26]}
              className="min-h-0 h-12"
            />
          </motion.div>
          <motion.p className="lede" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE, delay: 0.7 }}>
            Turn a spare Ubuntu laptop into a NAS, game host and AI workspace. Use it on your home network or connect remotely with a tunnel.
          </motion.p>
          <motion.div className="cta" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE, delay: 0.85 }}>
            <a className="btn btn-primary" href="#install">Install in one command <IconArrowRight size={16} /></a>
            <a className="btn btn-ghost" href={REPO}><IconBrandGithub size={17} /> Star on GitHub<Stars n={stars} /></a>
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
          <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12 }}>Reach it from anywhere.</h2></Reveal>
          <Reveal delay={0.1}>
            <p className="lede" style={{ marginTop: 16 }}>
              Behind CGNAT? It only connects out: your own domain via Cloudflare, or a free Tailscale address.
            </p>
          </Reveal>
          <Ticks items={["Fixed address, no router setup", "SSH, RDP and desktop", "Terminal in the browser"]} />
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
        <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12 }}>Fixes itself.</h2></Reveal>
        <Reveal delay={0.1}>
          <p className="lede">
            It reads the logs, finds the cause and fixes it, then tells you what it did.
          </p>
        </Reveal>
        <Ticks items={["Live system and Docker logs", "Heat and disk alerts", "Phone notifications"]} />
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
            Schedules survive reboots. Backups at 3, updates on Sunday, all tracked.
          </p>
        </Reveal>
        <Ticks items={["Schedule in plain words", "24 hours of history", "Runs while you sleep"]} />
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
  { span: "span-2", icon: IconBrain, t: "Bring your own models", p: "Connect Gemini, Ollama, OpenAI or Grok. Image generation uses a supported provider and your API key." },
  { span: "span-2", icon: IconMail, t: "Gmail drafts", p: "With Gmail connected, the assistant or an agent can draft an email. Review it in the outbox and send it yourself." },
  { span: "span-2", icon: IconBrowser, t: "Persistent browser", p: "Tabs that keep running." },
  { span: "span-2", icon: IconDeviceDesktop, t: "Remote desktop", p: "XFCE over VNC and RDP." },
  { span: "span-2", icon: IconBattery3, t: "Laptop-aware", p: "Lid, battery and heat." },
  { span: "span-2", icon: IconRefresh, t: "Updates with less downtime", p: "Dashboard changes publish without a restart. Core changes restart only Home Server." },
  { span: "span-2", icon: IconBattery3, t: "Headless operation", p: "Home Server starts at boot without a desktop login. Managed Minecraft apps can save their worlds before shutdown." },
  { span: "span-2", icon: IconHome, t: "Local network access", p: "Choose in System whether the dashboard listens on your LAN or only on the host." },
  { span: "span-2", icon: IconPalette, t: "Four themes", p: "Including hot pink." },
];

const TREE: TreeNode[] = [
  { name: "Photos", children: [{ name: "2026", children: [{ name: "goa-trip.jpg" }, { name: "birthday.png" }] }, { name: "phone-backup", children: [] }] },
  { name: "Media", children: [{ name: "Movies", children: [] }, { name: "Music", children: [] }] },
  { name: "Documents", children: [{ name: "notes.md" }, { name: "taxes.pdf" }] },
  { name: "compose.yaml" },
];

function Sizing() {
  const [ram, setRam] = useState(16);
  const apps = Math.max(2, Math.round((ram - 2) * 1.1));
  return (
    <div className="sizing">
      <ElasticSlider label="RAM (GB)" min={4} max={32} defaultValue={16} width={280} onChange={setRam} />
      <p className="sizing-out"><b>~{apps}</b> apps at once</p>
    </div>
  );
}

function Bento() {
  return (
    <section className="wrap" style={{ paddingTop: 140 }}>
      <Reveal><span className="eyebrow">And the rest</span></Reveal>
      <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12, maxWidth: 640 }}>Everything else, built in.</h2></Reveal>
      <div className="bento">
        <motion.article className="tile span-3 tile-live" initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.6, ease: EASE }}>
          <h3>Sized for your machine</h3>
          <p>Drag to see what fits.</p>
          <Sizing />
        </motion.article>
        <motion.article className="tile span-3 tile-live" initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.6, ease: EASE, delay: 0.06 }}>
          <h3>Your NAS</h3>
          <p>Browse it from anywhere.</p>
          <div className="tree-wrap"><TreeView data={TREE} defaultExpanded={["Photos", "Photos/2026"]} defaultSelected="Photos/2026/goa-trip.jpg" label="NAS files" /></div>
        </motion.article>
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
  ["overview-dark.jpg", "Overview", "Live stats and history", 1440, 696],
  ["assistant.jpg", "Assistant", "Conversation history and formatted replies", 1270, 760],
  ["apps.jpg", "Apps", "One-click installs", 1440, 762],
  ["system.jpg", "System", "Updates, models and schedules", 1012, 524],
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
        {SHOTS.map(([src, name, cap, w, h]) => (
          <figure key={src} className="shot">
            <div className="shot-img"><img src={`/images/${src}`} alt={`${name}: ${cap}`} width={w} height={h} loading="lazy" /></div>
            <figcaption><b>{name}</b><span>{cap}</span></figcaption>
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
        <Reveal delay={0.05}><h2 className="h2" style={{ marginTop: 12 }}>Up in ten minutes.</h2></Reveal>
        <div style={{ height: 32 }} />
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
  const stars = useStars();
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <div className="foot-brand">
          <a href="#top" className="nav-brand"><img src="/images/icon.svg" alt="" width={22} height={22} />Home Server</a>
          <p>Self-hosted. Open source.</p>
        </div>
        <nav className="foot-links" aria-label="Footer">
          {NAV.map(([l, h]) => <a key={h} href={h}>{l}</a>)}
          <a href={REPO}><IconBrandGithub size={15} />GitHub</a>
        </nav>
      </div>
      <div className="wrap foot-base">
        <span>Made by <a href="https://harshit.page" target="_blank" rel="noopener">Harshit</a></span>
        <span>Powered by <a href="https://folioo.tech" target="_blank" rel="noopener">Folioo</a></span>
        <span className="foot-gh"><a href={REPO}>GitHub</a><Stars n={stars} /></span>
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
          lede="Ask about your server, follow the work, or hand a longer job to an agent. Return to a saved chat after closing the dashboard."
          ticks={["Live tool activity and formatted agent reports", "Text replies continue when you close the page", "Generate and download images from your chats"]}
        >
          <figure className="shot" style={{ width: "100%" }}>
            <div className="shot-img"><img src="/images/assistant.jpg" alt="Home Server assistant with saved chats and a formatted server report" width={1270} height={760} loading="lazy" /></div>
          </figure>
        </Feature>
        <Feature
          id="apps"
          flip
          eyebrow="NAS"
          title="Your files, on every device."
          lede="Browse your Samba share from the dashboard. Play video and audio or view photos and PDFs without downloading them first."
          ticks={["In-browser media players and image viewer", "Resumable downloads for large files", "Drive health and recoverable trash"]}
        >
          <FilesDemo />
        </Feature>
        <Feature
          id="games"
          eyebrow="Apps and game servers"
          title="One machine. More than one world."
          lede="Install Docker apps from the catalog. Connect Pterodactyl Panel and Wings to manage multiple Minecraft instances and other games."
          ticks={[
            "Choose a game template and a free port for each instance",
            "Set CPU, memory and disk limits per server",
            "Check usage and control power with the Panel Client API configured",
            <a key="setup" href={`${REPO}#pterodactyl-game-servers`} className="underline underline-offset-4">Read the Pterodactyl setup guide</a>,
          ]}
        >
          <AppsDemo />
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

