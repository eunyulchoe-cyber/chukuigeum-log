import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.majirok.app",
  appName: "맞이록",
  webDir: "../dist",
  backgroundColor: "#F3F3F1",
  android: {
    // Never allow mixed http/https content; the app only talks to https endpoints.
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: true,
      backgroundColor: "#111111",
      androidScaleType: "CENTER_INSIDE",
      showSpinner: false,
    },
  },
};

export default config;
