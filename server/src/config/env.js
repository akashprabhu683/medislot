import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const optionalUrl = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().url().optional(),
);
const optionalKey = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().min(1).optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.string().url().default("http://localhost:5173"),
  CORS_ORIGINS: z.string().optional(),
  SUPABASE_URL: optionalUrl,
  SUPABASE_PUBLISHABLE_KEY: optionalKey,
  // Server-only key used solely by trusted maintenance jobs; never expose via VITE_*.
  SUPABASE_SERVICE_ROLE_KEY: optionalKey,
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  // Brevo SMTP configuration for transactional email delivery
  SMTP_HOST: optionalKey,
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: optionalKey,
  SMTP_PASS: optionalKey,
  SMTP_FROM: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().email().optional(),
  ),
  SMTP_FROM_NAME: optionalKey,
}).superRefine((values, context) => {
  if (Boolean(values.SUPABASE_URL) !== Boolean(values.SUPABASE_PUBLISHABLE_KEY)) {
    context.addIssue({
      code: "custom",
      path: ["SUPABASE_URL"],
      message: "SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be configured together.",
    });
  }
  if (values.SUPABASE_SERVICE_ROLE_KEY && !values.SUPABASE_URL) {
    context.addIssue({
      code: "custom",
      path: ["SUPABASE_SERVICE_ROLE_KEY"],
      message: "SUPABASE_URL is required when configuring the server-only service role key.",
    });
  }
  const hasSmtpCreds = Boolean(values.SMTP_HOST || values.SMTP_USER || values.SMTP_PASS);
  if (hasSmtpCreds && (!values.SMTP_HOST || !values.SMTP_USER || !values.SMTP_PASS)) {
    context.addIssue({
      code: "custom",
      path: ["SMTP_HOST"],
      message: "SMTP_HOST, SMTP_USER, and SMTP_PASS must all be configured together when SMTP is enabled.",
    });
  }
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid server environment: ${details}`);
}

const values = parsed.data;

export const PRODUCTION_FRONTEND_ORIGIN = "https://medislot-lake.vercel.app";
export const DEFAULT_DEV_ORIGIN = "http://localhost:5173";

export function normalizeOrigin(value) {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+$/, "");
  }
}

export function parseCorsOrigins({ clientUrl, corsOrigins }) {
  const rawOrigins = [
    DEFAULT_DEV_ORIGIN,
    PRODUCTION_FRONTEND_ORIGIN,
    clientUrl,
    ...(corsOrigins ? corsOrigins.split(",") : []),
  ];
  return [...new Set(rawOrigins.map(normalizeOrigin).filter(Boolean))];
}

const resolvedCorsOrigins = parseCorsOrigins({
  clientUrl: values.CLIENT_URL,
  corsOrigins: values.CORS_ORIGINS,
});

export const env = Object.freeze({
  ...values,
  corsOrigins: Object.freeze(resolvedCorsOrigins),
  supabaseConfigured: Boolean(values.SUPABASE_URL && values.SUPABASE_PUBLISHABLE_KEY),
  smtpConfigured: Boolean(values.SMTP_HOST && values.SMTP_USER && values.SMTP_PASS),
  smtpFrom: values.SMTP_FROM || "akashprabhu0302@gmail.com",
  smtpFromName: values.SMTP_FROM_NAME || "Medislot",
});
