import { describe, expect, it } from "vitest";
import { anonymous } from "./helpers/client";

describe("autenticación: rutas protegidas sin sesión", () => {
  it("GET /api/profiles sin sesión responde 401 con el mensaje de error", async () => {
    const client = anonymous();

    const response = await client.get<{ error: string }>("/api/profiles");
    expect(response.status).toBe(401);
    expect(response.body.error).toBe("No autenticado.");
  });
});
