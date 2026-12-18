import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { clientFor } from "./helpers/sessions";

describe("perfiles: aislamiento entre usuarios", () => {
  let clientA: ApiClient;
  let clientB: ApiClient;
  let profileA: ProfileResponse;

  beforeAll(async () => {
    clientA = clientFor("A");
    clientB = clientFor("B");
    profileA = await ensureProfile(clientA);
  });

  it("B recibe 404 al pedir el perfil de A", async () => {
    const res = await clientB.get<ErrorBody>(`/api/profiles/${profileA.id}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Perfil no encontrado.");
  });

  it("la respuesta para un perfil ajeno es idéntica a la de un perfil inexistente", async () => {
    const foreign = await clientB.get(`/api/profiles/${profileA.id}`);
    const missing = await clientB.get("/api/profiles/no-existe");

    expect(foreign.status).toBe(missing.status);
    expect(foreign.body).toEqual(missing.body);
  });

  it("la respuesta de error no filtra datos del perfil de A", async () => {
    const res = await clientB.get(`/api/profiles/${profileA.id}`);

    expect(JSON.stringify(res.body)).not.toContain(profileA.name);
  });

  it("el listado de B no incluye el perfil de A", async () => {
    const res = await clientB.get<ProfileResponse[]>("/api/profiles");

    expect(res.body.map((p) => p.id)).not.toContain(profileA.id);
  });
});
