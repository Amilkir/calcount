export const PORT = 3200;
export const BASE_URL = `http://localhost:${PORT}`;

// Mismo wrangler de pruebas que la capa API, pero con su propio puerto y su propio estado:
// no comparte base de datos ni log con `npm run test:api`.
export const WRANGLER_CONFIG = "tests/api/wrangler.test.jsonc";
export const STATE_PARENT = "node_modules/.cache/wrangler-e2e/state";
export const STATE_DIR = `${STATE_PARENT}/v3`;
export const SERVER_LOG = `${STATE_PARENT}/server.log`;
export const DB_NAME = "calcount-db-test";
