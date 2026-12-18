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

const INCOMPLETE = "Datos de perfil inválidos o incompletos.";

describe("perfiles: creación", () => {
  let client: ApiClient;

  const create = (body: unknown) => client.post<ProfileResponse & ErrorBody>("/api/profiles", body);

  beforeAll(() => {
    client = clientFor("F");
  });

  it("crea el perfil con 201 y calcula las metas (hombre, 30 años, 175 cm, 80 kg, actividad moderada)", async () => {
    await deleteProfile(client);
    const res = await create(validProfileBody());

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: "Perfil de prueba", sex: "MALE", age: 30, weightKg: 80, goal: "MAINTENANCE" });
    expect(res.body.targets).toMatchObject({ bmr: 1749, tdee: 2099, maintenanceCalories: 2099, goalCalories: 2099, waterMl: 2800 });
  });

  it("la meta de déficit queda por debajo del mantenimiento", async () => {
    await deleteProfile(client);
    const res = await create(validProfileBody({ goal: "DEFICIT" }));

    expect(res.body.targets.goalCalories).toBeCloseTo(1679, -1);
    expect(res.body.targets.goalCalories).toBeLessThan(res.body.targets.maintenanceCalories);
  });

  it("la meta de superávit queda por encima del mantenimiento", async () => {
    await deleteProfile(client);
    const res = await create(validProfileBody({ goal: "SURPLUS" }));

    expect(res.body.targets.goalCalories).toBeGreaterThan(res.body.targets.maintenanceCalories);
  });

  it("el perfil creado aparece en el listado y se puede leer por id", async () => {
    await deleteProfile(client);
    const created = await create(validProfileBody());

    const list = await client.get<ProfileResponse[]>("/api/profiles");
    const one = await client.get<ProfileResponse>(`/api/profiles/${created.body.id}`);

    expect(list.body.map((p) => p.id)).toEqual([created.body.id]);
    expect(one.status).toBe(200);
    expect(one.body.id).toBe(created.body.id);
  });

  it("una cuenta con perfil recibe 409 al crear otro y el original no cambia", async () => {
    const original = await recreateProfile(client);
    const res = await create(validProfileBody({ name: "Segundo" }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("Tu cuenta ya tiene un perfil.");
    const list = await client.get<ProfileResponse[]>("/api/profiles");
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ id: original.id, name: original.name });
  });

  it("ignora id, userId y campos desconocidos enviados por el cliente", async () => {
    await deleteProfile(client);
    const res = await create(validProfileBody({ id: "id-impuesto", userId: "usuario-impuesto", isAdmin: true }));

    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe("id-impuesto");
    expect(res.body.userId).not.toBe("usuario-impuesto");
    expect(res.body).not.toHaveProperty("isAdmin");
  });

  describe("campos obligatorios", () => {
    it.each(["name", "sex", "age", "heightCm", "weightKg", "activityLevel", "goal"])("rechaza si falta %s", async (field) => {
      await deleteProfile(client);
      const res = await create(validProfileBody({ [field]: undefined }));

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(INCOMPLETE);
      expect((await client.get<ProfileResponse[]>("/api/profiles")).body).toEqual([]);
    });

    it.each(["name", "sex", "age", "goal"])("rechaza si %s es nulo", async (field) => {
      await deleteProfile(client);
      const res = await create(validProfileBody({ [field]: null }));

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(INCOMPLETE);
    });

    it.each([
      ["cuerpo vacío", {}],
      ["cuerpo nulo", null],
      ["texto", "perfil"],
    ])("rechaza: %s", async (_caso, body) => {
      await deleteProfile(client);
      const res = await create(body);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(INCOMPLETE);
    });

    it("responde 400 ante un JSON mal formado", async () => {
      await deleteProfile(client);
      const res = await client.raw("POST", "/api/profiles", "{no es json");

      expect(res.status).toBe(400);
    });
  });
});

