import { Router } from "express";
import { createAuthenticate } from "../middleware/authenticate.js";

export function createAuthRouter({ verifyAccessToken }) {
  const router = Router();
  const authenticate = createAuthenticate({ verifyAccessToken });

  router.get("/me", authenticate, (req, res) => {
    res.status(200).json({
      success: true,
      data: {
        id: req.auth.userId,
        email: req.auth.email,
      },
    });
  });

  return router;
}
