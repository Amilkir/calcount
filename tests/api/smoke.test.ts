import { describe, expect, it } from "vitest";
import { clientFor } from "./helpers/sessions";

// Humo (smoke): comprueba que la INFRAESTRUCTURA funciona, no la lógica de negocio.
// Si este archivo falla, el problema es el entorno (servidor, base, sesiones), no la app.
describe("infraestructura de pruebas de API", () => {
  it.each(["A", "B", "C"] as const)("las sesiones compartidas del usuario %s funcionan", async (user) => {
    const res = await clientFor(user).get("/api/profiles");
    expect(res.status).toBe(200);
    // No se asume el CONTENIDO (otros tests pueden haber creado el perfil): solo que sea una lista.
    expect(Array.isArray(res.body)).toBe(true);
  });
});
