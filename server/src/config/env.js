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
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid server environment: ${details}`);
}

const values = parsed.data;
const origins = values.CORS_ORIGINS
  ? values.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean)
  : [values.CLIENT_URL];

export const env = Object.freeze({
  ...values,
  corsOrigins: Object.freeze([...new Set(origins)]),
  supabaseConfigured: Boolean(values.SUPABASE_URL && values.SUPABASE_PUBLISHABLE_KEY),
});
