import { beforeAll, describe, expect, it } from "vitest";
import type { ApiClient } from "./helpers/client";
import {
  deleteProfile,
  ensureProfile,
  recreateProfile,
  validProfileBody,
  type ErrorBody,
  type ProfileResponse,
} from "./helpers/data";
import { utcDateKey } from "./helpers/dates";
import { clientFor } from "./helpers/sessions";

const EXPECTED = {
  status: { ok: 200, created: 201, badRequest: 400, notFound: 404, conflict: 409 },
  messages: {
    incomplete: "Datos de perfil inválidos o incompletos.",
    notFound: "Perfil no encontrado.",
    alreadyHasProfile: "Tu cuenta ya tiene un perfil.",
    name: "Nombre inválido.",
    sports: "Deportes inválidos.",
    supplements: "Suplementos inválidos.",
    invalidField: (label: string) => `${label} inválido.`,
  },
  // Hombre, 30 años, 175 cm, 80 kg, actividad moderada, mantenimiento (cálculo a mano):
  //   BMR = 10·80 + 6.25·175 − 5·30 + 5 = 1748.75 → 1749; TDEE = 1748.75 × 1.2 = 2098.5 → 2099;
  //   agua = 80 kg × 35 ml = 2800 ml.
  created: {
    profile: { name: "Perfil de prueba", sex: "MALE", age: 30, weightKg: 80, goal: "MAINTENANCE" },
    targets: { bmr: 1749, tdee: 2099, maintenanceCalories: 2099, goalCalories: 2099, waterMl: 2800 },
    deficitGoalKcal: 1679,
  },
  // 90 kg: BMR = 10·90 + 6.25·175 − 5·30 + 5 = 1848.75 → 1849.
  heavier: { weightKg: 90, bmr: 1849 },
  imposed: { id: "id-impuesto", userId: "usuario-impuesto", isAdmin: true },
  secondProfileName: "Segundo",
  newName: "Nuevo nombre",
  maxNameLength: 50,
  requiredFields: ["name", "sex", "age", "heightCm", "weightKg", "activityLevel", "goal"],
  nullableRejected: ["name", "sex", "age", "goal"],
  badBodies: [
    ["cuerpo vacío", {}],
    ["cuerpo nulo", null],
    ["texto", "perfil"],
  ] as [string, unknown][],
};

const { status, messages } = EXPECTED;

describe("PROFILE · creación", () => {
  let client: ApiClient;

  const create = (body: unknown) => client.post<ProfileResponse & ErrorBody>("/api/profiles", body);

  beforeAll(() => {
    client = clientFor("F");
  });

  it("PROFILE-01 [Contrato] crea el perfil con 201 y calcula las metas (hombre, 30 años, 175 cm, 80 kg, actividad moderada)", async () => {
    await deleteProfile(client);
    const res = await create(validProfileBody());

    expect(res.status).toBe(status.created);
    expect(res.body).toMatchObject(EXPECTED.created.profile);
    expect(res.body.targets).toMatchObject(EXPECTED.created.targets);
  });

  it("PROFILE-02 [Regla de negocio] la meta de déficit queda por debajo del mantenimiento", async () => {
    await deleteProfile(client);
    const res = await create(validProfileBody({ goal: "DEFICIT" }));

    expect(res.body.targets.goalCalories).toBeCloseTo(EXPECTED.created.deficitGoalKcal, -1);
    expect(res.body.targets.goalCalories).toBeLessThan(res.body.targets.maintenanceCalories);
  });

  it("PROFILE-03 [Regla de negocio] la meta de superávit queda por encima del mantenimiento", async () => {
    await deleteProfile(client);
    const res = await create(validProfileBody({ goal: "SURPLUS" }));

    expect(res.body.targets.goalCalories).toBeGreaterThan(res.body.targets.maintenanceCalories);
  });

  it("PROFILE-04 [Contrato] el perfil creado aparece en el listado y se puede leer por id", async () => {
    await deleteProfile(client);
    const created = await create(validProfileBody());

    const list = await client.get<ProfileResponse[]>("/api/profiles");
    const one = await client.get<ProfileResponse>(`/api/profiles/${created.body.id}`);

    expect(list.body.map((p) => p.id)).toEqual([created.body.id]);
    expect(one.status).toBe(status.ok);
    expect(one.body.id).toBe(created.body.id);
  });

  it("PROFILE-05 [Regla de negocio] una cuenta con perfil recibe 409 al crear otro y el original no cambia", async () => {
    const original = await recreateProfile(client);
    const res = await create(validProfileBody({ name: EXPECTED.secondProfileName }));

    expect(res.status).toBe(status.conflict);
    expect(res.body.error).toBe(messages.alreadyHasProfile);
    const list = await client.get<ProfileResponse[]>("/api/profiles");
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ id: original.id, name: original.name });
  });

  it("PROFILE-06 [Seguridad] ignora id, userId y campos desconocidos enviados por el cliente", async () => {
    await deleteProfile(client);
    const res = await create(validProfileBody(EXPECTED.imposed));

    expect(res.status).toBe(status.created);
    expect(res.body.id).not.toBe(EXPECTED.imposed.id);
    expect(res.body.userId).not.toBe(EXPECTED.imposed.userId);
    expect(res.body).not.toHaveProperty("isAdmin");
  });

  describe("campos obligatorios", () => {
    it.each(EXPECTED.requiredFields)("PROFILE-07 [Validación] rechaza si falta %s", async (field) => {
      await deleteProfile(client);
      const res = await create(validProfileBody({ [field]: undefined }));

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.incomplete);
      expect((await client.get<ProfileResponse[]>("/api/profiles")).body).toEqual([]);
    });

    it.each(EXPECTED.nullableRejected)("PROFILE-08 [Validación] rechaza si %s es nulo", async (field) => {
      await deleteProfile(client);
      const res = await create(validProfileBody({ [field]: null }));

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.incomplete);
    });

    it.each(EXPECTED.badBodies)("PROFILE-09 [Validación] rechaza: %s", async (_caso, body) => {
      await deleteProfile(client);
      const res = await create(body);

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.incomplete);
    });

    it("PROFILE-10 [Validación] responde 400 ante un JSON mal formado", async () => {
      await deleteProfile(client);
      const res = await client.raw("POST", "/api/profiles", "{no es json");

      expect(res.status).toBe(status.badRequest);
    });
  });
});

