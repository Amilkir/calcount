import { randomInt } from "node:crypto";
import { BASE_URL, type TestUser } from "./config";

export type ApiResponse<T = unknown> = {
  status: number;
  body: T;
  headers: Headers;
};

export class ApiClient {
  constructor(
    private cookie: string | null = null,
    private extraHeaders: Record<string, string> = {}
  ) {}

  async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = {
      // better-auth rechaza escrituras sin un Origin de confianza.
      Origin: BASE_URL,
      ...this.extraHeaders,
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.cookie) headers.Cookie = this.cookie;

    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* respuesta sin JSON (p. ej. HTML de un 500): se deja el texto */
    }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }

  /** Petición con el cuerpo crudo, para probar JSON mal formado. */
  async raw(method: string, path: string, rawBody: string): Promise<ApiResponse> {
    const headers: Record<string, string> = {
      Origin: BASE_URL,
      "Content-Type": "application/json",
      ...this.extraHeaders,
    };
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await fetch(`${BASE_URL}${path}`, { method, headers, body: rawBody });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* se deja el texto */
    }
    return { status: res.status, body: parsed, headers: res.headers };
  }

  get = <T = unknown>(path: string) => this.request<T>("GET", path);
  post = <T = unknown>(path: string, body?: unknown) => this.request<T>("POST", path, body);
  put = <T = unknown>(path: string, body?: unknown) => this.request<T>("PUT", path, body);
  patch = <T = unknown>(path: string, body?: unknown) => this.request<T>("PATCH", path, body);
  delete = <T = unknown>(path: string) => this.request<T>("DELETE", path);
}

export function anonymous(): ApiClient {
  return new ApiClient();
}

/**
 * IP de cliente aleatoria para la cabecera `cf-connecting-ip`, la única que la app considera
 * confiable. El rate limit de better-auth es por IP y ruta: con una IP propia cada test
 * (o cada usuario del arranque) tiene su propio contador.
 */
export function uniqueIp(): string {
  return `10.${randomInt(1, 255)}.${randomInt(1, 255)}.${randomInt(1, 255)}`;
}

/** Cliente sin sesión con una IP propia, para los flujos de autenticación. */
export function anonymousWithOwnIp(): ApiClient {
  return new ApiClient(null, { "cf-connecting-ip": uniqueIp() });
}

export async function loginCookie(user: TestUser): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: {
      Origin: BASE_URL,
      "Content-Type": "application/json",
      "cf-connecting-ip": uniqueIp(),
    },
    body: JSON.stringify({ email: user.email, password: user.password }),
  });
  if (res.status !== 200) {
    throw new Error(`loginCookie(${user.email}) falló con ${res.status}: ${await res.text()}`);
  }
  // getSetCookie separa bien cada cookie; partir la cabecera por comas rompe los atributos.
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  if (!cookie) throw new Error(`loginCookie(${user.email}): la respuesta no trajo cookie de sesión.`);
  return cookie;
}

export function cookieFrom(res: ApiResponse): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}
