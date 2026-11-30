export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: { code: "NOT_FOUND", message: "The requested API resource was not found." },
  });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600
    ? error.status
    : 500;

  if (status >= 500) {
    const sanitizedError = {
      method: req.method,
      path: req.path,
      status,
      code: error?.code ?? null,
      message: error?.message ?? "Unhandled error",
      details: error?.details ?? null,
      hint: error?.hint ?? null,
    };
    if (req.log?.error) {
      req.log.error(sanitizedError, "Unhandled API error");
    } else {
      console.error("[API] Unhandled server error:", JSON.stringify(sanitizedError));
    }
  }

  res.status(status).json({
    success: false,
    error: {
      code: status >= 500 ? "INTERNAL_SERVER_ERROR" : (error.code ?? "REQUEST_ERROR"),
      message: status >= 500 ? "An unexpected server error occurred." : error.message,
    },
  });
}
