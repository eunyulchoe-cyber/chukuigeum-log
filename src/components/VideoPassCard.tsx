import { useEffect, useState } from "react";
import { buyVideoPass, loadPassProduct, restorePasses } from "../lib/billing";
import { copyForType } from "../lib/copy";
import { formatWonLabel, LIST_PRICE_WON, passUiMode, priceLabel, type PassState } from "../lib/passLogic";
import { isNative, type PlayProduct } from "../lib/platform";
import type { EventRecord } from "../lib/types";

type Props = {
  event: EventRecord;
  state: PassState | null;
  /** Called after the server confirmed a pass so the parent re-reads the state and unlocks video. */
  onChanged: () => void | Promise<unknown>;
};

/**
 * Per-event video pass paywall. Rendered only on the host's event screens (Admin / event edit), in place of the Drive
 * card while the pass is required and missing. Never on reception, guest or filming screens.
 */
export function VideoPassCard({ event, state, onChanged }: Props) {
  const c = copyForType(event.type);
  const native = isNative();
  const [product, setProduct] = useState<PlayProduct | null>(null);
  const [loaded, setLoaded] = useState(!native);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const mode = passUiMode(state, { native, productReady: Boolean(product) });

  async function loadProduct() {
    setLoaded(false);
    setProduct(await loadPassProduct());
    setLoaded(true);
  }

  useEffect(() => {
    if (!native) return;
    void loadProduct();
    // Silently pick up a purchase that was paid but never confirmed (app closed mid-purchase).
    void restorePasses().then((n) => (n > 0 ? onChanged() : undefined)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.id]);

  async function buy() {
    setBusy(true);
    setNote("");
    try {
      const r = await buyVideoPass(event);
      if (r === "entitled") await onChanged();
      else if (r === "verify-later") setNote("결제는 완료되었습니다. 서버 확인이 끝나면 자동으로 적용됩니다. 잠시 후 '구매 복원'을 눌러 주세요.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "결제를 완료하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    setBusy(true);
    setNote("");
    try {
      const n = await restorePasses();
      const s = (await onChanged()) as PassState | null | undefined;
      if (n === 0 && !s?.entitled) setNote("복원할 결제 내역이 없습니다.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "복원하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const price = priceLabel(product?.priceString);

  return (
    <section className="card pass-card" aria-label={c.passTitle}>
      <div className="kicker">{c.passKicker}</div>
      <h2 className="h3" style={{ margin: "4px 0 8px" }}>{c.passTitle}</h2>
      <p className="muted" style={{ marginTop: 0 }}>{c.passLead}</p>

      <div className="pass-price" aria-label={`정가 ${formatWonLabel(LIST_PRICE_WON)}, ${c.passLaunchTag} ${price}`}>
        <span className="pass-was">{formatWonLabel(LIST_PRICE_WON)}</span>
        <span className="pass-now">{price}</span>
        <span className="pill gold">{c.passLaunchTag}</span>
      </div>

      <ul className="pass-list">
        {c.passIncludes.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <p className="faint" style={{ margin: "0 0 12px", fontSize: 13 }}>{c.passFoot}</p>

      {mode === "app-only" ? (
        <div className="callout info" style={{ textAlign: "left" }}>영상 이용권은 Android 앱(맞이록)에서 구매할 수 있습니다.</div>
      ) : null}
      {mode === "unavailable" && loaded ? (
        <div className="callout warn" style={{ textAlign: "left" }}>결제 정보를 불러오지 못했습니다. 네트워크를 확인하고 다시 시도해 주세요.</div>
      ) : null}
      {note ? <div className="callout warn" style={{ textAlign: "left" }}>{note}</div> : null}

      {native ? (
        <div className="row">
          {mode === "unavailable" ? (
            <button className="btn btn-primary" disabled={busy || !loaded} onClick={() => void loadProduct()}>
              다시 불러오기
            </button>
          ) : (
            <button className="btn btn-primary" disabled={busy || mode !== "buy"} onClick={() => void buy()}>
              {busy ? "처리 중…" : `이용권 구매 · ${price}`}
            </button>
          )}
          <button className="btn btn-quiet" disabled={busy} onClick={() => void restore()}>
            구매 복원
          </button>
        </div>
      ) : null}
    </section>
  );
}
