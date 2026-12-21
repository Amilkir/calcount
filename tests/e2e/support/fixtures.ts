import { test as base } from "@playwright/test";
import { uniqueIp } from "./accounts";

export { expect } from "@playwright/test";

// Cada test navega desde una IP propia: el navegador no manda `cf-connecting-ip` y, sin ella, todos
// los tests compartirían el límite de 3 intentos de login/registro por 10 s.
export const test = base.extend({
  extraHTTPHeaders: async ({}, provide) => {
    await provide({ "cf-connecting-ip": uniqueIp() });
  },
});
