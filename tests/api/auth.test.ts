import { describe, expect, it } from "vitest";
import { anonymous } from "./helpers/client";

// Tu primer test de API. Versión 2: corregida.
describe("autenticación: rutas protegidas sin sesión", () => {
  it("GET /api/profiles sin sesión responde 401 con el mensaje de error", async () => {
    const client = anonymous();

    // TODO 1: el cliente ya sabe la URL base y manda las cabeceras; solo le damos la ruta.
    const response = await client.get<{ error: string }>("/api/profiles");

    // TODO 2: el estado HTTP.
    expect(response.status).toBe(401);

    // TODO 3: el mensaje está en el CUERPO (body), no en la respuesta directamente.
    expect(response.body.error).toBe("No autenticado.");
  });
});
