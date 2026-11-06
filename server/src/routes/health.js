import { Router } from "express";

export function createHealthRouter({ supabaseConfigured }) {
  const router = Router();

  router.get("/", (req, res) => {
    res.status(200).json({
      success: true,
      data: {
        service: "medislot-api",
        status: "ok",
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV ?? "development",
        dependencies: { supabaseAuthConfigured: Boolean(supabaseConfigured) },
      },
    });
  });

  return router;
}
