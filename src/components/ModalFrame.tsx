import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { prefersReducedMotion } from "../lib/firstRun";

type Props = {
  onClose: () => void;
  className?: string;
  /** `cover`: opaque full-screen, used while a guest can see the tablet (camera / QR). */
  variant?: "dialog" | "cover";
  children: ReactNode | ((close: () => void) => ReactNode);
};

// Backdrop + dialog with an eased open/close. `onClose` fires after the exit animation.
export function ModalFrame({ onClose, className = "", variant = "dialog", children }: Props) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const timer = useRef<number | null>(null);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    timer.current = window.setTimeout(onClose, prefersReducedMotion() ? 0 : 180);
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [close]);

  useEffect(() => {
    if (variant !== "cover") return;
    document.body.classList.add("is-privacy-cover");
    return () => document.body.classList.remove("is-privacy-cover");
  }, [variant]);

  return (
    <div
      className={`modal-back${variant === "cover" ? " is-cover" : ""}${closing ? " is-closing" : ""}`}
      onClick={variant === "cover" ? undefined : close}
    >
      <div className={`modal ${className}`.trim()} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {typeof children === "function" ? children(close) : children}
      </div>
    </div>
  );
}
