import { readFileSync } from "node:fs";
import { SERVER_LOG } from "./config";

type LinkKind = "verification" | "reset";

const MARKERS: Record<LinkKind, string> = {
  verification: "Verification link for",
  reset: "Reset password link for",
};

/**
 * En desarrollo la app imprime en consola los enlaces de verificación y de recuperación en lugar de
 * (o además de) enviarlos por correo. El servidor de pruebas escribe esa salida en SERVER_LOG.
 */
export async function waitForAuthLink(
  kind: LinkKind,
  email: string,
  timeoutMs = 10_000,
  logPath: string = SERVER_LOG
): Promise<string> {
  const pattern = new RegExp(`${MARKERS[kind]} ${email.replace(/\./g, "\\.")}:\\s*(\\S+)`, "g");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const matches = [...readFileSync(logPath, "utf8").matchAll(pattern)];
    // El último enlace es el más reciente.
    const last = matches.at(-1);
    if (last) return last[1];
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No apareció el enlace de ${kind} para ${email} en ${logPath}.`);
}

export function tokenFromLink(link: string): string {
  const url = new URL(link);
  const fromQuery = url.searchParams.get("token");
  if (fromQuery) return fromQuery;
  return decodeURIComponent(url.pathname.split("/").pop() ?? "");
}
