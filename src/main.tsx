import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { initHaptics } from "./lib/haptic";
import { isNative } from "./lib/platform";
import "./styles.css";

// The Android app ships its own assets; a service worker would only fight app updates.
if (!isNative()) registerSW({ immediate: true });
initHaptics();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
