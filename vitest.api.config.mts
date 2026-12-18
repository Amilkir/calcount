import { defineConfig } from "vitest/config";

// Config aparte de la de unit tests: otro include, otro arranque, otros tiempos.
export default defineConfig({
  test: {
    include: ["tests/api/**/*.test.ts"],
    globalSetup: ["tests/api/global-setup.ts"],
    // La primera petición a cada ruta compila en `next dev`: hace falta margen.
    testTimeout: 60_000,
    hookTimeout: 180_000,
    // Una sola base compartida y un rate limit por IP: los archivos corren uno tras otro.
    fileParallelism: false,
  },
});
