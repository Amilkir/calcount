import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, openSync, rmSync } from "node:fs";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { loginCookie } from "./helpers/client";
import {
  BASE_URL,
  DB_NAME,
  PORT,
  STATE_DIR,
  STATE_PARENT,
  USER_A,
  USER_B,
  USER_C,
  WRANGLER_CONFIG,
  type TestUser,
} from "./helpers/config";

let server: ChildProcess | undefined;

const isWindows = process.platform === "win32";
const npx = isWindows ? "npx.cmd" : "npx";

// Wrangler se ejecuta con `node <script>` y SIN shell: con shell, Windows une los argumentos
// sin comillas y un SQL con espacios (--command "UPDATE ...") llega partido en palabras sueltas.
const wranglerBin = path.resolve("node_modules/wrangler/bin/wrangler.js");
function runWrangler(args: string[]) {
  return execFileSync(process.execPath, [wranglerBin, ...args], {
    stdio: "pipe",
    encoding: "utf8",
  });
}

async function waitForServer(timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      // Sin sesión esta ruta responde 401: basta para saber que el servidor ya atiende.
      const res = await fetch(`${BASE_URL}/api/profiles`);
      if (res.status === 401) return;
    } catch {
      /* el servidor aún no escucha */
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  throw new Error(`El servidor de pruebas no respondió en ${timeoutMs / 1000}s (ver el log).`);
}

async function signUpAndVerify(user: TestUser) {
  const res = await fetch(`${BASE_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { Origin: BASE_URL, "Content-Type": "application/json" },
    body: JSON.stringify(user),
  });
  if (res.status !== 200) {
    throw new Error(`Signup de ${user.email} falló: ${res.status} ${await res.text()}`);
  }
  // requireEmailVerification: sin esto el login da 403. Atajo de preparación sobre la D1 de PRUEBAS.
  runWrangler([
    "d1", "execute", DB_NAME, "--local",
    "--config", WRANGLER_CONFIG,
    `--persist-to=./${STATE_PARENT}`,
    "--command", `UPDATE User SET emailVerified = 1 WHERE email = '${user.email}'`,
  ]);
}

export async function setup(project: TestProject) {
  // 1) Base limpia: se borra SOLO la carpeta de pruebas (nunca la de desarrollo).
  rmSync(STATE_PARENT, { recursive: true, force: true });
  mkdirSync(STATE_PARENT, { recursive: true });

  // 2) Esquema: las mismas migraciones que producción.
  runWrangler([
    "d1", "migrations", "apply", DB_NAME, "--local",
    "--config", WRANGLER_CONFIG,
    `--persist-to=./${STATE_PARENT}`,
  ]);

  // 3) Servidor real de Next con el config de pruebas. Su log queda en un archivo para depurar.
  const log = openSync(`${STATE_PARENT}/server.log`, "w");
  server = spawn(npx, ["next", "dev", "-p", String(PORT)], {
    shell: isWindows,
    stdio: ["ignore", log, log],
    env: {
      ...process.env,
      PORT: String(PORT),
      CALCOUNT_WRANGLER_CONFIG: WRANGLER_CONFIG,
      CALCOUNT_STATE_DIR: STATE_DIR,
      // Doble seguro: aunque hubiera una clave en el entorno, no se enviarán correos.
      RESEND_API_KEY: "",
    },
  });
  await waitForServer(120_000);

  // 4) Usuarios A y B, una sola vez para toda la suite.
  await signUpAndVerify(USER_A);
  await signUpAndVerify(USER_B);
  await signUpAndVerify(USER_C);

  // 5) Un único login por usuario, compartido con todos los tests: el rate limit de better-auth
  //    (429) corta los logins repetidos en una ventana de ~10 s.
  project.provide("sessions", {
    A: await loginCookie(USER_A),
    B: await loginCookie(USER_B),
    C: await loginCookie(USER_C),
  });
}

export async function teardown() {
  if (!server?.pid) return;
  // En Windows hay que matar el árbol completo: next dev lanza procesos hijos.
  if (isWindows) {
    try {
      execFileSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      /* ya terminó */
    }
  } else {
    server.kill("SIGTERM");
  }
}
