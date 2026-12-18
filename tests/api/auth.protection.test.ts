import { describe, expect, it } from "vitest";
import { anonymous, ApiClient } from "./helpers/client";
import type { ErrorBody } from "./helpers/data";
import { utcDateKey } from "./helpers/dates";

const today = utcDateKey(0);

// Los cuerpos y parámetros son válidos a propósito: cuerpo y fecha de /api/entries se validan
// antes de autenticar, así que con datos inválidos la respuesta sería 400 y no 401.
const protectedRoutes: { method: string; path: string; body?: unknown }[] = [
  { method: "GET", path: "/api/profiles" },
  { method: "POST", path: "/api/profiles", body: { name: "X" } },
  { method: "GET", path: "/api/profiles/x" },
  { method: "PATCH", path: "/api/profiles/x", body: { name: "X" } },
  { method: "DELETE", path: "/api/profiles/x" },
  { method: "GET", path: "/api/profiles/x/weights" },
  { method: "POST", path: "/api/profiles/x/weights", body: { date: today, weightKg: 70 } },
  { method: "DELETE", path: `/api/profiles/x/weights?date=${today}` },
  { method: "GET", path: `/api/profiles/x/daily-logs?startDate=${today}&endDate=${today}` },
  { method: "PUT", path: "/api/profiles/x/daily-logs", body: { date: today, waterMl: 500 } },
  { method: "GET", path: `/api/profiles/x/stats?startDate=${today}&endDate=${today}` },
  { method: "GET", path: "/api/foods" },
  { method: "POST", path: "/api/foods", body: { name: "X" } },
  { method: "PATCH", path: "/api/foods/x", body: { name: "X" } },
  { method: "DELETE", path: "/api/foods/x" },
  { method: "GET", path: "/api/meals" },
  { method: "POST", path: "/api/meals", body: { name: "X" } },
  { method: "PUT", path: "/api/meals/x", body: { name: "X" } },
  { method: "DELETE", path: "/api/meals/x" },
  { method: "GET", path: `/api/entries?profileId=x&date=${today}` },
  {
    method: "POST",
    path: "/api/entries",
    body: { profileId: "x", mealSlot: "LUNCH", date: today, freeDescription: "X", calories: 1 },
  },
  { method: "GET", path: `/api/entries/summary?profileId=x&startDate=${today}&endDate=${today}` },
  { method: "PATCH", path: "/api/entries/x", body: { quantity: 1 } },
  { method: "DELETE", path: "/api/entries/x" },
];

describe("autenticación: rutas protegidas sin sesión", () => {
  it.each(protectedRoutes)("$method $path responde 401", async ({ method, path, body }) => {
    const res = await anonymous().request<ErrorBody>(method, path, body);

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("No autenticado.");
  });

  it("una cookie de sesión inventada tampoco da acceso", async () => {
    const forged = new ApiClient("better-auth.session_token=inventada.firma");
    const res = await forged.get<ErrorBody>("/api/profiles");

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("No autenticado.");
  });
});