describe("perfiles: validación de campos (PATCH)", () => {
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

    it.each([
      ["mínimo", min],
      ["máximo", max],
    ])("acepta el %s", async (_borde, value) => {
      const res = await patch({ [field]: value });

      expect(res.status).toBe(200);
      expect(res.body[field]).toBe(value);
    });

    it.each([
      ["justo por debajo del mínimo", min - gap],
      ["justo por encima del máximo", max + gap],
      ["texto", String(min)],
      ["booleano", true],
    ])("rechaza %s", async (_caso, value) => {
      const res = await patch({ [field]: value });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(`${label} inválido.`);
    });

    if (integer) {
      it("rechaza un decimal", async () => {
        const res = await patch({ [field]: min + 0.5 });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe(`${label} inválido.`);
      });
    }

    if (nullable) {
      it("acepta null para borrar el valor", async () => {
        const res = await patch({ [field]: null });

        expect(res.status).toBe(200);
        expect(res.body[field]).toBeNull();
      });
    } else {
      it("rechaza null", async () => {
        const res = await patch({ [field]: null });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe(`${label} inválido.`);
      });
    }
  });

  describe("horas de sueño: solo de a media hora", () => {
    it("acepta 7.5", async () => expect((await patch({ sleepHours: 7.5 })).status).toBe(200));
    it("rechaza 7.3", async () => {
      const res = await patch({ sleepHours: 7.3 });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Horas de sueño inválido.");
    });
  });

  const enums: { field: string; label: string; valid: string; nullable?: boolean }[] = [
    { field: "sex", label: "Sexo", valid: "FEMALE" },
    { field: "activityLevel", label: "Nivel de actividad", valid: "ACTIVE" },
    { field: "goal", label: "Meta", valid: "SURPLUS" },
    { field: "stressLevel", label: "Nivel de estrés", valid: "LOW", nullable: true },
  ];

  describe.each(enums)("$field", ({ field, label, valid, nullable }) => {
    it("acepta un valor del catálogo", async () => {
      const res = await patch({ [field]: valid });

      expect(res.status).toBe(200);
      expect(res.body[field]).toBe(valid);
    });

    it.each([
      ["valor desconocido", "OTRO"],
      ["minúsculas", valid.toLowerCase()],
      ["número", 1],
    ])("rechaza %s", async (_caso, value) => {
      const res = await patch({ [field]: value });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(`${label} inválido.`);
    });

    if (nullable) {
      it("acepta null", async () => expect((await patch({ [field]: null })).status).toBe(200));
    }
  });

  it.each(["adaptiveTdee", "showWeightChart"])("%s solo acepta booleanos", async (field) => {
    expect((await patch({ [field]: false })).status).toBe(200);
    const res = await patch({ [field]: "false" });

    expect(res.status).toBe(400);
  });

  describe("nombre", () => {
    it("acepta 50 caracteres y recorta los espacios", async () => {
      const res = await patch({ name: `  ${"a".repeat(50)}  ` });

      expect(res.status).toBe(200);
      expect(res.body.name).toBe("a".repeat(50));
    });

    it.each([
      ["51 caracteres", "a".repeat(51)],
      ["vacío", ""],
      ["solo espacios", "   "],
      ["número", 5],
      ["nulo", null],
    ])("rechaza: %s", async (_caso, name) => {
      const res = await patch({ name });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Nombre inválido.");
    });
  });

  describe("planes de deportes y suplementos", () => {
    it.each([
      ["deportes", "sports", "Deportes inválidos."],
      ["suplementos", "supplements", "Suplementos inválidos."],
    ])("rechaza un plan de %s con un valor que no es lista", async (_caso, field, error) => {
      const res = await patch({ [field]: "texto" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(error);
    });

    it("acepta una lista vacía de deportes y de suplementos", async () => {
      const res = await patch({ sports: [], supplements: [] });

      expect(res.status).toBe(200);
    });
  });

  it("un PATCH rechazado no modifica ningún campo, ni siquiera los válidos del mismo cuerpo", async () => {
    const before = (await client.get<ProfileResponse>(`/api/profiles/${profile.id}`)).body;
    const res = await patch({ name: "Cambiado", age: 500 });

    expect(res.status).toBe(400);
    const after = (await client.get<ProfileResponse>(`/api/profiles/${profile.id}`)).body;
    expect(after.name).toBe(before.name);
    expect(after.age).toBe(before.age);
  });
});

