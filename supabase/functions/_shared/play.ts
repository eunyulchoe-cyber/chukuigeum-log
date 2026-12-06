/** Google Play Developer API client (service account). Used only by pass-verify. */

const PLAY_BASE = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
const SCOPE = "https://www.googleapis.com/auth/androidpublisher";

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

export function playConfigured(): boolean {
  return Boolean(Deno.env.get("GOOGLE_PLAY_SA_JSON"));
}

function loadServiceAccount(): ServiceAccount {
  const raw = Deno.env.get("GOOGLE_PLAY_SA_JSON");
  if (!raw) throw new Error("GOOGLE_PLAY_SA_JSON is not set");
  const sa = JSON.parse(raw) as ServiceAccount;
  if (!sa.client_email || !sa.private_key) throw new Error("GOOGLE_PLAY_SA_JSON is malformed");
  return sa;
}

function b64url(data: ArrayBuffer | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signJwt(sa: ServiceAccount): Promise<string> {
  const pem = sa.private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: SCOPE,
    aud: sa.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3300,
  }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claim}`));
  return `${header}.${claim}.${b64url(sig)}`;
}

async function accessToken(): Promise<string> {
  const sa = loadServiceAccount();
  const res = await fetch(sa.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: await signJwt(sa),
    }),
  });
  const data = await res.json().catch(() => ({})) as { access_token?: string };
  if (!res.ok || !data.access_token) throw new Error(`play token ${res.status}`);
  return data.access_token;
}

export class PlayApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** purchases.productsv2.getproductpurchasev2 */
export async function getProductPurchaseV2(packageName: string, purchaseToken: string): Promise<unknown> {
  const at = await accessToken();
  const res = await fetch(`${PLAY_BASE}/${encodeURIComponent(packageName)}/purchases/productsv2/tokens/${encodeURIComponent(purchaseToken)}`, {
    headers: { Authorization: `Bearer ${at}` },
  });
  const text = await res.text();
  if (!res.ok) throw new PlayApiError(`play get ${res.status}: ${text.slice(0, 200)}`, res.status);
  return JSON.parse(text);
}

/** purchases.products.consume: also acknowledges, and lets the same account buy the product again (next event). */
export async function consumeProductPurchase(packageName: string, productId: string, purchaseToken: string): Promise<boolean> {
  const at = await accessToken();
  const res = await fetch(
    `${PLAY_BASE}/${encodeURIComponent(packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:consume`,
    { method: "POST", headers: { Authorization: `Bearer ${at}` } },
  );
  if (res.ok) return true;
  const text = await res.text();
  // Already consumed is fine.
  if (res.status === 400 && /consum/i.test(text)) return true;
  console.error("play consume", res.status, text.slice(0, 200));
  return false;
}
