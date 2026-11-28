import { useEffect, useRef, useState, type ReactNode } from "react";
import { APP_NAME } from "../lib/copy";

type Props = {
  onFinish: (createEvent: boolean) => void;
};

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function ArtLedger() {
  return (
    <svg viewBox="0 0 160 120" width="168" height="126" aria-hidden="true">
      <rect x="22" y="14" width="116" height="92" rx="12" {...stroke} />
      {[38, 60, 82].map((y, i) => (
        <g key={y}>
          <path d={`M38 ${y} H${i === 1 ? 74 : 66}`} {...stroke} opacity={0.35} />
          <path d={`M96 ${y} H122`} {...stroke} stroke={i === 0 ? "var(--gold)" : "currentColor"} opacity={i === 0 ? 1 : 0.35} />
        </g>
      ))}
    </svg>
  );
}

function ArtVideo() {
  return (
    <svg viewBox="0 0 160 120" width="168" height="126" aria-hidden="true">
      <rect x="52" y="8" width="56" height="104" rx="12" {...stroke} />
      <path d="M72 100 H88" {...stroke} opacity={0.35} />
      <path d="M72 46 L72 70 L92 58 Z" fill="var(--gold)" stroke="var(--gold)" strokeWidth={3} strokeLinejoin="round" />
      <path d="M26 40 q-8 20 0 40 M134 40 q8 20 0 40" {...stroke} opacity={0.35} />
    </svg>
  );
}

function ArtSheet() {
  return (
    <svg viewBox="0 0 160 120" width="168" height="126" aria-hidden="true">
      <rect x="24" y="14" width="112" height="92" rx="10" {...stroke} />
      <path d="M24 38 H136 M24 62 H136 M64 14 V106" {...stroke} opacity={0.35} />
      <rect x="70" y="80" width="60" height="18" rx="5" fill="var(--gold)" opacity={0.92} />
    </svg>
  );
}

type Slide = { kicker: string; title: string; body: string; art: ReactNode };

const SLIDES: Slide[] = [
  {
    kicker: "접수 기록",
    title: "이름과 금액만 빠르게 적습니다",
    body: "관계와 금액 버튼으로 몇 번만 누르면 접수가 끝납니다. 실수는 5초 안에 되돌릴 수 있고, 네트워크가 없어도 저장됩니다.",
    art: <ArtLedger />,
  },
  {
    kicker: "손님 영상",
    title: "손님이 QR로 영상을 남깁니다",
    body: "앱 설치 없이 폰으로 촬영해 주최자의 구글 드라이브로 보냅니다. 방명록과 금액은 서버로 보내지 않습니다.",
    art: <ArtVideo />,
  },
  {
    kicker: "엑셀 정리",
    title: "행사가 끝나면 엑셀 한 장으로",
    body: "접수 목록과 합계를 엑셀로 내려받아 바로 정리하세요. 모든 기록은 이 기기에만 보관됩니다.",
    art: <ArtSheet />,
  },
];

export function Onboarding({ onFinish }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const last = index === SLIDES.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onFinish(false);
      if (e.key === "ArrowRight") go(Math.min(index + 1, SLIDES.length - 1));
      if (e.key === "ArrowLeft") go(Math.max(index - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  function go(i: number) {
    const el = trackRef.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
    setIndex(i);
  }

  function onScroll() {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== index) setIndex(i);
  }

  return (
    <div className="onb" role="dialog" aria-modal="true" aria-label={`${APP_NAME} 시작하기`}>
      <div className="onb-top">
        <span className="onb-brand">{APP_NAME}</span>
        <button type="button" className="onb-skip" onClick={() => onFinish(false)}>
          건너뛰기
        </button>
      </div>
      <div className="onb-track" ref={trackRef} onScroll={onScroll}>
        {SLIDES.map((s, i) => (
          <section className="onb-slide" key={s.kicker} aria-hidden={i !== index} aria-label={`${i + 1} / ${SLIDES.length}`}>
            <div className="onb-art">{s.art}</div>
            <div className="kicker">{String(i + 1).padStart(2, "0")} · {s.kicker}</div>
            <h2 className="onb-title">{s.title}</h2>
            <p className="onb-body">{s.body}</p>
          </section>
        ))}
      </div>
      <div className="onb-dots" aria-hidden="true">
        {SLIDES.map((s, i) => (
          <i key={s.kicker} className={i === index ? "on" : undefined} />
        ))}
      </div>
      <div className="onb-actions">
        {last ? (
          <>
            <button type="button" className="btn btn-primary" onClick={() => onFinish(true)}>
              행사 만들기
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onFinish(false)}>
              나중에 할게요
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => go(index + 1)}>
            다음
          </button>
        )}
      </div>
    </div>
  );
}
