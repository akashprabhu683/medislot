import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("1. Notifications - GET rejects unauthenticated requests with 401", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({ user: null, error: new Error("Unauthorized") }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/notifications`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, "AUTH_REQUIRED");
  });
});

test("2. Notifications - GET returns notifications list and unread count", async () => {
  const mockNotifications = [
    {
      id: "notif-1",
      role: "patient",
      type: "appointment_booked",
      title: "Appointment Confirmed",
      message: "Your appointment (Ref: MED-1001) has been confirmed.",
      appointment_id: "appt-1",
      booking_reference: "MED-1001",
      is_read: false,
      read_at: null,
      created_at: new Date().toISOString(),
    },
    {
      id: "notif-2",
      role: "patient",
      type: "appointment_rescheduled",
      title: "Appointment Rescheduled",
      message: "Your appointment (Ref: MED-1001) has been rescheduled.",
      appointment_id: "appt-1",
      booking_reference: "MED-1001",
      is_read: true,
      read_at: new Date().toISOString(),
      created_at: new Date(Date.now() - 3600000).toISOString(),
    },
  ];

  const app = createApp({
    verifyAccessToken: async (token) => {
      if (token === "valid-token") return { user: { id: "user-123", email: "patient@example.com" }, error: null };
      return { user: null, error: new Error("Invalid token") };
    },
    createRpcClient: () => ({
      from: (table) => {
        assert.equal(table, "notifications");
        return {
          select: (fields, options) => {
            if (options?.head) {
              return {
                eq: (k1, v1) => ({
                  eq: (k2, v2) => {
                    assert.equal(k1, "profile_id");
                    assert.equal(v1, "user-123");
                    assert.equal(k2, "is_read");
                    assert.equal(v2, false);
                    return Promise.resolve({ count: 1, error: null });
                  },
                }),
              };
            }
            return {
              eq: (k, v) => {
                assert.equal(k, "profile_id");
                assert.equal(v, "user-123");
                return {
                  order: () => ({
                    range: (from, to) => Promise.resolve({
                      data: mockNotifications.slice(from, to + 1),
                      error: null,
                    }),
                  }),
                };
              },
            };
          },
        };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/notifications?limit=10&offset=0`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.notifications.length, 2);
    assert.equal(body.data.unreadCount, 1);
    assert.equal(body.data.notifications[0].title, "Appointment Confirmed");
  });
});

test("3. Notifications - PATCH /:id/read marks a single notification as read", async () => {
  let updatedNotification = null;

  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "user-123" }, error: null }),
    createRpcClient: () => ({
      from: (table) => {
        assert.equal(table, "notifications");
        return {
          update: (payload) => {
            updatedNotification = payload;
            return {
              eq: (k1, v1) => ({
                eq: (k2, v2) => ({
                  select: () => ({
                    maybeSingle: async () => ({
                      data: { id: v1, is_read: true, read_at: payload.read_at },
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          },
        };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/notifications/notif-1/read`, {
      method: "PATCH",
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.id, "notif-1");
    assert.equal(body.data.is_read, true);
    assert.equal(updatedNotification.is_read, true);
  });
});

test("4. Notifications - POST /mark-all-read calls mark_all_notifications_read RPC", async () => {
  let rpcCalled = false;

  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "user-123" }, error: null }),
    createRpcClient: () => ({
      rpc: async (fn) => {
        if (fn === "mark_all_notifications_read") {
          rpcCalled = true;
          return { data: 5, error: null };
        }
        return { data: null, error: new Error("Unknown RPC") };
      },
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/notifications/mark-all-read`, {
      method: "POST",
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.markedCount, 5);
    assert.equal(rpcCalled, true);
  });
});

test("5. Notifications - PATCH /:id/read returns 404 when notification not found or belongs to another user", async () => {
  const app = createApp({
    verifyAccessToken: async () => ({ user: { id: "user-123" }, error: null }),
    createRpcClient: () => ({
      from: () => ({
        update: () => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
    }),
  });

  await withServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/v1/notifications/non-existent-id/read`, {
      method: "PATCH",
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, "NOT_FOUND");
  });
});

test("6. Notifications - dispatchBookingNotifications records persistent in-app notifications even without mailer", async () => {
  const { dispatchBookingNotifications } = await import("../src/services/appointmentNotificationHelper.js");

  const insertedNotifications = [];
  const mockDb = {
    from: (table) => {
      assert.equal(table, "notifications");
      return {
        insert: async (data) => {
          insertedNotifications.push(data);
          return { data: [data], error: null };
        },
      };
    },
  };

  await dispatchBookingNotifications({
    client: mockDb,
    serviceClient: mockDb,
    appointmentId: "appt-instant-01",
    mailer: null, // No email service configured
    fallback: {
      recipientEmail: "patient@example.com",
      patientProfileId: "prof-patient-1",
      doctorEmail: "doc@example.com",
      doctorProfileId: "prof-doctor-1",
      doctorName: "Jane Smith",
      bookingReference: "MED-INAPP-01",
      status: "confirmed",
      confirmationModeSnapshot: "instant",
    },
  });

  // Patient and Doctor receive in-app notifications
  assert.equal(insertedNotifications.length, 2);
  assert.equal(insertedNotifications[0].profile_id, "prof-patient-1");
  assert.equal(insertedNotifications[0].role, "patient");
  assert.equal(insertedNotifications[0].type, "appointment_confirmed");

  assert.equal(insertedNotifications[1].profile_id, "prof-doctor-1");
  assert.equal(insertedNotifications[1].role, "doctor");
  assert.equal(insertedNotifications[1].type, "appointment_scheduled");
});

test("7. Notifications - dispatchCancellationNotifications suppresses actor duplicate in-app notification", async () => {
  const { dispatchCancellationNotifications } = await import("../src/services/appointmentNotificationHelper.js");

  const insertedNotifications = [];
  const mockDb = {
    from: () => ({
      insert: async (data) => {
        insertedNotifications.push(data);
        return { data: [data], error: null };
      },
    }),
  };

  await dispatchCancellationNotifications({
    client: mockDb,
    serviceClient: mockDb,
    appointmentId: "appt-cancel-01",
    reason: "Doctor sick leave",
    actorEmail: "doc@example.com", // Doctor performed the cancellation
    mailer: null,
    fallback: {
      recipientEmail: "patient@example.com",
      patientProfileId: "prof-patient-1",
      doctorEmail: "doc@example.com",
      doctorProfileId: "prof-doctor-1",
      adminEmails: ["admin@clinic.com"],
      adminProfiles: [{ profileId: "prof-admin-1", email: "admin@clinic.com" }],
      bookingReference: "MED-CANCEL-01",
      clinicName: "Apollo Clinic",
    },
  });

  // Patient and Admin receive notifications, acting Doctor is suppressed
  const notifiedProfiles = insertedNotifications.map((n) => n.profile_id);
  assert.ok(notifiedProfiles.includes("prof-patient-1"));
  assert.ok(notifiedProfiles.includes("prof-admin-1"));
  assert.ok(!notifiedProfiles.includes("prof-doctor-1"), "Acting doctor must not receive self-notification");
});
