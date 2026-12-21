import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "bf.nexo.client",
  appName: "NEXO",
  webDir: "dist",
  bundledWebRuntime: false,
  android: {
    backgroundColor: "#FFFFFF",
  },
};

export default config;