describe("PROFILE · validación de campos (PATCH)", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  const patch = (body: unknown) => client.patch<ProfileResponse & ErrorBody>(`/api/profiles/${profile.id}`, body);

  beforeAll(async () => {
    client = clientFor("F");
    profile = await recreateProfile(client);
  }, 120_000);

  const numeric: { field: string; label: string; min: number; max: number; integer?: boolean; nullable?: boolean }[] = [
    { field: "age", label: "Edad", min: 1, max: 120, integer: true },
    { field: "heightCm", label: "Altura", min: 50, max: 250 },
    { field: "weightKg", label: "Peso", min: 20, max: 400 },
    { field: "bodyFatPct", label: "Porcentaje de grasa corporal", min: 0, max: 100, nullable: true },
    { field: "neckCm", label: "Cuello", min: 10, max: 100, nullable: true },
    { field: "waistCm", label: "Cintura", min: 30, max: 200, nullable: true },
    { field: "hipCm", label: "Cadera", min: 30, max: 200, nullable: true },
    { field: "adjustmentPct", label: "Porcentaje de ajuste", min: 1, max: 50, nullable: true },
    { field: "weeklyRateKg", label: "Ritmo semanal", min: 0.05, max: 1.5, nullable: true },
    { field: "targetWeightKg", label: "Peso objetivo", min: 20, max: 400, nullable: true },
    { field: "dailySteps", label: "Pasos diarios", min: 0, max: 60000, integer: true, nullable: true },
    { field: "workoutsPerWeek", label: "Entrenamientos por semana", min: 0, max: 14, integer: true, nullable: true },
    { field: "workoutMinutes", label: "Duración del entrenamiento", min: 0, max: 300, integer: true, nullable: true },
    { field: "proteinPerKg", label: "Proteína por kg", min: 0.8, max: 3.5, nullable: true },
    { field: "sleepHours", label: "Horas de sueño", min: 1, max: 12, nullable: true },
  ];

  describe.each(numeric)("$field ($min a $max)", ({ field, label, min, max, integer, nullable }) => {
    const gap = integer ? 1 : 0.01;
    const invalid = messages.invalidField(label);

    it.each([
      ["mínimo", min],
      ["máximo", max],
    ])("PROFILE-11 [Borde] acepta el %s", async (_borde, value) => {
      const res = await patch({ [field]: value });

      expect(res.status).toBe(status.ok);
      expect(res.body[field]).toBe(value);
    });

    it.each([
      ["justo por debajo del mínimo", min - gap],
      ["justo por encima del máximo", max + gap],
      ["texto", String(min)],
      ["booleano", true],
    ])("PROFILE-12 [Validación] rechaza %s", async (_caso, value) => {
      const res = await patch({ [field]: value });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(invalid);
    });

    if (integer) {
      it("PROFILE-13 [Validación] rechaza un decimal", async () => {
        const res = await patch({ [field]: min + 0.5 });

        expect(res.status).toBe(status.badRequest);
        expect(res.body.error).toBe(invalid);
      });
    }

    if (nullable) {
      it("PROFILE-14 [Contrato] acepta null para borrar el valor", async () => {
        const res = await patch({ [field]: null });

        expect(res.status).toBe(status.ok);
        expect(res.body[field]).toBeNull();
      });
    } else {
      it("PROFILE-14 [Validación] rechaza null", async () => {
        const res = await patch({ [field]: null });

        expect(res.status).toBe(status.badRequest);
        expect(res.body.error).toBe(invalid);
      });
    }
  });

  it.each([
    ["7.5 (múltiplo de 0.5)", 7.5, status.ok],
    ["7.3 (no es múltiplo de 0.5)", 7.3, status.badRequest],
  ])("PROFILE-15 [Borde] horas de sueño solo de a media hora: %s", async (_caso, hours, expected) => {
    const res = await patch({ sleepHours: hours });

    expect(res.status).toBe(expected);
    if (expected === status.badRequest) expect(res.body.error).toBe(messages.invalidField("Horas de sueño"));
  });

  const enums: { field: string; label: string; valid: string; nullable?: boolean }[] = [
    { field: "sex", label: "Sexo", valid: "FEMALE" },
    { field: "activityLevel", label: "Nivel de actividad", valid: "ACTIVE" },
    { field: "goal", label: "Meta", valid: "SURPLUS" },
    { field: "stressLevel", label: "Nivel de estrés", valid: "LOW", nullable: true },
  ];

  describe.each(enums)("$field", ({ field, label, valid, nullable }) => {
    it("PROFILE-16 [Contrato] acepta un valor del catálogo", async () => {
      const res = await patch({ [field]: valid });

      expect(res.status).toBe(status.ok);
      expect(res.body[field]).toBe(valid);
    });

    it.each([
      ["valor desconocido", "OTRO"],
      ["minúsculas", valid.toLowerCase()],
      ["número", 1],
    ])("PROFILE-17 [Validación] rechaza %s", async (_caso, value) => {
      const res = await patch({ [field]: value });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.invalidField(label));
    });

    if (nullable) {
      it("PROFILE-18 [Contrato] acepta null", async () => expect((await patch({ [field]: null })).status).toBe(status.ok));
    }
  });

  it.each(["adaptiveTdee", "showWeightChart"])("PROFILE-19 [Validación] %s solo acepta booleanos", async (field) => {
    expect((await patch({ [field]: false })).status).toBe(status.ok);
    const res = await patch({ [field]: "false" });

    expect(res.status).toBe(status.badRequest);
  });

  describe("nombre", () => {
    const longest = "a".repeat(EXPECTED.maxNameLength);

    it("PROFILE-20 [Borde] acepta 50 caracteres y recorta los espacios", async () => {
      const res = await patch({ name: `  ${longest}  ` });

      expect(res.status).toBe(status.ok);
      expect(res.body.name).toBe(longest);
    });

    it.each([
      ["51 caracteres", `${longest}a`],
      ["vacío", ""],
      ["solo espacios", "   "],
      ["número", 5],
      ["nulo", null],
    ])("PROFILE-21 [Validación] rechaza el nombre: %s", async (_caso, name) => {
      const res = await patch({ name });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(messages.name);
    });
  });

  describe("planes de deportes y suplementos", () => {
    it.each([
      ["deportes", "sports", messages.sports],
      ["suplementos", "supplements", messages.supplements],
    ])("PROFILE-22 [Validación] rechaza un plan de %s con un valor que no es lista", async (_caso, field, error) => {
      const res = await patch({ [field]: "texto" });

      expect(res.status).toBe(status.badRequest);
      expect(res.body.error).toBe(error);
    });

    it("PROFILE-23 [Contrato] acepta una lista vacía de deportes y de suplementos", async () => {
      const res = await patch({ sports: [], supplements: [] });

      expect(res.status).toBe(status.ok);
    });
  });

  it("PROFILE-24 [Efecto lateral] un PATCH rechazado no modifica ningún campo, ni siquiera los válidos del mismo cuerpo", async () => {
    const before = (await client.get<ProfileResponse>(`/api/profiles/${profile.id}`)).body;
    const res = await patch({ name: "Cambiado", age: 500 });

    expect(res.status).toBe(status.badRequest);
    const after = (await client.get<ProfileResponse>(`/api/profiles/${profile.id}`)).body;
    expect(after.name).toBe(before.name);
    expect(after.age).toBe(before.age);
  });
});

