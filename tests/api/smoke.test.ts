import { describe, expect, it } from "vitest";
import { loginAs } from "./helpers/client";
import { USER_A, USER_B } from "./helpers/config";

// Humo (smoke): comprueba que la INFRAESTRUCTURA funciona, no la lógica de negocio.
// Si este archivo falla, el problema es el entorno (servidor, base, usuarios), no la app.
describe("infraestructura de pruebas de API", () => {
  it("los dos usuarios de prueba pueden iniciar sesión y consultar sus perfiles (vacíos)", async () => {
    for (const user of [USER_A, USER_B]) {
      const client = await loginAs(user);
      const res = await client.get("/api/profiles");
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    }
  });
});
