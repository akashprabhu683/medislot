import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createAuthRouter } from "./routes/auth.js";
import { createHealthRouter } from "./routes/health.js";
import { createAvailabilityRouter } from "./routes/availability.js";
import { createDiscoveryRouter } from "./routes/discovery.js";
import { createAppointmentsRouter } from "./routes/appointments.js";
import { createDoctorAffiliationsRouter } from "./routes/doctorAffiliations.js";
import { createDoctorOnboardingRouter } from "./routes/doctorOnboarding.js";
import { createScheduleManagementRouter } from "./routes/scheduleManagement.js";
import { createClinicAnalyticsRouter } from "./routes/clinicAnalytics.js";
import { createPatientProfileRouter } from "./routes/patientProfile.js";
import { createDoctorProfileRouter } from "./routes/doctorProfile.js";
import { createClinicAdminProfileRouter } from "./routes/clinicAdminProfile.js";
import { createNotificationsRouter } from "./routes/notifications.js";
import { createAuthenticate } from "./middleware/authenticate.js";
import { createSupabaseRpcClient } from "./lib/supabase.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";

export function createApp({
  corsOrigins = ["http://localhost:5173", "https://medislot-lake.vercel.app"],
  rateLimitWindowMs = 15 * 60 * 1000,
  rateLimitMax = 100,
  supabaseConfigured = false,
  supabaseUrl = null,
  supabasePublishableKey = null,
  verifyAccessToken = null,
  createRpcClient = null,
  createServiceClient = null,
  emailService = null,
  trustProxy = 1,
} = {}) {
  const app = express();
  const rpcClientFactory = createRpcClient ?? ((accessToken) => createSupabaseRpcClient({
    url: supabaseUrl,
    publishableKey: supabasePublishableKey,
    accessToken,
  }));

  if (trustProxy) {
    app.set("trust proxy", trustProxy);
  }

  const normalizedAllowedOrigins = new Set(
    (corsOrigins ?? [])
      .map((origin) => {
        if (!origin || typeof origin !== "string") return null;
        const trimmed = origin.trim();
        try {
          return new URL(trimmed).origin;
        } catch {
          return trimmed.replace(/\/+$/, "");
        }
      })
      .filter(Boolean),
  );

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const normalized = origin.trim().replace(/\/+$/, "");
      if (normalizedAllowedOrigins.has(normalized)) return callback(null, true);
      return callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Accept", "X-Requested-With"],
    maxAge: 600,
    optionsSuccessStatus: 204,
  }));

  // Health check endpoints are mounted before rate limiting and body parsing
  // so health checks and uptime monitoring are never blocked or throttled.
  app.use("/api/v1/health", createHealthRouter({ supabaseConfigured }));
  app.use("/health", createHealthRouter({ supabaseConfigured }));

  app.use(express.json({ limit: "20kb", strict: true }));
  app.use(rateLimit({
    windowMs: rateLimitWindowMs,
    limit: rateLimitMax,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: (req) => req.method === "OPTIONS" || req.path === "/api/v1/health" || req.path === "/health",
    message: {
      success: false,
      error: { code: "RATE_LIMITED", message: "Too many requests. Please try again later." },
    },
  }));
  app.use("/api/v1/auth", createAuthRouter({ verifyAccessToken }));
  app.use("/api/v1/availability", createAvailabilityRouter({ createRpcClient: rpcClientFactory }));
  app.use("/api/v1/discovery", createDiscoveryRouter({ createRpcClient: rpcClientFactory }));
  app.use("/api/v1/doctors/onboard", createDoctorOnboardingRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
  }));
  app.use("/api/v1/clinic-admin", createClinicAnalyticsRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
    createServiceClient,
  }));
  app.use("/api/v1/schedules", createScheduleManagementRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
  }));
  app.use("/api/v1/doctor-affiliations", createDoctorAffiliationsRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
  }));
  const authenticate = createAuthenticate({ verifyAccessToken });

  app.use("/api/v1/patient/profile", createPatientProfileRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
  }));
  app.use("/api/v1/doctor/profile", createDoctorProfileRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
  }));
  app.use("/api/v1/clinic-admin/profile", createClinicAdminProfileRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
  }));
  app.use("/api/v1/notifications", createNotificationsRouter({
    authenticate,
    createRpcClient: rpcClientFactory,
  }));
  app.use("/api/v1/appointments", createAppointmentsRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
    createServiceClient,
    emailService,
  }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
