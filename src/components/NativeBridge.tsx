import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { hasPendingPasses, restorePasses } from "../lib/billing";
import { isNative, nativePlugin, type AppPlugin, type BrowserPlugin } from "../lib/platform";

/**
 * Android only. Google Drive consent runs in Chrome Custom Tabs; when it finishes, the server
 * redirects to  majirok://oauth?ok=1&path=/e/<id>/admin  and Android reopens the app here.
 * Nothing secret is in that link — the Drive token stays on the server.
 */
export function NativeBridge() {
  const nav = useNavigate();
  useEffect(() => {
    if (!isNative()) return;
    let off: (() => void) | undefined;
    let dead = false;
    // A pass that was paid but could not be confirmed (server unreachable) is retried on the next start.
    if (hasPendingPasses()) void restorePasses().catch(() => undefined);

    function handle(raw: string | undefined | null) {
      if (!raw || !raw.startsWith("majirok://oauth")) return;
      let u: URL;
      try {
        u = new URL(raw);
      } catch {
        return;
      }
      const path = u.searchParams.get("path") || "/drive-callback";
      const next = new URLSearchParams();
      for (const k of ["ok", "error"]) {
        const v = u.searchParams.get(k);
        if (v) next.set(k, v);
      }
      void nativePlugin<BrowserPlugin>("Browser")?.close().catch(() => undefined);
      nav(`${path.startsWith("/") ? path : "/drive-callback"}?${next.toString()}`, { replace: true });
    }

    void (async () => {
      const App = nativePlugin<AppPlugin>("App");
      if (!App) return;
      const sub = await App.addListener("appUrlOpen", (e) => handle(e.url));
      if (dead) {
        void sub.remove();
        return;
      }
      off = () => void sub.remove();
      const launch = await App.getLaunchUrl();
      handle(launch?.url);
    })();
    return () => {
      dead = true;
      off?.();
    };
  }, [nav]);
  return null;
}