describe("perfiles: actualización y borrado", () => {
  let client: ApiClient;
  let profile: ProfileResponse;

  const patch = (body: unknown, id = profile.id) =>
    client.patch<ProfileResponse & ErrorBody>(`/api/profiles/${id}`, body);

  beforeAll(() => {
    client = clientFor("F");
  });

  it("un cambio de peso recalcula las metas (90 kg: BMR 1849)", async () => {
    profile = await recreateProfile(client);
    const res = await patch({ weightKg: 90 });

    expect(res.status).toBe(200);
    expect(res.body.targets.bmr).toBe(1849);
    expect(res.body.targets.maintenanceCalories).toBeGreaterThan(profile.targets.maintenanceCalories);
  });

  it("solo cambia los campos enviados", async () => {
    profile = await recreateProfile(client);
    const res = await patch({ name: "Nuevo nombre" });

    expect(res.body).toMatchObject({ name: "Nuevo nombre", age: 30, weightKg: 80, goal: "MAINTENANCE" });
  });

  it("un cuerpo vacío no cambia nada", async () => {
    profile = await recreateProfile(client);
    const res = await patch({});

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: profile.name, weightKg: 80 });
  });

  it("ignora id y userId enviados por el cliente", async () => {
    profile = await recreateProfile(client);
    const res = await patch({ id: "otro", userId: "otro-usuario", name: "Mismo perfil" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: profile.id, userId: profile.userId, name: "Mismo perfil" });
  });

  it("responde 404 si el perfil no existe", async () => {
    profile = await recreateProfile(client);
    const res = await patch({ name: "x" }, "no-existe");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Perfil no encontrado.");
  });

  // Hallazgo LIM-06 (ver KNOWN-LIMITATIONS.md): a diferencia del POST, un PATCH con JSON mal formado se trata
  // como cuerpo vacío y responde 200 sin cambiar nada, en lugar de 400.
  it("LIM-06: un PATCH con JSON mal formado responde 200 sin cambios", async () => {
    profile = await recreateProfile(client);
    const res = await client.raw("PATCH", `/api/profiles/${profile.id}`, "{no es json");

    expect(res.status).toBe(200);
    expect((await client.get<ProfileResponse>(`/api/profiles/${profile.id}`)).body.name).toBe(profile.name);
  });

  it("al borrar el perfil se eliminan sus registros y ya no se puede leer", async () => {
    profile = await recreateProfile(client);
    const entry = await client.post<{ id: string }>("/api/entries", {
      profileId: profile.id,
      mealSlot: "LUNCH",
      date: utcDateKey(0),
      freeDescription: "Algo",
      calories: 100,
    });
    expect(entry.status).toBe(201);

    const res = await client.delete<{ ok: boolean }>(`/api/profiles/${profile.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect((await client.get<ErrorBody>(`/api/profiles/${profile.id}`)).status).toBe(404);
    expect((await client.get<ProfileResponse[]>("/api/profiles")).body).toEqual([]);
    expect((await client.delete(`/api/entries/${entry.body.id}`)).status).toBe(404);
  });

  it("después de borrar el perfil se puede crear uno nuevo", async () => {
    await deleteProfile(client);
    const res = await client.post<ProfileResponse>("/api/profiles", validProfileBody());

    expect(res.status).toBe(201);
  });
});

describe("perfiles: el listado solo incluye los del propio usuario", () => {
  it("el listado de B no contiene el perfil de F y viceversa", async () => {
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
