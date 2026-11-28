import { useCallback, useEffect, useRef, useState } from "react";
import { BrandMark } from "./BrandMark";
import { APP_NAME } from "../lib/copy";
import { prefersReducedMotion } from "../lib/firstRun";

type Props = { onDone: () => void };

const HOLD_MS = 1500;
const FADE_MS = 260;

export function Splash({ onDone }: Props) {
  const reduced = useRef(prefersReducedMotion()).current;
  const [leaving, setLeaving] = useState(false);
  const doneRef = useRef(false);
  const timers = useRef<number[]>([]);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    setLeaving(true);
    timers.current.push(window.setTimeout(onDone, reduced ? 0 : FADE_MS));
  }, [onDone, reduced]);

  useEffect(() => {
    timers.current.push(window.setTimeout(finish, reduced ? 700 : HOLD_MS));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") finish();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      window.removeEventListener("keydown", onKey);
    };
  }, [finish, reduced]);

  return (
    <div
      className={`splash${leaving ? " is-leaving" : ""}`}
      role="button"
      tabIndex={0}
      aria-label={`${APP_NAME} 시작 화면, 눌러서 건너뛰기`}
      onPointerDown={finish}
    >
      <div className="splash-center">
        <BrandMark animated />
        <div className="splash-word">{APP_NAME}</div>
        <div className="splash-tag">경조사 접수 기록</div>
      </div>
      <div className="splash-hint">화면을 누르면 건너뜁니다</div>
    </div>
  );
}
