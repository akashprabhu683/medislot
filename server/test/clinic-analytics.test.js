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

test("clinic-admin analytics forwards a validated local date range to the scoped RPC", async () => {
  let call;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "clinic-admin" }, error: null }),
    createRpcClient: (accessToken) => ({
      rpc: async (name, args) => {
        call = { accessToken, name, args };
        return {
          data: [{
            clinic_id: "21000000-0000-4000-8000-000000000001",
            clinic_name: "Synthetic Clinic",
            total_appointments: 8,
            pending_approvals: 1,
            confirmed: 3,
            completed: 2,
            no_show: 1,
          }],
          error: null,
        };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30`,
      { headers: { Authorization: "Bearer admin-token" } },
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.clinics[0].total_appointments, 8);
    assert.equal(call.accessToken, "admin-token");
    assert.equal(call.name, "get_clinic_admin_analytics");
    assert.deepEqual(call.args, {
      p_from_local_date: "2026-11-01",
      p_to_local_date: "2026-11-30",
    });
  });
});

test("clinic-admin analytics rejects malformed and reversed date ranges", async () => {
  let rpcCalled = false;
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "user" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => {
        rpcCalled = true;
        return { data: [], error: null };
      },
    }),
  }), async (baseUrl) => {
    const malformed = await fetch(
      `${baseUrl}/api/v1/clinic-admin/analytics?from=2026-02-30&to=2026-03-01`,
      { headers: { Authorization: "Bearer token" } },
    );
    assert.equal(malformed.status, 400);

    const reversed = await fetch(
      `${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-30&to=2026-11-01`,
      { headers: { Authorization: "Bearer token" } },
    );
    assert.equal(reversed.status, 400);
    assert.equal(rpcCalled, false);
  });
});

test("clinic-admin analytics rejects users without an admin membership", async () => {
  await withServer(createApp({
    verifyAccessToken: async () => ({ user: { id: "patient" }, error: null }),
    createRpcClient: () => ({
      rpc: async () => ({ data: null, error: { code: "42501", message: "not allowed" } }),
    }),
  }), async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/v1/clinic-admin/analytics?from=2026-11-01&to=2026-11-30`,
      { headers: { Authorization: "Bearer patient-token" } },
    );
    const body = await response.json();
    assert.equal(response.status, 403);
    assert.equal(body.error.code, "CLINIC_ADMIN_REQUIRED");
  });
});
