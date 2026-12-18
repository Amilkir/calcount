import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type ProfileResponse } from "./helpers/profiles";
import { clientFor } from "./helpers/sessions";

// Autorización entre usuarios: B no debe poder leer el perfil de A.
describe("perfiles: aislamiento entre usuarios", () => {
  let clientA: ApiClient;
  let clientB: ApiClient;
  let profileA: ProfileResponse;

  // beforeAll corre UNA vez antes de los tests de este bloque: ahorra logins repetidos
  // (acuérdate del rate limit) sin compartir datos mutables entre tests.
  beforeAll(async () => {
    clientA = clientFor("A");
    clientB = clientFor("B");
    profileA = await ensureProfile(clientA);
  });

  it("B recibe 404 al pedir el perfil de A", async () => {
    // TODO 1: el INTRUSO (B) pide el perfil de la VÍCTIMA (A).
    const response = await clientB.get<{ error: string }>(`/api/profiles/${profileA.id}`);

    // TODO 2
    expect(response.status).toBe(404);

    // TODO 3
    expect(response.body.error).toBe("Perfil no encontrado.");
  });

  it("la respuesta para un perfil ajeno es idéntica a la de un perfil que no existe", async () => {
    // TODO 4: dos peticiones de B: una a un id que existe pero es de A, otra a un id inventado.
    const foreign = await clientB.get(`/api/profiles/${profileA.id}`);
    const missing = await clientB.get("/api/profiles/no-existe");

    // TODO 5: si fueran distintas, un atacante podría distinguir "existe pero es ajeno" de "no existe".
    expect(foreign.status).toBe(missing.status);
    expect(foreign.body).toEqual(missing.body);
  });

  it("la respuesta de error no filtra datos del perfil de A", async () => {
    // TODO 6: se busca el NOMBRE del perfil (un dato), no el id (que B ya conoce: lo puso en la URL).
    const response = await clientB.get(`/api/profiles/${profileA.id}`);

    expect(JSON.stringify(response.body)).not.toContain(profileA.name);
  });
});
