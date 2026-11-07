export function createAuthenticate({ verifyAccessToken }) {
  return async function authenticate(req, res, next) {
    if (!verifyAccessToken) {
      return res.status(503).json({
        success: false,
        error: { code: "AUTH_NOT_CONFIGURED", message: "Authentication is not configured on this server." },
      });
    }

    const authorization = req.get("authorization") ?? "";
    const match = authorization.match(/^Bearer\s+([^\s]+)$/i);

    if (!match) {
      return res.status(401).json({
        success: false,
        error: { code: "AUTH_REQUIRED", message: "A valid bearer access token is required." },
      });
    }

    try {
      const accessToken = match[1];
      const result = await verifyAccessToken(accessToken);
      if (result.error || !result.user) {
        return res.status(401).json({
          success: false,
          error: { code: "INVALID_TOKEN", message: "The access token is invalid or expired." },
        });
      }

      req.auth = Object.freeze({
        userId: result.user.id,
        email: result.user.email ?? null,
        user: result.user,
        accessToken,
      });
      return next();
    } catch {
      return res.status(401).json({
        success: false,
        error: { code: "INVALID_TOKEN", message: "The access token could not be verified." },
      });
    }
  };
}