describe("PROFILE · actualización y borrado", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  const patch = (body: unknown, id = profile.id) =>
    client.patch<ProfileResponse & ErrorBody>(`/api/profiles/${id}`, body);

  beforeAll(() => {
    client = clientFor("F");
  });

  it("PROFILE-25 [Regla de negocio] un cambio de peso recalcula las metas (90 kg: BMR 1849)", async () => {
    profile = await recreateProfile(client);
    const res = await patch({ weightKg: EXPECTED.heavier.weightKg });

    expect(res.status).toBe(status.ok);
    expect(res.body.targets.bmr).toBe(EXPECTED.heavier.bmr);
    expect(res.body.targets.maintenanceCalories).toBeGreaterThan(profile.targets.maintenanceCalories);
  });

  it("PROFILE-26 [Contrato] solo cambia los campos enviados", async () => {
    profile = await recreateProfile(client);
    const res = await patch({ name: EXPECTED.newName });

    expect(res.body).toMatchObject({ ...EXPECTED.created.profile, name: EXPECTED.newName });
  });

  it("PROFILE-27 [Contrato] un cuerpo vacío no cambia nada", async () => {
    profile = await recreateProfile(client);
    const res = await patch({});

    expect(res.status).toBe(status.ok);
    expect(res.body).toMatchObject({ name: profile.name, weightKg: EXPECTED.created.profile.weightKg });
  });

  it("PROFILE-28 [Seguridad] ignora id y userId enviados por el cliente", async () => {
    profile = await recreateProfile(client);
    const res = await patch({ id: "otro", userId: "otro-usuario", name: "Mismo perfil" });

    expect(res.status).toBe(status.ok);
    expect(res.body).toMatchObject({ id: profile.id, userId: profile.userId, name: "Mismo perfil" });
  });

  it("PROFILE-29 [Contrato] responde 404 si el perfil no existe", async () => {
    profile = await recreateProfile(client);
    const res = await patch({ name: "x" }, "no-existe");

    expect(res.status).toBe(status.notFound);
    expect(res.body.error).toBe(messages.notFound);
  });

  // Hallazgo LIM-06 (ver KNOWN-LIMITATIONS.md): a diferencia del POST, un PATCH con JSON mal formado se trata
  // como cuerpo vacío y responde 200 sin cambiar nada, en lugar de 400.
  it("PROFILE-30 [Borde] LIM-06: un PATCH con JSON mal formado responde 200 sin cambios", async () => {
    profile = await recreateProfile(client);
    const res = await client.raw("PATCH", `/api/profiles/${profile.id}`, "{no es json");

    expect(res.status).toBe(status.ok);
    expect((await client.get<ProfileResponse>(`/api/profiles/${profile.id}`)).body.name).toBe(profile.name);
  });

  it("PROFILE-31 [Efecto lateral] al borrar el perfil se eliminan sus registros y ya no se puede leer", async () => {
    profile = await recreateProfile(client);
    const entry = await client.post<{ id: string }>("/api/entries", {
      profileId: profile.id,
      mealSlot: "LUNCH",
      date: utcDateKey(0),
      freeDescription: "Algo",
      calories: 100,
    });
    expect(entry.status).toBe(status.created);

    const res = await client.delete<{ ok: boolean }>(`/api/profiles/${profile.id}`);

    expect(res.status).toBe(status.ok);
    expect(res.body).toEqual({ ok: true });
    expect((await client.get<ErrorBody>(`/api/profiles/${profile.id}`)).status).toBe(status.notFound);
    expect((await client.get<ProfileResponse[]>("/api/profiles")).body).toEqual([]);
    expect((await client.delete(`/api/entries/${entry.body.id}`)).status).toBe(status.notFound);
  });

  it("PROFILE-32 [Regla de negocio] después de borrar el perfil se puede crear uno nuevo", async () => {
    await deleteProfile(client);
    const res = await client.post<ProfileResponse>("/api/profiles", validProfileBody());

    expect(res.status).toBe(status.created);
  });
});

describe("PROFILE · el listado solo incluye los del propio usuario", () => {
  it("PROFILE-33 [Autorización] el listado de B no contiene el perfil de F y viceversa", async () => {
    const f = clientFor("F");
    const b = clientFor("B");
    const profileF = await ensureProfile(f);
    const profileB = await ensureProfile(b);

    const listB = (await b.get<ProfileResponse[]>("/api/profiles")).body.map((p) => p.id);
    const listF = (await f.get<ProfileResponse[]>("/api/profiles")).body.map((p) => p.id);

    expect(listB).toContain(profileB.id);
    expect(listB).not.toContain(profileF.id);
    expect(listF).not.toContain(profileB.id);
  });
});
