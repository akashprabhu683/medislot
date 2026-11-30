import express from "express";

export function createNotificationsRouter({ authenticate, createRpcClient }) {
  const router = express.Router();

  // GET /api/v1/notifications - List user's notifications + unread count
  router.get("/", authenticate, async (req, res, next) => {
    try {
      const client = createRpcClient?.(req.auth.accessToken);
      if (!client) {
        return res.status(200).json({
          success: true,
          data: { notifications: [], unreadCount: 0 },
        });
      }

      const userId = req.auth.user.id;
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 100);
      const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

      const [listResult, countResult] = await Promise.all([
        client
          .from("notifications")
          .select("id,role,type,title,message,appointment_id,booking_reference,is_read,read_at,created_at")
          .eq("profile_id", userId)
          .order("created_at", { ascending: false })
          .range(offset, offset + limit - 1),
        client
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("profile_id", userId)
          .eq("is_read", false),
      ]);

      if (listResult.error) {
        // Fall back gracefully if table does not exist or schema is pending
        return res.status(200).json({
          success: true,
          data: { notifications: [], unreadCount: 0 },
        });
      }

      const unreadCount = countResult.count ?? (listResult.data || []).filter((n) => !n.is_read).length;

      return res.status(200).json({
        success: true,
        data: {
          notifications: listResult.data || [],
          unreadCount,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  // PATCH /api/v1/notifications/:id/read - Mark a single notification as read
  router.patch("/:id/read", authenticate, async (req, res, next) => {
    try {
      const client = createRpcClient?.(req.auth.accessToken);
      if (!client) {
        return res.status(503).json({
          success: false,
          error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
        });
      }

      const userId = req.auth.user.id;
      const notificationId = req.params.id;

      const { data, error } = await client
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("id", notificationId)
        .eq("profile_id", userId)
        .select("id,is_read,read_at")
        .maybeSingle();

      if (error) {
        return next(error);
      }

      if (!data) {
        return res.status(404).json({
          success: false,
          error: { code: "NOT_FOUND", message: "Notification not found." },
        });
      }

      return res.status(200).json({
        success: true,
        data,
      });
    } catch (error) {
      return next(error);
    }
  });

  // POST /api/v1/notifications/mark-all-read - Mark all user notifications as read
  router.post("/mark-all-read", authenticate, async (req, res, next) => {
    try {
      const client = createRpcClient?.(req.auth.accessToken);
      if (!client) {
        return res.status(503).json({
          success: false,
          error: { code: "DATABASE_NOT_CONFIGURED", message: "Database access is not configured." },
        });
      }

      const userId = req.auth.user.id;

      // Try RPC first, fallback to direct update
      let markedCount = 0;
      const rpcResult = await client.rpc("mark_all_notifications_read");
      if (!rpcResult.error && typeof rpcResult.data === "number") {
        markedCount = rpcResult.data;
      } else {
        const updateResult = await client
          .from("notifications")
          .update({ is_read: true, read_at: new Date().toISOString() })
          .eq("profile_id", userId)
          .eq("is_read", false);

        if (updateResult.error && updateResult.error.code !== "PGRST116") {
          return next(updateResult.error);
        }
      }

      return res.status(200).json({
        success: true,
        data: { markedCount },
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
