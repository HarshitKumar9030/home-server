"use client";
// Empty-state illustrations. Per Stageshow craft, invented art is only for empty states and stays
// gray: small faux-UI miniatures drawn from the same inks as the product, with one accent mark,
// each with a gentle loop that has a cause (a message arrives, a container starts, a file drops in).
import { motion } from "motion/react";
import { ARRIVE, TRAVEL } from "./motion";

const loop = { repeat: Infinity, repeatDelay: 2.2 };

function Frame({ children, w = 220, h = 120 }: { children: React.ReactNode; w?: number; h?: number }) {
  return <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="illo">{children}</svg>;
}

/** Assistant: a question goes out, an answer streams back as lines. */
export function ChatIllo() {
  return (
    <Frame>
      <motion.rect x="104" y="14" width="96" height="26" rx="13" fill="var(--ss-accent)"
        initial={{ opacity: 0, y: 8 }} animate={{ opacity: [0, 1, 1, 0], y: [8, 0, 0, 0] }} transition={{ duration: 4.2, times: [0, 0.12, 0.9, 1], ease: ARRIVE, ...loop }} />
      <motion.rect x="116" y="24" width="60" height="6" rx="3" fill="#fff" opacity="0.85"
        animate={{ opacity: [0, 0.85, 0.85, 0] }} transition={{ duration: 4.2, times: [0.05, 0.15, 0.9, 1], ...loop }} />
      {[0, 1, 2].map((i) => (
        <motion.rect key={i} x="20" y={56 + i * 16} height="7" rx="3.5" fill="var(--ss-ink-4)"
          initial={{ width: 0 }} animate={{ width: [0, [150, 170, 110][i], [150, 170, 110][i], 0] }}
          transition={{ duration: 4.2, times: [0.25 + i * 0.1, 0.45 + i * 0.1, 0.9, 1], ease: TRAVEL, ...loop }} />
      ))}
    </Frame>
  );
}

/** Containers: three boxes, one powers on. */
export function ContainersIllo() {
  return (
    <Frame>
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${28 + i * 60} 30)`}>
          <rect width="48" height="56" rx="8" fill="var(--ss-surface)" stroke="var(--ss-ink-4)" />
          <rect x="10" y="14" width="28" height="5" rx="2.5" fill="var(--ss-ink-3)" />
          <rect x="10" y="25" width="20" height="5" rx="2.5" fill="var(--ss-ink-3)" />
          <motion.circle cx="38" cy="44" r="4" fill={i === 1 ? "var(--ss-success)" : "var(--ss-ink-4)"}
            animate={i === 1 ? { opacity: [0.25, 1, 1, 0.25] } : undefined} transition={{ duration: 3, times: [0, 0.2, 0.85, 1], ...loop }} />
        </g>
      ))}
    </Frame>
  );
}

/** Storage: a file drops into a folder. */
export function FolderIllo() {
  return (
    <Frame>
      <path d="M60 46h34l8 8h58a8 8 0 0 1 8 8v40a8 8 0 0 1-8 8H60a8 8 0 0 1-8-8V54a8 8 0 0 1 8-8z" fill="var(--ss-accent-soft)" />
      <motion.g initial={{ y: -40, opacity: 0 }} animate={{ y: [-40, 0, 0, 0], opacity: [0, 1, 1, 0] }}
        transition={{ duration: 3.4, times: [0, 0.3, 0.85, 1], ease: TRAVEL, ...loop }}>
        <rect x="92" y="34" width="36" height="46" rx="5" fill="var(--ss-surface)" stroke="var(--ss-ink-4)" />
        <rect x="100" y="46" width="20" height="4" rx="2" fill="var(--ss-ink-4)" />
        <rect x="100" y="55" width="14" height="4" rx="2" fill="var(--ss-ink-3)" />
      </motion.g>
      <path d="M52 66h116v36a8 8 0 0 1-8 8H60a8 8 0 0 1-8-8z" fill="var(--ss-accent)" opacity="0.9" />
    </Frame>
  );
}

/** Agents: a job's steps tick off one by one. */
export function AgentsIllo() {
  return (
    <Frame>
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(36 ${22 + i * 28})`}>
          <rect width="148" height="20" rx="6" fill="var(--ss-surface)" stroke="var(--ss-ink-3)" />
          <motion.circle cx="12" cy="10" r="4" initial={{ fill: "var(--ss-ink-4)" }}
            animate={{ fill: ["var(--ss-ink-4)", "var(--ss-success)", "var(--ss-success)", "var(--ss-ink-4)"] }}
            transition={{ duration: 4, times: [0.15 + i * 0.2, 0.2 + i * 0.2, 0.9, 1], ...loop }} />
          <rect x="24" y="7.5" width={[90, 70, 104][i]} height="5" rx="2.5" fill="var(--ss-ink-3)" />
        </g>
      ))}
    </Frame>
  );
}

/** Login: a server rack with a soft status light. */
export function ServerIllo() {
  return (
    <Frame w={120} h={72}>
      {[0, 1].map((i) => (
        <g key={i} transform={`translate(20 ${10 + i * 28})`}>
          <rect width="80" height="22" rx="6" fill="var(--ss-surface)" stroke="var(--ss-ink-4)" />
          <rect x="10" y="9" width="34" height="4" rx="2" fill="var(--ss-ink-3)" />
          <motion.circle cx="68" cy="11" r="3.5" fill="var(--ss-success)"
            animate={{ opacity: [1, 0.35, 1] }} transition={{ duration: 2.4, delay: i * 0.6, repeat: Infinity, ease: "easeInOut" }} />
        </g>
      ))}
    </Frame>
  );
}

export function Empty({ illo, title, children }: { illo: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <motion.div className="empty-state" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: ARRIVE }}>
      {illo}
      <div className="strong" style={{ marginTop: 6 }}>{title}</div>
      {children && <div className="faint" style={{ marginTop: 4, maxWidth: 420 }}>{children}</div>}
    </motion.div>
  );
}
