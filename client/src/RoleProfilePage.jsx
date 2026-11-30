import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Buildings,
  CalendarCheck,
  CheckCircle,
  Clock,
  EnvelopeSimple,
  FloppyDisk,
  PencilSimple,
  Phone,
  ShieldCheck,
  Stethoscope,
  User,
  Warning,
  X,
} from "@phosphor-icons/react";
import { fetchRoleProfile, saveRoleProfile } from "./lib/patientProfileApi.js";
import { categorizeAppointments, validateProfileInput } from "./lib/profileHelpers.js";

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const ROLE_META = {
  patient: {
    kicker: "PATIENT ACCOUNT",
    title: "Patient Profile",
    subtitle: "Review your personal contact details and complete appointment booking history.",
    badgeLabel: "Patient",
    appointmentsLabel: "View Full Appointments",
  },
  doctor: {
    kicker: "PROVIDER PROFILE",
    title: "Doctor Profile",
    subtitle: "Manage your personal contact information and review your clinical credentials, affiliations, and consultation history.",
    badgeLabel: "Doctor",
    appointmentsLabel: "Open Doctor Workspace",
  },
  clinic_admin: {
    kicker: "CLINIC ADMINISTRATION",
    title: "Clinic Admin Profile",
    subtitle: "Manage your personal contact details and review your assigned clinics, operations overview, and audit activity.",
    badgeLabel: "Clinic Admin",
    appointmentsLabel: "Open Admin Portal",
  },
};

function formatDateTime(isoString, timezone) {
  if (!isoString) return "—";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(new Date(isoString));
  } catch {
    return isoString;
  }
}

