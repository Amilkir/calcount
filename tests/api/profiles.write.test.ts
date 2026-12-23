import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type ErrorBody, type ProfileResponse } from "./helpers/data";
import { clientFor } from "./helpers/sessions";

const EXPECTED = {
  status: { ok: 200, notFound: 404 },
  notFoundMessage: "Perfil no encontrado.",
  hackedName: "Hackeado",
  ownerName: "Nombre editado por C",
};

describe("PROFILE · B intenta modificar o borrar el perfil de A", () => {
  let clientA: ApiClient;
  let clientB: ApiClient;
  let profileA: ProfileResponse;

  beforeAll(async () => {
    clientA = clientFor("A");
    clientB = clientFor("B");
    profileA = await ensureProfile(clientA);
  });

  it("PROFILE-38 [Autorización] B recibe 404 al intentar modificar (PATCH) el perfil de A", async () => {
    const res = await clientB.patch<ErrorBody>(`/api/profiles/${profileA.id}`, { name: EXPECTED.hackedName });

    expect(res.status).toBe(EXPECTED.status.notFound);
    expect(res.body.error).toBe(EXPECTED.notFoundMessage);
  });

  it("PROFILE-39 [Efecto lateral] el perfil de A no cambió después del intento de PATCH de B", async () => {
    await clientB.patch(`/api/profiles/${profileA.id}`, { name: EXPECTED.hackedName });

    const after = await clientA.get<ProfileResponse>(`/api/profiles/${profileA.id}`);
    expect(after.status).toBe(EXPECTED.status.ok);
    expect(after.body.id).toBe(profileA.id);
    expect(after.body.name).toBe(profileA.name);
  });

  it("PROFILE-40 [Autorización] B recibe 404 al intentar borrar (DELETE) el perfil de A", async () => {
    const res = await clientB.delete<ErrorBody>(`/api/profiles/${profileA.id}`);

    expect(res.status).toBe(EXPECTED.status.notFound);
    expect(res.body.error).toBe(EXPECTED.notFoundMessage);
  });

  it("PROFILE-41 [Efecto lateral] el perfil de A sigue existiendo después del intento de DELETE de B", async () => {
    await clientB.delete(`/api/profiles/${profileA.id}`);

    const after = await clientA.get<ProfileResponse>(`/api/profiles/${profileA.id}`);
    expect(after.status).toBe(EXPECTED.status.ok);
    expect(after.body.id).toBe(profileA.id);
    expect(after.body.name).toBe(profileA.name);
  });
});

describe("PROFILE · el dueño modifica y borra su propio perfil", () => {
  let clientC: ApiClient;

  beforeAll(() => {
    clientC = clientFor("C");
  });

  // El DELETE deja al usuario sin perfil: cada test asegura el suyo en lugar de suponer el estado previo.
  it("PROFILE-42 [Contrato] C modifica su perfil con PATCH y el cambio queda guardado", async () => {
    const profile = await ensureProfile(clientC);

    const patched = await clientC.patch<ProfileResponse>(`/api/profiles/${profile.id}`, {
      name: EXPECTED.ownerName,
    });
    expect(patched.status).toBe(EXPECTED.status.ok);
    expect(patched.body.name).toBe(EXPECTED.ownerName);

    const reread = await clientC.get<ProfileResponse>(`/api/profiles/${profile.id}`);
    expect(reread.body.name).toBe(EXPECTED.ownerName);
  });

  it("PROFILE-43 [Efecto lateral] C borra su perfil con DELETE y después ya no lo encuentra (404)", async () => {
    const profile = await ensureProfile(clientC);

    const deleted = await clientC.delete<{ ok: boolean }>(`/api/profiles/${profile.id}`);
    expect(deleted.status).toBe(EXPECTED.status.ok);
    expect(deleted.body).toEqual({ ok: true });

    const reread = await clientC.get<ErrorBody>(`/api/profiles/${profile.id}`);
    expect(reread.status).toBe(EXPECTED.status.notFound);
    expect(reread.body.error).toBe(EXPECTED.notFoundMessage);
  });

  // Prisma lanza una excepción al borrar un registro inexistente: sin el filtro de autorización
  // previo, el segundo DELETE daría 500.
  it("PROFILE-44 [Borde] un segundo DELETE del mismo perfil responde 404 y no un error del servidor", async () => {
    const profile = await ensureProfile(clientC);
    await clientC.delete(`/api/profiles/${profile.id}`);

    const again = await clientC.delete<ErrorBody>(`/api/profiles/${profile.id}`);
    expect(again.status).toBe(EXPECTED.status.notFound);
    expect(again.body.error).toBe(EXPECTED.notFoundMessage);
  });
});
