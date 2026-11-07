import { Router } from "express";
import { z } from "zod";

const querySchema = z.object({
  serviceId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must use YYYY-MM-DD"),
});

export function createAvailabilityRouter({ createRpcClient }) {
  const router = Router();

  router.get("/", async (req, res, next) => {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_QUERY", message: "A valid serviceId and clinic-local date are required." },
      });
    }

    const client = createRpcClient?.(null);
    if (!client) {
      return res.status(503).json({
        success: false,
        error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
      });
    }

    try {
      const { data, error } = await client.rpc("get_service_availability", {
        p_service_id: parsed.data.serviceId,
        p_local_date: parsed.data.date,
      });
      if (error) return next(error);

      return res.status(200).json({
        success: true,
        data: { slots: data ?? [] },
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
