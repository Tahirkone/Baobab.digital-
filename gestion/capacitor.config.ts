import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "bf.nexo.gestion",
  appName: "NEXO GESTION",
  webDir: "dist",
  bundledWebRuntime: false,
  plugins: {
    CapacitorHttp: { enabled: true },
  },
};

export default config;
