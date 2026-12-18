export const PORT = 3100;
export const BASE_URL = `http://localhost:${PORT}`;

export const WRANGLER_CONFIG = "tests/api/wrangler.test.jsonc";
export const STATE_PARENT = "node_modules/.cache/wrangler-test/state";
export const STATE_DIR = `${STATE_PARENT}/v3`;
export const SERVER_LOG = `${STATE_PARENT}/server.log`;
export const DB_NAME = "calcount-db-test";

export type TestUser = { name: string; email: string; password: string };

export const ROLES = ["A", "B", "C", "D", "E", "F"] as const;
export type Role = (typeof ROLES)[number];

// El dominio .test está reservado (RFC 2606): nunca resuelve a un buzón real.
function user(role: Role): TestUser {
  return {
    name: `QA Usuario ${role}`,
    email: `usuario.${role.toLowerCase()}@example.test`,
    password: `Prueba-${role}-12345`,
  };
}

/**
 * A: dueño de datos que otros intentan leer o modificar (solo lectura, no se destruye).
 * B: intruso en las pruebas de autorización.
 * C: perfiles, pesos y comidas por fecha (escrituras destructivas).
 * D: catálogo de alimentos y comidas guardadas.
 * E: registros de comida, hábitos diarios y estadísticas.
 * F: creación y validación de perfiles.
 */
export const USERS: Record<Role, TestUser> = {
  A: user("A"),
  B: user("B"),
  C: user("C"),
  D: user("D"),
  E: user("E"),
  F: user("F"),
};
