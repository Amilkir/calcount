import { BASE_URL, type TestUser } from "./config";

export type ApiResponse<T = unknown> = {
  status: number;
  body: T;
  headers: Headers;
};

/**
 * Cliente HTTP mínimo. Guarda la cookie de sesión (si la hay) y la manda en cada petición.
 * Un cliente sin cookie representa a un visitante anónimo.
 */
export class ApiClient {
  constructor(private cookie: string | null = null) {}

  async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = {
      // better-auth rechaza POST sin un Origin de confianza.
      Origin: BASE_URL,
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.cookie) headers.Cookie = this.cookie;

    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    // Algunas respuestas no traen cuerpo JSON (p. ej. un 500 con HTML): no hacemos que el cliente falle.
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* se deja el texto tal cual */
    }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }

  get = <T = unknown>(path: string) => this.request<T>("GET", path);
  post = <T = unknown>(path: string, body?: unknown) => this.request<T>("POST", path, body);
  put = <T = unknown>(path: string, body?: unknown) => this.request<T>("PUT", path, body);
  patch = <T = unknown>(path: string, body?: unknown) => this.request<T>("PATCH", path, body);
  delete = <T = unknown>(path: string) => this.request<T>("DELETE", path);
}

/** Visitante sin sesión. */
export function anonymous(): ApiClient {
  return new ApiClient();
}

/**
 * Inicia sesión por HTTP y devuelve el valor para la cabecera Cookie.
 * Se usa getSetCookie(): separa bien cada cookie (partir el header a mano por comas falla).
 * OJO: el login tiene rate limit (429). Los tests NO lo llaman: usan clientFor() (ver sessions.ts).
 */
export async function loginCookie(user: TestUser): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { Origin: BASE_URL, "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, password: user.password }),
  });
  if (res.status !== 200) {
    throw new Error(`loginCookie(${user.email}) falló con ${res.status}: ${await res.text()}`);
  }
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  if (!cookie) throw new Error(`loginCookie(${user.email}): la respuesta no trajo cookie de sesión.`);
  return cookie;
}
