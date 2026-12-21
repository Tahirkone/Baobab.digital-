import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "bf.nexo.client",
  appName: "NEXO",
  webDir: "dist",
  bundledWebRuntime: false,
  android: {
    backgroundColor: "#FFFFFF",
  },
  // Les requêtes Supabase dans Android passent par la couche HTTP native,
  // afin d’éviter les blocages CORS propres à WebView.
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
