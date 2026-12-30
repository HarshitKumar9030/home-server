"use client";
// Motion primitives, following Stageshow's motion rules (references/motion.md):
// two curves (travel and arrival), UI feedback as quick as a real product, nothing pops,
// numbers roll rather than swap, exits leave as one motion. Reduced motion is honored globally.
import { animate, AnimatePresence, motion, MotionConfig, useMotionValue, useTransform } from "motion/react";
import { useEffect, useRef } from "react";

export const TRAVEL = [0.45, 0, 0.1, 1] as const;
export const ARRIVE = [0.22, 1, 0.36, 1] as const;
export const QUICK = 0.15;
export const FAST = 0.25;
export const PANEL_OPEN = 0.4;
export const PANEL_CLOSE = 0.35;

export function MotionRoot({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user" transition={{ duration: FAST, ease: ARRIVE }}>{children}</MotionConfig>;
}

/** A tab change happens many times a day, so it is only a quick fade: no travel, no blur.
    Keyed and enter-only: an exit step could stall and leave the old page in place. */
export function Page({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <motion.div key={id} className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: QUICK, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}

/** Text that changes in place: the new words settle in, the box never waits on the old ones. */
export function SwapText({ children }: { children: string }) {
  return (
    <motion.span key={children} style={{ display: "inline-block" }} initial={{ opacity: 0, y: 4, filter: "blur(2px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: FAST, ease: ARRIVE }}>{children}</motion.span>
  );
}

/** Children arrive in a short stagger (40ms apart; keep the total under 300ms). */
export function Stagger({ children, className, style, gap = 0.04 }: { children: React.ReactNode; className?: string; style?: React.CSSProperties; gap?: number }) {
  return (
    <motion.div className={className} style={style} initial="hidden" animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: gap } } }}>
      {children}
    </motion.div>
  );
}
export const item = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: PANEL_OPEN, ease: ARRIVE } },
};
export const Item = motion.div;

/** A number that rolls to its new value instead of swapping. */
export function Num({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => v.toFixed(decimals));
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.6, ease: TRAVEL });
    return () => c.stop();
  }, [value, mv]);
  return <motion.span style={{ fontVariantNumeric: "tabular-nums" }}>{text}</motion.span>;
}

/** Side sheet: slides in from the left over a dimmed backdrop; drag or tap out to close. */
export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => { removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="sheet-back" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <motion.aside className="sheet" role="dialog" aria-modal="true"
            initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%", transition: { duration: PANEL_CLOSE, ease: ARRIVE } }}
            transition={{ duration: PANEL_OPEN, ease: ARRIVE }}
            drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0.4, right: 0 }}
            onDragEnd={(_, i) => { if (i.offset.x < -80 || i.velocity.x < -400) onClose(); }}>
            {children}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

/** Centered dialog: rises and scales slightly from where it will sit. */
export function Modal({ open, onClose, children, className }: { open: boolean; onClose: () => void; children: React.ReactNode; className?: string }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-back" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: QUICK } }} transition={{ duration: FAST }}>
          <motion.div className={className ? `modal ${className}` : "modal"} onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: 8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 4, scale: 0.98, transition: { duration: QUICK, ease: ARRIVE } }}
            transition={{ duration: FAST, ease: ARRIVE }}>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** A list whose rows arrive and leave with layout animation, so neighbors make room instead of jumping. */
export function useFirstRender() {
  const r = useRef(true);
  useEffect(() => { r.current = false; }, []);
  return r.current;
}

export { motion, AnimatePresence };
