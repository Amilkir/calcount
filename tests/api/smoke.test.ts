import { describe, expect, it } from "vitest";
import { ROLES } from "./helpers/config";
import { clientFor } from "./helpers/sessions";

const EXPECTED = {
  ok: 200,
  // Piso del catálogo sembrado por prisma/seed.sql: si baja de aquí, la siembra falló.
  minGlobalFoods: 50,
};

describe("SMOKE · infraestructura de pruebas de API", () => {
  it.each(ROLES)("SMOKE-01 [Contrato] la sesión compartida del usuario %s funciona", async (role) => {
    const res = await clientFor(role).get("/api/profiles");

    expect(res.status).toBe(EXPECTED.ok);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("SMOKE-02 [Contrato] el catálogo global de alimentos está sembrado", async () => {
    const res = await clientFor("A").get<{ id: string; userId: string | null }[]>("/api/foods");

    expect(res.status).toBe(EXPECTED.ok);
    expect(res.body.filter((f) => f.userId === null).length).toBeGreaterThan(EXPECTED.minGlobalFoods);
  });
});
