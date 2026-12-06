/**
 * Capacitor bridge without npm imports. Inside the Android app the WebView injects `window.Capacitor`
 * (native runtime); in a browser it does not exist. Using the global keeps the GitHub Pages build free of
 * native dependencies (the Capacitor project lives in /native).
 */
type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  registerPlugin?: <T>(name: string) => T;
};

function cap(): CapacitorGlobal | undefined {
  return (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/** True inside the Android app (Capacitor WebView), false in a browser / installed PWA. */
export function isNative(): boolean {
  return cap()?.isNativePlatform?.() === true;
}

const cache = new Map<string, unknown>();

/** Native plugin proxy by name, or null in a browser. */
export function nativePlugin<T>(name: string): T | null {
  const c = cap();
  if (!c?.registerPlugin || !isNative()) return null;
  if (!cache.has(name)) cache.set(name, c.registerPlugin<T>(name));
  return cache.get(name) as T;
}

/** Public web address that guests open from the QR code. The app itself runs on https://localhost. */
export const PUBLIC_WEB_BASE = "https://eunyulchoe-cyber.github.io/chukuigeum-log/";

export function publicBase(): string {
  return isNative() ? PUBLIC_WEB_BASE : new URL(import.meta.env.BASE_URL, location.href).href;
}

// ---- Minimal typings for the plugins we call ----
export type FilesystemPlugin = {
  writeFile(o: { path: string; data: string; directory: "CACHE" | "DOCUMENTS" | "DATA" }): Promise<{ uri: string }>;
};
export type SharePlugin = {
  share(o: { title?: string; dialogTitle?: string; files?: string[] }): Promise<unknown>;
};
export type BrowserPlugin = {
  open(o: { url: string; presentationStyle?: string }): Promise<void>;
  close(): Promise<void>;
};
export type AppPlugin = {
  addListener(event: "appUrlOpen", cb: (e: { url: string }) => void): Promise<{ remove(): Promise<void> }>;
  getLaunchUrl(): Promise<{ url?: string } | undefined>;
};
export type AdMobPlugin = {
  initialize(o: { initializeForTesting?: boolean; maxAdContentRating?: string }): Promise<void>;
  requestConsentInfo(): Promise<{ status: string; isConsentFormAvailable?: boolean; canRequestAds: boolean }>;
  showConsentForm(): Promise<unknown>;
  showBanner(o: { adId: string; adSize?: string; position?: string; margin?: number; isTesting?: boolean }): Promise<void>;
  removeBanner(): Promise<void>;
  prepareInterstitial(o: { adId: string; isTesting?: boolean }): Promise<unknown>;
  showInterstitial(): Promise<void>;
};

/** @capgo/native-purchases (Google Play Billing). Only the calls we use. */
export type PlayProduct = { identifier: string; title?: string; price: number; priceString: string; currencyCode?: string };
export type PlayTransaction = {
  transactionId?: string;
  purchaseToken?: string;
  orderId?: string;
  productIdentifier?: string;
  appAccountToken?: string | null;
};
export type NativePurchasesPlugin = {
  configure(o: { autoFinishTransactions?: boolean }): Promise<void>;
  isBillingSupported(): Promise<{ isBillingSupported: boolean }>;
  getProducts(o: { productIdentifiers: string[]; productType?: string }): Promise<{ products: PlayProduct[] }>;
  purchaseProduct(o: {
    productIdentifier: string;
    productType?: string;
    quantity?: number;
    appAccountToken?: string;
    isConsumable?: boolean;
    autoAcknowledgePurchases?: boolean;
  }): Promise<PlayTransaction>;
  getUnfinishedTransactions(): Promise<{ transactions: PlayTransaction[] }>;
  consumePurchase(o: { purchaseToken: string }): Promise<void>;
};
