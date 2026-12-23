import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, openSync, rmSync } from "node:fs";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { loginCookie, uniqueIp } from "./helpers/client";
import {
  BASE_URL,
  DB_NAME,
  PORT,
  ROLES,
  SERVER_LOG,
  STATE_DIR,
  STATE_PARENT,
  USERS,
  WRANGLER_CONFIG,
  type Role,
} from "./helpers/config";

let server: ChildProcess | undefined;

const isWindows = process.platform === "win32";

// Sin shell: en Windows el SQL con espacios de --command llegaría partido en palabras sueltas.
const wranglerBin = path.resolve("node_modules/wrangler/bin/wrangler.js");
const nextBin = path.resolve("node_modules/next/dist/bin/next");

function runWrangler(args: string[]) {
  return execFileSync(process.execPath, [wranglerBin, ...args], {
    stdio: "pipe",
    encoding: "utf8",
  });
}

const d1 = (...args: string[]) =>
  runWrangler([
    "d1", ...args, "--local",
    "--config", WRANGLER_CONFIG,
    `--persist-to=./${STATE_PARENT}`,
  ]);

async function waitForServer(timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/profiles`);
      if (res.status === 401) return;
    } catch {
      /* el servidor aún no escucha */
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  throw new Error(`El servidor de pruebas no respondió en ${timeoutMs / 1000}s (ver ${SERVER_LOG}).`);
}

async function signUp(role: Role) {
  const res = await fetch(`${BASE_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      Origin: BASE_URL,
      "Content-Type": "application/json",
      "cf-connecting-ip": uniqueIp(),
    },
    body: JSON.stringify(USERS[role]),
  });
  if (res.status !== 200) {
    throw new Error(`Signup de ${USERS[role].email} falló: ${res.status} ${await res.text()}`);
  }
}

export async function setup(project: TestProject) {
  rmSync(STATE_PARENT, { recursive: true, force: true });
  mkdirSync(STATE_PARENT, { recursive: true });

  d1("migrations", "apply", DB_NAME);
  d1("execute", DB_NAME, "--file", "prisma/seed.sql");

  const log = openSync(SERVER_LOG, "w");
  server = spawn(process.execPath, [nextBin, "dev", "-p", String(PORT)], {
    stdio: ["ignore", log, log],
    env: {
      ...process.env,
      PORT: String(PORT),
      // Cloudflare Workers corre en UTC; con la zona de la máquina el "hoy" del servidor variaría.
      TZ: "UTC",
      CALCOUNT_WRANGLER_CONFIG: WRANGLER_CONFIG,
      CALCOUNT_STATE_DIR: STATE_DIR,
      CALCOUNT_DIST_DIR: ".next-api",
      RESEND_API_KEY: "",
    },
  });
  await waitForServer(120_000);

  for (const role of ROLES) await signUp(role);
  // La app exige correo verificado para iniciar sesión; el flujo del enlace se prueba en auth.flows.test.ts.
  d1("execute", DB_NAME, "--command", "UPDATE User SET emailVerified = 1");

  const sessions = {} as Record<Role, string>;
  for (const role of ROLES) sessions[role] = await loginCookie(USERS[role]);
  project.provide("sessions", sessions);
}

export async function teardown() {
  if (!server?.pid) return;
  // next dev lanza procesos hijos: en Windows hay que cerrar el árbol completo.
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
