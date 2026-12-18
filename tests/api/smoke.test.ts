import { describe, expect, it } from "vitest";
import { ROLES } from "./helpers/config";
import { clientFor } from "./helpers/sessions";

describe("infraestructura de pruebas de API", () => {
  it.each(ROLES)("la sesión compartida del usuario %s funciona", async (role) => {
    const res = await clientFor(role).get("/api/profiles");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it("el catálogo global de alimentos está sembrado", async () => {
    const res = await clientFor("A").get<{ id: string; userId: string | null }[]>("/api/foods");

    expect(res.status).toBe(200);
    expect(res.body.filter((f) => f.userId === null).length).toBeGreaterThan(50);
  });
});
