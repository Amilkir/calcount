// Constantes compartidas entre el arranque global y los tests de API.
export const PORT = 3100;
export const BASE_URL = `http://localhost:${PORT}`;

// Rutas relativas a la raíz del proyecto.
export const WRANGLER_CONFIG = "tests/api/wrangler.test.jsonc";
export const STATE_PARENT = "node_modules/.cache/wrangler-test/state";
export const STATE_DIR = `${STATE_PARENT}/v3`;
export const DB_NAME = "calcount-db-test";

export type TestUser = { name: string; email: string; password: string };

// Dos usuarios fijos: A es "el dueño" y B es "el intruso" en los tests de autorización.
// El dominio .test está reservado (RFC 2606): nunca resuelve a un buzón real.
export const USER_A: TestUser = {
  name: "QA Usuario A",
  email: "usuario.a@example.test",
  password: "Prueba-A-12345",
};
export const USER_B: TestUser = {
  name: "QA Usuario B",
  email: "usuario.b@example.test",
  password: "Prueba-B-12345",
};
