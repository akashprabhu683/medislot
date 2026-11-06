import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "../src/app.js";

async function withServer(app, callback) {
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("health endpoint returns API status without exposing secrets", async () => {
  await withServer(createApp({ supabaseConfigured: false }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.service, "medislot-api");
    assert.equal(body.data.dependencies.supabaseAuthConfigured, false);
    assert.equal("SUPABASE_URL" in body, false);
  });
});

test("unknown API routes return a consistent 404 response", async () => {
  await withServer(createApp(), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/unknown`);
    const body = await response.json();
    assert.equal(response.status, 404);
    assert.equal(body.error.code, "NOT_FOUND");
  });
});

test("protected route rejects missing bearer tokens", async () => {
  await withServer(createApp({ verifyAccessToken: async () => ({ user: { id: "user-1" } }) }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/me`);
    const body = await response.json();
    assert.equal(response.status, 401);
    assert.equal(body.error.code, "AUTH_REQUIRED");
  });
});

test("protected route rejects invalid access tokens", async () => {
  await withServer(createApp({ verifyAccessToken: async () => ({ user: null, error: new Error("invalid") }) }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: "Bearer invalid-token" },
    });
    const body = await response.json();
    assert.equal(response.status, 401);
    assert.equal(body.error.code, "INVALID_TOKEN");
  });
});

test("protected route returns only the verified identity", async () => {
  await withServer(createApp({
    verifyAccessToken: async (token) => token === "valid-token"
      ? ({ user: { id: "auth-user-123", email: "patient@example.test" }, error: null })
      : ({ user: null, error: new Error("invalid") }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.data, { id: "auth-user-123", email: "patient@example.test" });
  });
});

test("unapproved browser origins do not receive CORS permission", async () => {
  await withServer(createApp({ corsOrigins: ["http://localhost:5173"] }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { Origin: "https://untrusted.example" },
    });
    assert.equal(response.headers.get("access-control-allow-origin"), null);
  });
});
