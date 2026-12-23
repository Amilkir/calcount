import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, openSync, rmSync } from "node:fs";
import path from "node:path";
import { DB_NAME, PORT, SERVER_LOG, STATE_DIR, STATE_PARENT, WRANGLER_CONFIG } from "./config";

/**
 * Lo lanza Playwright (`webServer`): prepara una base D1 local vacía con migraciones y catálogo,
 * y deja `next dev` corriendo con su salida en SERVER_LOG (de ahí se leen los enlaces de correo).
 * Playwright lo apaga al terminar.
 */
const wranglerBin = path.resolve("node_modules/wrangler/bin/wrangler.js");
const nextBin = path.resolve("node_modules/next/dist/bin/next");

const d1 = (...args: string[]) =>
  execFileSync(
    process.execPath,
    [wranglerBin, "d1", ...args, "--local", "--config", WRANGLER_CONFIG, `--persist-to=./${STATE_PARENT}`],
    { stdio: "pipe" }
  );

rmSync(STATE_PARENT, { recursive: true, force: true });
mkdirSync(STATE_PARENT, { recursive: true });
d1("migrations", "apply", DB_NAME);
d1("execute", DB_NAME, "--file", "prisma/seed.sql");

const log = openSync(SERVER_LOG, "w");
const server = spawn(process.execPath, [nextBin, "dev", "-p", String(PORT)], {
  stdio: ["ignore", log, log],
  env: {
    ...process.env,
    PORT: String(PORT),
    TZ: "UTC",
    CALCOUNT_WRANGLER_CONFIG: WRANGLER_CONFIG,
    CALCOUNT_STATE_DIR: STATE_DIR,
    CALCOUNT_DIST_DIR: ".next-e2e",
    RESEND_API_KEY: "",
  },
});

const stop = () => {
  if (!server.pid) return;
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      /* ya terminó */
    }
  } else {
    server.kill("SIGTERM");
  }
};
for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK"] as const) process.on(signal, () => { stop(); process.exit(0); });
process.on("exit", stop);
server.on("exit", (code) => process.exit(code ?? 1));