export default function RoleProfilePage({
  role,
  user,
  appointments = [],
  appointmentsLoading = false,
  appointmentsError = "",
  pendingAffiliations = [],
  onProfileUpdated,
  onNavigateDashboard,
  onNavigateAppointments,
}) {
  const meta = ROLE_META[role] ?? ROLE_META.patient;

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [fullName, setFullName] = useState(() => user?.user_metadata?.full_name || "");
  const [phoneE164, setPhoneE164] = useState(
    () => user?.user_metadata?.phone_e164 || user?.user_metadata?.phone || "",
  );
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [historyFilter, setHistoryFilter] = useState("all");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError("");
      setIsEditing(false);
      setSaveMessage("");
      setSaveError("");
      try {
        const data = await fetchRoleProfile(role);
        if (cancelled) return;
        if (data) {
          setProfile(data);
          if (data.fullName) setFullName(data.fullName);
          if (data.phoneE164) setPhoneE164(data.phoneE164);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err?.message || "Failed to load profile information.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [role, user?.id]);

  const savedFullName = profile?.fullName || user?.user_metadata?.full_name || "Not provided";
  const savedPhone =
    profile?.phoneE164 || user?.user_metadata?.phone_e164 || user?.user_metadata?.phone || "Not provided";
  const savedEmail = profile?.email || user?.email || "—";

  function handleStartEdit() {
    setFullName(profile?.fullName || user?.user_metadata?.full_name || "");
    setPhoneE164(
      profile?.phoneE164 || user?.user_metadata?.phone_e164 || user?.user_metadata?.phone || "",
    );
    setSaveError("");
    setSaveMessage("");
    setIsEditing(true);
  }

  function handleCancelEdit() {
    setFullName(profile?.fullName || user?.user_metadata?.full_name || "");
    setPhoneE164(
      profile?.phoneE164 || user?.user_metadata?.phone_e164 || user?.user_metadata?.phone || "",
    );
    setSaveError("");
    setIsEditing(false);
  }

  async function handleSaveSubmit(event) {
    event.preventDefault();
    if (saving) return;

    setSaveError("");
    setSaveMessage("");
    const check = validateProfileInput({ fullName, phoneE164 });
    if (!check.valid) {
      setSaveError(check.error);
      return;
    }

    setSaving(true);
    try {
      const updated = await saveRoleProfile(role, {
        fullName: check.fullName,
        phoneE164: check.phoneE164,
      });
      const resolvedName = updated?.fullName ?? check.fullName;
      const resolvedPhone = updated?.phoneE164 ?? check.phoneE164;

      setProfile((prev) => ({
        ...(prev ?? {}),
        ...(updated && typeof updated === "object" ? updated : {}),
        fullName: resolvedName,
        phoneE164: resolvedPhone,
      }));
      setFullName(resolvedName);
      setPhoneE164(resolvedPhone);
      setIsEditing(false);
      setSaveMessage("Profile updated successfully.");
      if (typeof onProfileUpdated === "function") {
        onProfileUpdated({ fullName: resolvedName, phoneE164: resolvedPhone });
      }
    } catch (err) {
      setSaveError(err?.message || "Failed to update profile. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const categorized = useMemo(() => categorizeAppointments(appointments), [appointments]);

  const historyTabs = useMemo(() => {
    const base = [
      { key: "all", label: "All", items: appointments },
      { key: "upcoming", label: "Upcoming", items: categorized.upcoming },
      { key: "completed", label: "Completed", items: categorized.completed },
      { key: "cancelled", label: "Cancelled", items: categorized.cancelled },
      { key: "rejectedOrExpired", label: "Rejected / Expired", items: categorized.rejectedOrExpired },
    ];
    if (role === "doctor" || categorized.noShow.length > 0) {
      base.push({ key: "noShow", label: "No-Show", items: categorized.noShow });
    }
    if (categorized.other.length > 0) {
      base.push({ key: "other", label: "Other", items: categorized.other });
    }
    return base;
  }, [appointments, categorized, role]);

  const visibleAppointments =
    historyTabs.find((tab) => tab.key === historyFilter)?.items ?? appointments;

  return (
    <section className="profile-page-shell" aria-labelledby="profile-page-heading">
      <div className="profile-page-topbar">
        <button
          type="button"
          className="button button-outline button-small"
          onClick={onNavigateDashboard}
        >
          <ArrowLeft size={15} /> Back to Dashboard
        </button>
        <button
          type="button"
          className="button button-primary button-small"
          onClick={onNavigateAppointments}
        >
          <CalendarCheck size={15} /> {meta.appointmentsLabel}
        </button>
      </div>

      <div className="profile-hero-card">
        <div className="profile-hero-identity">
          <div className="patient-avatar-circle profile-avatar-lg">
            {role === "clinic_admin" ? (
              <ShieldCheck size={28} weight="bold" />
            ) : role === "doctor" ? (
              <Stethoscope size={28} weight="bold" />
            ) : (
              <User size={28} weight="bold" />
            )}
          </div>
          <div>
            <div className="auth-badge-row">
              <span className="section-kicker">{meta.kicker}</span>
              <span className="auth-role-pill">{meta.badgeLabel}</span>
            </div>
            <h1 id="profile-page-heading">{meta.title}</h1>
            <p className="patient-profile-subtitle">{meta.subtitle}</p>
          </div>
        </div>
        {!loading && !isEditing && (
          <button
            type="button"
            className="button button-primary"
            onClick={handleStartEdit}
          >
            <PencilSimple size={16} /> Edit Profile
          </button>
        )}
      </div>

      {loadError && (
        <p className="booking-feedback error" role="alert">
          <Warning size={16} /> {loadError}
        </p>
      )}
      {saveError && (
        <p className="booking-feedback error" role="alert">
          <Warning size={16} /> {saveError}
        </p>
      )}
      {saveMessage && (
        <p className="booking-feedback success" role="status">
          <CheckCircle size={16} /> {saveMessage}
        </p>
      )}

      {loading ? (
        <div className="profile-section-card">
          <p className="appointment-state">Loading profile details…</p>
        </div>
      ) : (
        <div className="profile-sections-stack">
          {/* Personal Information (Read-only default, explicit Edit mode) */}
          <section className="profile-section-card" aria-labelledby="personal-info-heading">
            <div className="profile-section-header">
              <div>
                <h2 id="personal-info-heading">Personal Information</h2>
                <p className="field-hint">
                  {isEditing
                    ? "Update your authorized contact details below. Identity email and role permissions are read-only."
                    : "Your verified contact details used across MEDISLOT."}
                </p>
              </div>
              {!isEditing && (
                <button
                  type="button"
                  className="button button-outline button-small"
                  onClick={handleStartEdit}
                >
                  <PencilSimple size={15} /> Edit Profile
                </button>
              )}
            </div>

            {!isEditing ? (
              <dl className="profile-readonly-grid">
                <div className="profile-readonly-item">
                  <dt>Full Name</dt>
                  <dd>{savedFullName}</dd>
                </div>
                <div className="profile-readonly-item">
                  <dt>Email Address</dt>
                  <dd>
                    <EnvelopeSimple size={15} /> {savedEmail}
                  </dd>
                </div>
                <div className="profile-readonly-item">
                  <dt>Mobile Number (E.164)</dt>
                  <dd>
                    <Phone size={15} /> {savedPhone}
                  </dd>
                </div>
                <div className="profile-readonly-item">
                  <dt>Account Role</dt>
                  <dd>{meta.badgeLabel}</dd>
                </div>
                {role === "patient" && (
                  <div className="profile-readonly-item">
                    <dt>Patient Record Status</dt>
                    <dd>{profile?.hasPatientRecord ? "Active Patient Record" : "Profile Ready"}</dd>
                  </div>
                )}
              </dl>
            ) : (
              <form onSubmit={handleSaveSubmit} className="patient-profile-form" noValidate>
                <div className="profile-form-grid">
                  <div className="form-group">
                    <label htmlFor="role-profile-name">
                      Full Name <span className="required-star">*</span>
                    </label>
                    <input
                      id="role-profile-name"
                      type="text"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      disabled={saving}
                      autoFocus
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="role-profile-phone">
                      Mobile Number (E.164) <span className="required-star">*</span>
                    </label>
                    <input
                      id="role-profile-phone"
                      type="tel"
                      required
                      value={phoneE164}
                      onChange={(e) => setPhoneE164(e.target.value)}
                      placeholder="+919876543210"
                      disabled={saving}
                    />
                  </div>
                  <div className="form-group full-width">
                    <label htmlFor="role-profile-email">Registered Email (Read-only)</label>
                    <div className="read-only-email-box">
                      <EnvelopeSimple size={16} />
                      <input id="role-profile-email" type="email" value={savedEmail} readOnly disabled />
                    </div>
                  </div>
                </div>
                <div className="profile-form-actions">
                  <button type="submit" className="button button-primary" disabled={saving}>
                    <FloppyDisk size={16} /> {saving ? "Saving…" : "Save Changes"}
                  </button>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={handleCancelEdit}
                    disabled={saving}
                  >
                    <X size={16} /> Cancel
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Doctor-only Credentials, Specializations, Clinics & Services */}
          {role === "doctor" && (
            <section className="profile-section-card" aria-labelledby="doctor-credentials-heading">
              <div className="profile-section-header">
                <div>
                  <h2 id="doctor-credentials-heading">Clinical Credentials &amp; Clinic Affiliations</h2>
                  <p className="field-hint">
                    Professional title, specializations, clinic affiliations, and fees are managed through clinic review workflows.
                  </p>
                </div>
              </div>
              <dl className="profile-readonly-grid">
                <div className="profile-readonly-item">
                  <dt>Professional Title</dt>
                  <dd>{profile?.professionalTitle || "Practitioner"}</dd>
                </div>
                <div className="profile-readonly-item">
                  <dt>Specializations</dt>
                  <dd>
                    {profile?.specializations?.length
                      ? profile.specializations.map((s) => s.name).join(", ")
                      : "None recorded"}
                  </dd>
                </div>
                {profile?.bio && (
                  <div className="profile-readonly-item full-width">
                    <dt>Clinical Bio</dt>
                    <dd>{profile.bio}</dd>
                  </div>
                )}
              </dl>

              <h3 className="profile-subsection-title">Associated Clinics, Services &amp; Availability</h3>
              {!profile?.affiliations?.length ? (
                <p className="appointment-state">No clinic affiliations found for this doctor account.</p>
              ) : (
                <div className="profile-affiliations-grid">
                  {profile.affiliations.map((aff) => (
                    <article className="profile-subcard" key={aff.id}>
                      <div className="profile-subcard-head">
                        <strong>
                          <Buildings size={15} /> {aff.clinicName}
                        </strong>
                        <span className={`appointment-status status-${aff.verificationStatus}`}>
                          {aff.verificationStatus}
                        </span>
                      </div>
                      <p className="field-hint">
                        {[aff.clinicAddress, aff.clinicCity].filter(Boolean).join(", ")} ({aff.timezone})
                      </p>
                      {aff.services?.length > 0 && (
                        <ul className="profile-service-list">
                          {aff.services.map((svc) => (
                            <li key={svc.id}>
                              <span>{svc.displayName}</span>
                              <span>
                                {svc.durationMinutes} min ·{" "}
                                {svc.consultationFee != null ? `₹${svc.consultationFee}` : "Fee not set"}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {aff.schedules?.length > 0 && (
                        <div className="profile-schedule-summary">
                          <Clock size={14} />{" "}
                          {aff.schedules
                            .map((s) => `${WEEKDAY_NAMES[s.weekday] ?? `Day ${s.weekday}`} ${s.startsAt.slice(0, 5)}–${s.endsAt.slice(0, 5)}`)
                            .join(" · ")}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Clinic Admin Assigned Clinics & Operations Overview */}
          {role === "clinic_admin" && (
            <>
              <section className="profile-section-card" aria-labelledby="admin-clinics-heading">
                <div className="profile-section-header">
                  <div>
                    <h2 id="admin-clinics-heading">Assigned Clinics &amp; Operations Overview</h2>
                    <p className="field-hint">
                      Clinic associations and administrative permissions are read-only and enforced by clinic membership RLS.
                    </p>
                  </div>
                </div>
                <div className="profile-ops-strip">
                  <div className="profile-ops-stat">
                    <span>Authorized Clinics</span>
                    <strong>{profile?.clinics?.length ?? 0}</strong>
                  </div>
                  <div className="profile-ops-stat">
                    <span>Upcoming Appointments</span>
                    <strong>{categorized.upcoming.length}</strong>
                  </div>
                  <div className="profile-ops-stat">
                    <span>Pending Affiliations</span>
                    <strong>{pendingAffiliations.length}</strong>
                  </div>
                  <div className="profile-ops-stat">
                    <span>Completed Appointments</span>
                    <strong>{categorized.completed.length}</strong>
                  </div>
                </div>

                {!profile?.clinics?.length ? (
                  <p className="appointment-state">No active clinic assignments found.</p>
                ) : (
                  <div className="profile-affiliations-grid">
                    {profile.clinics.map((clinic) => (
                      <article className="profile-subcard" key={clinic.id}>
                        <div className="profile-subcard-head">
                          <strong>
                            <Buildings size={15} /> {clinic.name}
                          </strong>
                          <span className="appointment-status status-confirmed">
                            {clinic.isActive ? "Active" : "Inactive"}
                          </span>
                        </div>
                        <p className="field-hint">
                          {[clinic.addressLine1, clinic.city].filter(Boolean).join(", ")} · {clinic.timezone}
                        </p>
                        <p className="field-hint">
                          {clinic.contactPhone} · {clinic.contactEmail}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="profile-section-card" aria-labelledby="admin-activity-heading">
                <div className="profile-section-header">
                  <div>
                    <h2 id="admin-activity-heading">Administrative Activity History</h2>
                    <p className="field-hint">
                      Recent audit log entries across clinics you administer.
                    </p>
                  </div>
                </div>
                {!profile?.activityHistory?.length ? (
                  <p className="appointment-state">No administrative audit entries recorded yet.</p>
                ) : (
                  <div className="profile-history-list">
                    {profile.activityHistory.map((entry) => (
                      <article className="profile-history-row" key={entry.id}>
                        <div className="profile-history-main">
                          <strong>{entry.action}</strong>
                          <span className="field-hint">
                            {entry.clinicName} · {entry.entityType}
                            {entry.reason ? ` · Reason: ${entry.reason}` : ""}
                          </span>
                        </div>
                        <div className="profile-history-meta">
                          <span className={`appointment-status status-${entry.outcome === "success" ? "confirmed" : "rejected"}`}>
                            {entry.outcome}
                          </span>
                          <span className="field-hint">{formatDateTime(entry.createdAt)}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {/* Patient & Doctor Appointment Booking History */}
          {(role === "patient" || role === "doctor") && (
            <section className="profile-section-card" aria-labelledby="profile-appointments-heading">
              <div className="profile-section-header">
                <div>
                  <h2 id="profile-appointments-heading">
                    {role === "doctor" ? "Assigned Appointment History" : "Appointment Booking History"}
                  </h2>
                  <p className="field-hint">
                    {role === "doctor"
                      ? "Patient consultations assigned to you, scoped by doctor RLS."
                      : "Your own appointment bookings across MEDISLOT clinics."}
                  </p>
                </div>
                <button
                  type="button"
                  className="button button-outline button-small"
                  onClick={onNavigateAppointments}
                >
                  {meta.appointmentsLabel}
                </button>
              </div>

              <div className="profile-history-tabs" role="tablist" aria-label="Appointment status categories">
                {historyTabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={historyFilter === tab.key}
                    className={`button button-small ${historyFilter === tab.key ? "button-primary" : "button-outline"}`}
                    onClick={() => setHistoryFilter(tab.key)}
                  >
                    {tab.label} ({tab.items.length})
                  </button>
                ))}
              </div>

              {appointmentsLoading && <p className="appointment-state">Loading appointment history…</p>}
              {appointmentsError && (
                <p className="booking-feedback error" role="alert">
                  <Warning size={16} /> {appointmentsError}
                </p>
              )}
              {!appointmentsLoading && !appointmentsError && visibleAppointments.length === 0 && (
                <p className="appointment-state">No appointments found in this category.</p>
              )}

              {!appointmentsLoading && !appointmentsError && visibleAppointments.length > 0 && (
                <div className="profile-history-list">
                  {visibleAppointments.map((appt) => {
                    const service = appt.service;
                    const dc = service?.doctor_clinic;
                    const clinic = dc?.clinic;
                    const doc = dc?.doctor;
                    const docName = doc?.profile?.full_name ? `Dr. ${doc.profile.full_name}` : null;
                    const docTitle = doc?.professional_title || doc?.profile?.professional_title;

                    return (
                      <article className="profile-history-row" key={appt.id}>
                        <div className="profile-history-main">
                          <div className="profile-history-title-line">
                            <strong>{service?.display_name || "Consultation"}</strong>
                            {appt.booking_reference && (
                              <span className="booking-ref-tag">Ref: {appt.booking_reference}</span>
                            )}
                          </div>
                          <span className="field-hint">
                            {role === "doctor"
                              ? `Patient: ${appt.patient?.full_name || "Patient"}`
                              : docName
                                ? `${docName}${docTitle ? ` (${docTitle})` : ""}`
                                : "Assigned Practitioner"}
                            {clinic?.name ? ` · ${clinic.name}` : ""}
                          </span>
                          <span className="field-hint">
                            {formatDateTime(appt.scheduled_start_at, appt.clinic_timezone)}
                          </span>
                        </div>
                        <div className="profile-history-meta">
                          <span className={`appointment-status status-${appt.status}`}>
                            {appt.status.replaceAll("_", " ")}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </section>
  );
}
