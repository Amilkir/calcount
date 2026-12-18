import { inject } from "vitest";
import { ApiClient } from "./client";

// Declara a TypeScript qué datos entrega el arranque global (project.provide en global-setup.ts).
declare module "vitest" {
  export interface ProvidedContext {
    sessions: { A: string; B: string; C: string };
  }
}

/**
 * Cliente ya autenticado como el usuario A o B. Las cookies se crearon UNA vez en el arranque
 * global; aquí solo se reutilizan (sin hacer login otra vez: el login tiene rate limit).
 */
export function clientFor(user: "A" | "B" | "C"): ApiClient {
  return new ApiClient(inject("sessions")[user]);
}
