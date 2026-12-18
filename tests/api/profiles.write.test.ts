import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import { ensureProfile, type ProfileResponse } from "./helpers/profiles";
import { clientFor } from "./helpers/sessions";

// Escrituras sobre perfiles: PATCH y DELETE.
// Se usan los usuarios A y B para los intentos de intrusión (no destructivos si la API funciona bien)
// y el usuario C para lo destructivo legítimo (borrar su propio perfil).

describe("perfiles: B intenta modificar o borrar el perfil de A", () => {
  let clientA: ApiClient;
  let clientB: ApiClient;
  let profileA: ProfileResponse;

  beforeAll(async () => {
    clientA = clientFor("A");
    clientB = clientFor("B");
    profileA = await ensureProfile(clientA);
  });

  it("B recibe 404 al intentar modificar (PATCH) el perfil de A", async () => {
    const response = await clientB.patch<{ error: string }>(`/api/profiles/${profileA.id}`, {
      name: "Hackeado",
    });

    expect(response.status).toBe(404);
    expect(response.body.error).toBe("Perfil no encontrado.");
  });

  // El 404 dice lo que la API RESPONDIÓ, no lo que HIZO: por eso se lee el efecto en la base.
  it("el perfil de A no cambió después del intento de PATCH de B", async () => {
    await clientB.patch(`/api/profiles/${profileA.id}`, { name: "Hackeado" });

    const after = await clientA.get<ProfileResponse>(`/api/profiles/${profileA.id}`);
    expect(after.status).toBe(200);
    expect(after.body.id).toBe(profileA.id);
    expect(after.body.name).toBe(profileA.name);
    expect(after.body.name).not.toBe("Hackeado");
  });

  it("B recibe 404 al intentar borrar (DELETE) el perfil de A", async () => {
    const response = await clientB.delete<{ error: string }>(`/api/profiles/${profileA.id}`);

    expect(response.status).toBe(404);
    expect(response.body.error).toBe("Perfil no encontrado.");
  });

  it("el perfil de A sigue existiendo después del intento de DELETE de B", async () => {
    await clientB.delete(`/api/profiles/${profileA.id}`);

    const after = await clientA.get<ProfileResponse>(`/api/profiles/${profileA.id}`);
    expect(after.status).toBe(200);
    expect(after.body.id).toBe(profileA.id);
    expect(after.body.name).toBe(profileA.name);
  });
});

describe("perfiles: el dueño (usuario C) modifica y borra su propio perfil", () => {
  let clientC: ApiClient;

  beforeAll(() => {
    clientC = clientFor("C");
  });

  // ensureProfile en CADA test (no en beforeAll): el DELETE deja a C sin perfil, y un test no
  // puede suponer qué dejó el anterior.
  it("C modifica su perfil con PATCH y el cambio queda guardado", async () => {
    const profile = await ensureProfile(clientC);

    const patched = await clientC.patch<ProfileResponse>(`/api/profiles/${profile.id}`, {
      name: "Nombre editado por C",
    });
    expect(patched.status).toBe(200);
    expect(patched.body.name).toBe("Nombre editado por C");

    // La respuesta dice lo que la API respondió; el GET confirma lo que quedó guardado.
    const reread = await clientC.get<ProfileResponse>(`/api/profiles/${profile.id}`);
    expect(reread.body.name).toBe("Nombre editado por C");
  });

  it("C borra su perfil con DELETE y después ya no lo encuentra (404)", async () => {
    const profile = await ensureProfile(clientC);

    const deleted = await clientC.delete<{ ok: boolean }>(`/api/profiles/${profile.id}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ ok: true });

    const reread = await clientC.get<{ error: string }>(`/api/profiles/${profile.id}`);
    expect(reread.status).toBe(404);
    expect(reread.body.error).toBe("Perfil no encontrado.");
  });

  // Prisma lanza una excepción al borrar algo que no existe: si el filtro de autorización
  // desapareciera, este segundo DELETE daría 500 en lugar de 404.
  it("un segundo DELETE del mismo perfil responde 404 y no un error del servidor", async () => {
    const profile = await ensureProfile(clientC);
    await clientC.delete(`/api/profiles/${profile.id}`);

    const again = await clientC.delete<{ error: string }>(`/api/profiles/${profile.id}`);
    expect(again.status).toBe(404);
    expect(again.body.error).toBe("Perfil no encontrado.");
  });
});
