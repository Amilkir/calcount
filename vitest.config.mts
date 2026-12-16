import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Zona horaria FIJA para todos los tests. date.ts trabaja con la hora local de donde corre, así
// que sin esto los resultados dependerían de la máquina (tu PC vs. el CI, que corre en UTC).
// America/New_York se eligió porque tiene horario de verano (DST): es la única forma de probar
// que addDays no se rompe en los cambios de hora (8-mar y 1-nov de 2026).
// Se asigna aquí, en el proceso principal, antes de que Vitest arranque los workers.
process.env.TZ = "America/New_York";

export default defineConfig({
  resolve: {
    // Espeja el alias "@/*" de tsconfig.json para que los tests importen igual que la app.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // Solo la capa unitaria vive aquí; api y e2e tendrán su propia configuración.
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts"],
      reporter: ["text", "html"],
    },
  },
});
