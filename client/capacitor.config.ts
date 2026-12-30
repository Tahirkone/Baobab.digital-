import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "bf.nexo.client",
  appName: "NEXO",
  webDir: "dist",
  bundledWebRuntime: false,
  android: { backgroundColor: "#FFFFFF" },
  plugins: {
    CapacitorHttp: { enabled: true },
    CapacitorUpdater: {
      autoUpdate: "atBackground",
      updateUrl: "https://cyber-client-live.konetahir10.workers.dev/ota/check",
      appReadyTimeout: 10000,
      resetWhenUpdate: true
    }
  }
};
export default config;
