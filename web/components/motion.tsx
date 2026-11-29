"use client";
// Motion primitives, following Stageshow's motion rules (references/motion.md):
// two curves (travel and arrival), UI feedback as quick as a real product, nothing pops,
// numbers roll rather than swap, exits leave as one motion. Reduced motion is honored globally.
import { animate, AnimatePresence, motion, MotionConfig, useMotionValue, useTransform } from "motion/react";
import { useEffect, useRef } from "react";

export const TRAVEL = [0.45, 0, 0.1, 1] as const;
export const ARRIVE = [0.25, 0.8, 0.25, 1] as const;

export function MotionRoot({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user" transition={{ duration: 0.22, ease: ARRIVE }}>{children}</MotionConfig>;
}

/** A view arriving: a short rise and fade, so a tab change reads as one surface replacing another. */
export function Page({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={id} className="page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.22, ease: ARRIVE }}>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** Children arrive in a short stagger (40 to 80ms apart). */
export function Stagger({ children, className, style, gap = 0.05 }: { children: React.ReactNode; className?: string; style?: React.CSSProperties; gap?: number }) {
  return (
    <motion.div className={className} style={style} initial="hidden" animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: gap } } }}>
      {children}
    </motion.div>
  );
}
export const item = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: ARRIVE } },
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
            initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }}
            transition={{ duration: 0.32, ease: TRAVEL }}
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
        <motion.div className="modal-back" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
          <motion.div className={className ? `modal ${className}` : "modal"} onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.99 }}
            transition={{ duration: 0.28, ease: ARRIVE }}>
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
