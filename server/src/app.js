import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createAuthRouter } from "./routes/auth.js";
import { createHealthRouter } from "./routes/health.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";

export function createApp({
  corsOrigins = ["http://localhost:5173"],
  rateLimitWindowMs = 15 * 60 * 1000,
  rateLimitMax = 100,
  supabaseConfigured = false,
  verifyAccessToken = null,
} = {}) {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || corsOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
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

  app.get("/api/v1/health", (req, res) => {
    res.status(200).json({
      success: true,
      data: {
        service: "medislot-api",
        status: "ok",
        timestamp: new Date().toISOString(),
        dependencies: { supabaseAuthConfigured: Boolean(supabaseConfigured) },
      },
    });
  });

  app.use("/api/v1/auth", createAuthRouter({ verifyAccessToken }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
