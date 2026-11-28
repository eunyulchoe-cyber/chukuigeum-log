import adsConfig from "../../ads.config.json";
import type { EventRecord } from "./types";
import { isAdFree } from "./entitlement";
import { todaySeoul } from "./format";
import { isNative, nativePlugin, type AdMobPlugin } from "./platform";

/**
 * Ad policy for 맞이록. Ads are a quiet extra for the host AFTER the event, never part of the
 * moment itself:
 *   - Android app only (never on the web / PWA / guest QR pages)
 *   - only 결혼·돌·칠순 events — never 부의(장례) or 기타
 *   - only once the event date has passed
 *   - only on the host's ledger screen (banner) and after an Excel export (interstitial, capped)
 *   - never on reception, filming, 손님용 QR, guest upload, onboarding
 *   - an event with the ad-free pass shows none
 * IDs live in /ads.config.json (test IDs until you fill `live`).
 */
const ids = adsConfig.useTestAds ? adsConfig.test : adsConfig.live;
const LAST_KEY = "majirok:ads:interstitial";

export function adsAllowed(event: Pick<EventRecord, "id" | "type" | "date"> | null | undefined): boolean {
  if (!isNative() || !adsConfig.enabled || !event) return false;
  if (!ids.banner || !ids.interstitial) return false;
  if (!(adsConfig.policy.allowedEventTypes as string[]).includes(event.type)) return false;
  if (!(event.date < todaySeoul())) return false;
  if (isAdFree(event.id)) return false;
  return true;
}

// NOTE: never resolve a promise with the plugin proxy itself — Capacitor proxies throw on `.then`.
let mod: Promise<boolean> | null = null;

async function init(): Promise<boolean> {
  if (!mod) {
    mod = (async () => {
      const AdMob = nativePlugin<AdMobPlugin>("AdMob");
      if (!AdMob) return false;
      try {
        // EEA/UK/CH consent (UMP). Korea shows nothing; this keeps the app compliant if installed abroad.
        try {
          const info = await AdMob.requestConsentInfo();
          if (info.isConsentFormAvailable && info.status === "REQUIRED") await AdMob.showConsentForm();
        } catch {
          /* consent is best effort */
        }
        await AdMob.initialize({
          initializeForTesting: adsConfig.useTestAds,
          maxAdContentRating: "General",
        });
        return true;
      } catch {
        return false;
      }
    })();
  }
  return mod;
}

let bannerShown = false;

export async function showLedgerBanner(event: EventRecord): Promise<void> {
  if (!adsAllowed(event) || bannerShown) return;
  if (!(await init())) return;
  const m = nativePlugin<AdMobPlugin>("AdMob");
  if (!m) return;
  try {
    await m.showBanner({
      adId: ids.banner,
      adSize: "ADAPTIVE_BANNER",
      position: "BOTTOM_CENTER",
      margin: 0,
      isTesting: adsConfig.useTestAds,
    });
    bannerShown = true;
  } catch {
    /* no fill / offline: show nothing */
  }
}

export async function hideLedgerBanner(): Promise<void> {
  if (!bannerShown) return;
  bannerShown = false;
  await init();
  try {
    await nativePlugin<AdMobPlugin>("AdMob")?.removeBanner();
  } catch {
    /* ignore */
  }
}

function readLog(): { last: number; day: string; count: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(LAST_KEY) || "{}");
    return { last: Number(raw.last) || 0, day: String(raw.day || ""), count: Number(raw.count) || 0 };
  } catch {
    return { last: 0, day: "", count: 0 };
  }
}

/** One interstitial right after a successful Excel export — capped so it never nags. */
export async function maybeShowExportInterstitial(event: EventRecord): Promise<boolean> {
  if (!adsAllowed(event)) return false;
  const now = Date.now();
  const today = todaySeoul();
  const log = readLog();
  const count = log.day === today ? log.count : 0;
  if (now - log.last < adsConfig.policy.interstitialMinGapMinutes * 60_000) return false;
  if (count >= adsConfig.policy.interstitialMaxPerDay) return false;
  if (!(await init())) return false;
  const m = nativePlugin<AdMobPlugin>("AdMob");
  if (!m) return false;
  try {
    await m.prepareInterstitial({ adId: ids.interstitial, isTesting: adsConfig.useTestAds });
    await m.showInterstitial();
    localStorage.setItem(LAST_KEY, JSON.stringify({ last: now, day: today, count: count + 1 }));
    return true;
  } catch {
    return false;
  }
}
