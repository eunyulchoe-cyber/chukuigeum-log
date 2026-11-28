import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Atmosphere } from "../components/Atmosphere";
import { BrandMark } from "../components/BrandMark";
import { Onboarding } from "../components/Onboarding";
import { APP_KICKER, APP_NAME, APP_MARK, typeLabel, useAppTone } from "../lib/copy";
import { listEvents } from "../lib/db";
import { isOnboarded, setOnboarded } from "../lib/firstRun";
import { formatDate, todaySeoul } from "../lib/format";
import type { EventRecord } from "../lib/types";

function dateParts(iso: string): { m: string; d: string } {
  const [, m, d] = iso.split("-").map(Number);
  return { m: m ? `${m}월` : "", d: d ? String(d) : "" };
}

function dayState(iso: string, today: string): "today" | "upcoming" | "past" {
  if (iso === today) return "today";
  return iso > today ? "upcoming" : "past";
}

export function Home() {
  const nav = useNavigate();
  const [events, setEvents] = useState<EventRecord[] | null>(null);
  const [onb, setOnb] = useState(false);
  useAppTone("celebration");

  useEffect(() => {
    void listEvents().then((list) => {
      setEvents(list);
      if (list.length > 0) {
        if (!isOnboarded()) setOnboarded();
      } else if (!isOnboarded()) {
        setOnb(true);
      }
    });
  }, []);

  function finishOnboarding(create: boolean) {
    setOnboarded();
    setOnb(false);
    if (create) nav("/new");
  }

  if (!events) {
    return (
      <div className="app-shell muted">
        <Atmosphere mark={APP_MARK} />
      </div>
    );
  }

  const today = todaySeoul();

  return (
    <div className="app-shell home">
      <Atmosphere mark={APP_MARK} />
      <header className="topbar">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width={40} height={40} />
          <div>
            <div className="kicker">{APP_KICKER}</div>
            <div className="name">{APP_NAME}</div>
          </div>
        </div>
        {events.length > 0 ? (
          <Link to="/new" className="btn btn-primary">
            행사 만들기
          </Link>
        ) : null}
      </header>

      {events.length === 0 ? (
        <section className="card home-empty">
          <div className="home-empty-mark">
            <BrandMark size={132} animated />
          </div>
          <div className="kicker">시작하기</div>
          <h1 className="h1">첫 행사를 만들어 볼까요</h1>
          <p className="lead">
            결혼식, 돌잔치, 칠순·생신, 장례 행사의 접수를 이 태블릿에서 바로 시작할 수 있습니다. 네트워크가 없어도 접수는 저장됩니다.
          </p>
          <ul className="home-points" aria-label={`${APP_NAME} 기능`}>
            <li>접수 기록</li>
            <li>손님 영상</li>
            <li>엑셀 정리</li>
          </ul>
          <div className="home-empty-actions">
            <Link to="/new" className="btn btn-primary">
              첫 행사 만들기
            </Link>
            <button type="button" className="btn btn-ghost" onClick={() => setOnb(true)}>
              사용 방법 보기
            </button>
          </div>
          <p className="faint home-note">방명록과 금액은 이 기기에만 저장됩니다.</p>
        </section>
      ) : (
        <>
          <div className="home-head">
            <div>
              <div className="kicker">내 행사</div>
              <h1 className="h1">접수할 행사를 고르세요</h1>
            </div>
            <span className="home-count">{events.length}</span>
          </div>
          <div className="event-list">
            {events.map((e) => {
              const { m, d } = dateParts(e.date);
              const state = dayState(e.date, today);
              const mourning = e.type === "부의";
              return (
                <article key={e.id} className={`event-card${mourning ? " is-mourning" : ""}${state === "past" ? " is-past" : ""}`}>
                  <div className="ec-date" aria-hidden="true">
                    <span className="m">{m}</span>
                    <span className="d">{d}</span>
                  </div>
                  <div className="meta">
                    <div className="kicker">{typeLabel(e.type)}</div>
                    <div className="title">{e.name}</div>
                    <div className="sub">
                      {formatDate(e.date)}
                      {state === "today" ? <span className="pill gold">오늘</span> : null}
                      {state === "past" ? <span className="pill">지난 행사</span> : null}
                    </div>
                  </div>
                  <div className="ec-actions">
                    <Link className="btn btn-quiet" to={`/e/${e.id}/admin`}>
                      관리자
                    </Link>
                    <Link className="btn btn-primary" to={`/e/${e.id}`}>
                      접수
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
      <p className="faint legal-foot"><Link to="/privacy">개인정보 처리방침</Link></p>
      {onb ? <Onboarding onFinish={finishOnboarding} /> : null}
    </div>
  );
}
