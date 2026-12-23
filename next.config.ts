import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import path from "node:path";

const nextConfig: NextConfig = {
  // Cada servidor de pruebas (api, e2e) usa su propia carpeta de build: `next dev` bloquea
  // `<distDir>/dev/lock`, así que compartir `.next` impide tenerlos junto al `npm run dev`.
  distDir: process.env.CALCOUNT_DIST_DIR ?? ".next",
  experimental: {
    agentUpgrade: "security",
  },
};

// Expone los bindings de Cloudflare (D1) a `next dev`.
// Guardamos el estado persistente en `node_modules/.cache` para evitar que el
// file watcher de Turbopack/Next.js detecte escrituras de SQLite en `.wrangler` y entre en un bucle infinito de recargas.
// Las pruebas de API arrancan su propio servidor con CALCOUNT_WRANGLER_CONFIG y
// CALCOUNT_STATE_DIR para usar otra base de datos y otras variables (sin RESEND_API_KEY),
// sin tocar la D1 de desarrollo. Sin estas variables el comportamiento es el de siempre.
if (process.env.NODE_ENV !== "production") {
  initOpenNextCloudflareForDev({
    ...(process.env.CALCOUNT_WRANGLER_CONFIG
      ? { configPath: path.resolve(process.cwd(), process.env.CALCOUNT_WRANGLER_CONFIG) }
      : {}),
    persist: {
      path: path.resolve(
        process.cwd(),
        process.env.CALCOUNT_STATE_DIR ?? "node_modules/.cache/wrangler/state/v3"
      ),
    },
  });
}

export default nextConfig;
