export function resolveUserRole(actor) {
  if (actor?.isClinicAdmin) return "clinic_admin";
  if (actor?.isDoctor) return "doctor";
  return "patient";
}

export function getProfileHashForRole(role) {
  if (role === "clinic_admin") return "#/profile/clinic-admin";
  if (role === "doctor") return "#/profile/doctor";
  return "#/profile/patient";
}

export function parseProfileRoute(hash, actor, isAuthenticated) {
  const normalized = (hash || "").trim().toLowerCase();
  if (!normalized.startsWith("#/profile")) {
    return { isProfilePage: false, requestedRole: null, resolvedRole: null, authorized: true };
  }

  if (!isAuthenticated) {
    return { isProfilePage: true, requestedRole: null, resolvedRole: null, authorized: false };
  }

  const resolvedRole = resolveUserRole(actor);
  if (normalized === "#/profile" || normalized === "#/profile/") {
    return { isProfilePage: true, requestedRole: resolvedRole, resolvedRole, authorized: true };
  }

  const slugMap = {
    "#/profile/patient": "patient",
    "#/profile/doctor": "doctor",
    "#/profile/clinic-admin": "clinic_admin",
  };
  const requestedRole = slugMap[normalized] ?? null;
  const authorized = Boolean(requestedRole && requestedRole === resolvedRole);

  return {
    isProfilePage: true,
    requestedRole,
    resolvedRole,
    authorized,
  };
}

export function validateProfileInput({ fullName, phoneE164 }) {
  const trimmedName = typeof fullName === "string" ? fullName.trim() : "";
  const trimmedPhone = typeof phoneE164 === "string" ? phoneE164.trim() : "";

  if (!trimmedName || trimmedName.length > 120) {
    return {
      valid: false,
      fullName: trimmedName,
      phoneE164: trimmedPhone,
      error: !trimmedName
        ? "Please enter your full name."
        : "Full name cannot exceed 120 characters.",
    };
  }

  if (!/^\+[1-9][0-9]{7,14}$/.test(trimmedPhone)) {
    return {
      valid: false,
      fullName: trimmedName,
      phoneE164: trimmedPhone,
      error: "Please enter a valid phone number in E.164 format (e.g. +919876543210).",
    };
  }

  return { valid: true, fullName: trimmedName, phoneE164: trimmedPhone, error: "" };
}

export function categorizeAppointments(appointments = []) {
  const groups = {
    upcoming: [],
    completed: [],
    cancelled: [],
    rejectedOrExpired: [],
    noShow: [],
    other: [],
  };

  for (const appt of appointments) {
    const status = appt?.status;
    if (status === "pending" || status === "pending_approval" || status === "confirmed") {
      groups.upcoming.push(appt);
    } else if (status === "completed") {
      groups.completed.push(appt);
    } else if (status === "cancelled") {
      groups.cancelled.push(appt);
    } else if (status === "rejected" || status === "expired") {
      groups.rejectedOrExpired.push(appt);
    } else if (status === "no_show") {
      groups.noShow.push(appt);
    } else {
      groups.other.push(appt);
    }
  }

  return groups;
}
