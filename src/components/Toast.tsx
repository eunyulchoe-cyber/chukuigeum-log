import { useEffect, useRef, useState } from "react";

type Props = { text: string; onDone: () => void };

export function Toast({ text, onDone }: Props) {
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    setLeaving(false);
    const t1 = setTimeout(() => setLeaving(true), 2200);
    const t2 = setTimeout(() => onDoneRef.current(), 2420);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [text]);
  return (
    <div className={`toast${leaving ? " is-leaving" : ""}`} role="status" aria-live="polite">
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <path d="M4.5 10.5 8.3 14 15.5 6.2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{text}</span>
    </div>
  );
}
