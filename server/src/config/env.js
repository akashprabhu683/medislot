import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.string().url().default("http://localhost:5173"),
  CORS_ORIGINS: z.string().optional(),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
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
