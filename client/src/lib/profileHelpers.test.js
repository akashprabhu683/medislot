import test from "node:test";
import assert from "node:assert/strict";
import {
  categorizeAppointments,
  getProfileHashForRole,
  parseProfileRoute,
  resolveUserRole,
  validateProfileInput,
} from "./profileHelpers.js";

test("resolveUserRole and parseProfileRoute enforce strict role-based profile access", () => {
  const patientActor = { isPatient: true, isDoctor: false, isClinicAdmin: false };
  const doctorActor = { isPatient: false, isDoctor: true, isClinicAdmin: false };
  const adminActor = { isPatient: false, isDoctor: false, isClinicAdmin: true };

  assert.equal(resolveUserRole(patientActor), "patient");
  assert.equal(resolveUserRole(doctorActor), "doctor");
  assert.equal(resolveUserRole(adminActor), "clinic_admin");

  assert.equal(getProfileHashForRole("patient"), "#/profile/patient");
  assert.equal(getProfileHashForRole("doctor"), "#/profile/doctor");
  assert.equal(getProfileHashForRole("clinic_admin"), "#/profile/clinic-admin");

  // Default #/profile resolves to caller's authorized role
  assert.deepEqual(parseProfileRoute("#/profile", doctorActor, true), {
    isProfilePage: true,
    requestedRole: "doctor",
    resolvedRole: "doctor",
    authorized: true,
  });

  // Cross-role URL entry is blocked
  assert.equal(parseProfileRoute("#/profile/doctor", patientActor, true).authorized, false);
  assert.equal(parseProfileRoute("#/profile/clinic-admin", doctorActor, true).authorized, false);
  assert.equal(parseProfileRoute("#/profile/patient", adminActor, true).authorized, false);

  // Unauthenticated access is blocked
  assert.equal(parseProfileRoute("#/profile/patient", patientActor, false).authorized, false);
});

test("validateProfileInput validates name and E.164 phone format", () => {
  assert.equal(validateProfileInput({ fullName: "   ", phoneE164: "+919876543210" }).valid, false);
  assert.equal(validateProfileInput({ fullName: "Akash", phoneE164: "9876543210" }).valid, false);
  assert.deepEqual(validateProfileInput({ fullName: "  Akash Prabhu ", phoneE164: " +919876543210 " }), {
    valid: true,
    fullName: "Akash Prabhu",
    phoneE164: "+919876543210",
    error: "",
  });
});

test("categorizeAppointments groups all appointment lifecycle statuses accurately", () => {
  const grouped = categorizeAppointments([
    { id: "1", status: "pending" },
    { id: "2", status: "confirmed" },
    { id: "3", status: "completed" },
    { id: "4", status: "cancelled" },
    { id: "5", status: "rejected" },
    { id: "6", status: "expired" },
    { id: "7", status: "no_show" },
    { id: "8", status: "rescheduled" },
  ]);

  assert.equal(grouped.upcoming.length, 2);
  assert.equal(grouped.completed.length, 1);
  assert.equal(grouped.cancelled.length, 1);
  assert.equal(grouped.rejectedOrExpired.length, 2);
  assert.equal(grouped.noShow.length, 1);
  assert.equal(grouped.other.length, 1);
});
