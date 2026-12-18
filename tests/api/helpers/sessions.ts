import { inject } from "vitest";
import { ApiClient } from "./client";
import type { Role } from "./config";

declare module "vitest" {
  export interface ProvidedContext {
    sessions: Record<Role, string>;
  }
}

/** Cliente autenticado como el usuario indicado, con la sesión creada una vez en el arranque global. */
export function clientFor(role: Role): ApiClient {
  return new ApiClient(inject("sessions")[role]);
}
