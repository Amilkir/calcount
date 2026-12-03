import { betterAuth, type BetterAuthOptions } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { Resend } from "resend";
import { getPrisma } from "@/lib/db";

const DEFAULT_FROM = "Calcount <onboarding@resend.dev>";

async function sendEmail(
  env: CloudflareEnv,
  to: string,
  subject: string,
  heading: string,
  intro: string,
  action: string,
  url: string
) {
  const apiKey = env.RESEND_API_KEY || process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn(
      `⚠️ [Resend]: Falta configurar RESEND_API_KEY en .dev.vars o .env.local. El correo no fue enviado a ${to}.`
    );
    return;
  }
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: env.EMAIL_FROM ?? DEFAULT_FROM,
    to,
    subject,
    html: `<div style="font-family:sans-serif;max-width:480px;margin:auto">
      <h2>${heading}</h2>
      <p>${intro}</p>
      <p><a href="${url}" style="display:inline-block;background:#059669;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${action}</a></p>
      <p style="color:#737373;font-size:12px">Si no fuiste tú, puedes ignorar este correo.</p>
    </div>`,
  });
  // No se relanza: un fallo de envío no debe revelar si el correo existe.
  // Se registran los campos por separado: el objeto de error se serializa como "{}".
  if (error) {
    console.error(
      `Resend: no se pudo enviar "${subject}" (${error.name}): ${error.message}`
    );
  }
}

// El almacenamiento "database" de Better Auth usa $transaction, que D1 no soporta (da 500).
// Se usa una sola sentencia SQL atómica sobre la tabla RateLimit.
type RateLimitStorage = NonNullable<NonNullable<BetterAuthOptions["rateLimit"]>["customStorage"]>;

function createD1RateLimitStorage(db: CloudflareEnv["DB"]): RateLimitStorage {
  return {
    consume: async (key, { window, max }) => {
      const now = Date.now();
      const windowMs = window * 1000;
      const row = await db
        .prepare(
          `INSERT INTO "RateLimit" ("id", "key", "count", "lastRequest")
           VALUES (?1, ?2, 1, ?3)
           ON CONFLICT("key") DO UPDATE SET
             "count" = CASE WHEN ?3 - "lastRequest" >= ?4 THEN 1 ELSE MIN("count" + 1, ?5 + 1) END,
             "lastRequest" = CASE WHEN ?3 - "lastRequest" >= ?4 THEN ?3 ELSE "lastRequest" END
           RETURNING "count", "lastRequest"`
        )
        .bind(crypto.randomUUID(), key, now, windowMs, max)
        .first<{ count: number; lastRequest: number }>();
      if (!row || row.count <= max) return { allowed: true, retryAfter: null };
      const retryAfter = Math.max(1, Math.ceil((row.lastRequest + windowMs - now) / 1000));
      return { allowed: false, retryAfter };
    },
  };
}

function createAuth(env: CloudflareEnv) {
  const isDev = process.env.NODE_ENV !== "production";
  // En dev se usa el puerto de `next dev` (PORT), por si el 3000 está ocupado.
  const devPort = process.env.PORT || "3000";
  const baseURL = isDev ? `http://localhost:${devPort}` : env.BETTER_AUTH_URL;
  const trustedOrigins = [
    `http://localhost:${devPort}`,
    `http://127.0.0.1:${devPort}`,
    env.BETTER_AUTH_URL,
  ].filter(Boolean) as string[];

  return betterAuth({
    database: prismaAdapter(getPrisma(), { provider: "sqlite" }),
    secret: env.BETTER_AUTH_SECRET ?? (isDev ? "dev-secret-calcount-key-32-chars-minimum" : undefined),
    baseURL,
    trustedOrigins,
    // La memoria no se comparte entre isolates de Workers: el límite se guarda en D1.
    rateLimit: { enabled: true, customStorage: createD1RateLimitStorage(env.DB) },
    // x-forwarded-for lo puede falsificar el cliente; cf-connecting-ip lo pone Cloudflare.
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      sendResetPassword: async ({ user, url }) => {
        if (isDev) {
          console.log(`\n🔑 [DEV AUTH] Reset password link for ${user.email}:\n${url}\n`);
        }
        await sendEmail(
          env,
          user.email,
          "Restablece tu contraseña de Calcount",
          "Restablecer contraseña",
          "Recibimos una solicitud para cambiar tu contraseña. El enlace vence en 1 hora.",
          "Cambiar contraseña",
          url
        );
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        if (isDev) {
          console.log(`\n✉️ [DEV AUTH] Verification link for ${user.email}:\n${url}\n`);
        }
        await sendEmail(
          env,
          user.email,
          "Confirma tu correo en Calcount",
          "Confirma tu correo",
          "Gracias por registrarte. Confirma tu correo para activar tu cuenta.",
          "Confirmar correo",
          url
        );
      },
    },
    ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          socialProviders: {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
            },
          },
        }
      : {}),
  });
}

type Auth = ReturnType<typeof createAuth>;

// Los secretos y el binding D1 solo existen dentro de una petición, así que la
// instancia se crea de forma perezosa y se reutiliza mientras el entorno sea el mismo.
const instances = new WeakMap<object, Auth>();

export function getAuth(): Auth {
  const { env } = getCloudflareContext();
  let auth = instances.get(env);
  if (!auth) {
    auth = createAuth(env);
    instances.set(env, auth);
  }
  return auth;
}
