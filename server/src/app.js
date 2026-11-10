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
import { createSupabaseRpcClient } from "./lib/supabase.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";

export function createApp({
  corsOrigins = ["http://localhost:5173"],
  rateLimitWindowMs = 15 * 60 * 1000,
  rateLimitMax = 100,
  supabaseConfigured = false,
  supabaseUrl = null,
  supabasePublishableKey = null,
  verifyAccessToken = null,
  createRpcClient = null,
} = {}) {
  const app = express();
  const rpcClientFactory = createRpcClient ?? ((accessToken) => createSupabaseRpcClient({
    url: supabaseUrl,
    publishableKey: supabasePublishableKey,
    accessToken,
  }));

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || corsOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  }));
  app.use(express.json({ limit: "20kb", strict: true }));
  app.use(rateLimit({
    windowMs: rateLimitWindowMs,
    limit: rateLimitMax,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      error: { code: "RATE_LIMITED", message: "Too many requests. Please try again later." },
    },
  }));

  app.use("/api/v1/health", createHealthRouter({ supabaseConfigured }));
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
  }));
  app.use("/api/v1/schedules", createScheduleManagementRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
  }));
  app.use("/api/v1/doctor-affiliations", createDoctorAffiliationsRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
  }));
  app.use("/api/v1/appointments", createAppointmentsRouter({
    verifyAccessToken,
    createRpcClient: rpcClientFactory,
  }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
