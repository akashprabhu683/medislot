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

const serviceId = "898dc6e1-b135-4c8f-93f2-444831dd2ec3";

test("availability always returns fresh, non-cacheable slot data", async () => {
  let rpcCall;
  await withServer(createApp({
    createRpcClient: () => ({
      rpc: async (name, args) => {
        rpcCall = { name, args };
        return {
          data: [{ slot_start_at: "2026-12-07T03:30:00.000Z", slot_end_at: "2026-12-07T04:00:00.000Z" }],
          error: null,
        };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/v1/availability?serviceId=${serviceId}&date=2026-12-07`,
      { headers: { "If-None-Match": '"stale-availability-etag"', "If-Modified-Since": "Sat, 05 Dec 2026 00:00:00 GMT" } },
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body.data.slots, [{
      slot_start_at: "2026-12-07T03:30:00.000Z",
      slot_end_at: "2026-12-07T04:00:00.000Z",
    }]);
    assert.equal(rpcCall.name, "get_service_availability");
    assert.deepEqual(rpcCall.args, { p_service_id: serviceId, p_local_date: "2026-12-07" });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    assert.equal(response.headers.get("pragma"), "no-cache");
  });
});

test("availability rejects malformed query parameters before database access", async () => {
  let rpcCalled = false;
  await withServer(createApp({
    createRpcClient: () => ({
      rpc: async () => {
        rpcCalled = true;
        return { data: [], error: null };
      },
    }),
  }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/availability?serviceId=invalid&date=2026-12-07`);
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error.code, "INVALID_QUERY");
    assert.equal(rpcCalled, false);
  });
});
