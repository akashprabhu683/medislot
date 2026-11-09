import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "./lib/api.js";
import {
  Buildings,
  CalendarCheck,
  CheckCircle,
  Clock,
  Funnel,
  MapPin,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  XCircle,
} from "@phosphor-icons/react";

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function localToday() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
}

function initialAnalyticsRange() {
  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 29);
  const toLocal = (d) =>
    new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 10);
  return { from: toLocal(start), to: toLocal(today) };
}

function editableSessions(rows = [], today = localToday()) {
  return rows.map((row) => ({
    weekday: String(row.weekday),
    starts_at_local: row.starts_at_local,
    ends_at_local: row.ends_at_local,
    effective_from: row.effective_from < today ? today : row.effective_from,
    effective_to: row.effective_to ?? "",
  }));
}

function formatConflict(conflict, timezone) {
  const date = new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(conflict.scheduled_start_at));
  return `${conflict.booking_reference} · ${date}`;
}

function formatMinutesHuman(mins) {
  const n = Number(mins);
  if (!Number.isFinite(n) || n <= 0) return "No cutoff (0 minutes)";
  if (n < 60) return `${n} minute${n === 1 ? "" : "s"}`;
  const hours = Math.floor(n / 60);
  const remainingMins = n % 60;
  if (hours < 24) {
    return remainingMins > 0
      ? `${hours} hr ${remainingMins} min (${n} mins)`
      : `${hours} hour${hours === 1 ? "" : "s"} (${n} mins)`;
  }
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return remainingHours > 0
    ? `${days}d ${remainingHours}h (${n} mins)`
    : `${days} day${days === 1 ? "" : "s"} (${n} mins)`;
}

const numberFormat = new Intl.NumberFormat("en-IN");

export default function ClinicAdminDashboardPanel({
  adminProfile,
  pendingAffiliations = [],
  affiliationsLoading = false,
  onAffiliationReview,
  affiliationActionLoading = "",
  affiliationMessage = "",
  appointments = [],
  onStaffAction,
  actionLoading = "",
  actionMessage = "",
  onCancelAppointment,
}) {
  const [activeTab, setActiveTab] = useState("affiliations");
  const [selectedClinicId, setSelectedClinicId] = useState("all");

  // Administered Clinics state
  const [adminClinics, setAdminClinics] = useState([]);
  const [clinicsLoading, setClinicsLoading] = useState(true);
  const [clinicsError, setClinicsError] = useState("");

  // Schedule targets (clinics with operating hours & policy, and doctor affiliations)
  const [scheduleTargets, setScheduleTargets] = useState({ clinics: [], doctor_affiliations: [] });
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [scheduleSaveLoading, setScheduleSaveLoading] = useState(false);
  const [scheduleMessage, setScheduleMessage] = useState("");
  const [scheduleConflicts, setConflicts] = useState([]);

  // Selected clinic configuration state
  const [configClinicId, setConfigClinicId] = useState("");
  const [policyForm, setPolicyForm] = useState({ confirmationMode: "instant", cancellationCutoff: "120" });
  const [policySaving, setPolicySaving] = useState(false);
  const [policyMessage, setPolicyMessage] = useState("");
  const [clinicSessions, setClinicSessions] = useState([]);

  // Doctor schedule state
  const [selectedDoctorAffiliationId, setSelectedDoctorAffiliationId] = useState("");
  const [doctorSessions, setDoctorSessions] = useState([]);

  // Analytics state
  const initialRange = initialAnalyticsRange();
  const [analyticsFrom, setAnalyticsFrom] = useState(initialRange.from);
  const [analyticsTo, setAnalyticsTo] = useState(initialRange.to);
  const [analyticsClinics, setAnalyticsClinics] = useState([]);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState("");

  // Rejection prompt state for affiliations
  const [rejectPromptAffiliationId, setRejectPromptAffiliationId] = useState(null);
  const [rejectReasonText, setRejectReasonText] = useState("");

  // Cancellation prompt state for appointments
  const [cancelPromptApptId, setCancelPromptApptId] = useState(null);
  const [cancelReasonText, setCancelReasonText] = useState("");

  // 1. Fetch administered clinics
  const loadAdminClinics = useCallback(async () => {
    setClinicsLoading(true);
    setClinicsError("");
    try {
      const res = await apiRequest("/api/v1/clinic-admin/clinics");
      setAdminClinics(res.clinics ?? []);
    } catch (err) {
      setClinicsError(err.message || "Administered clinics could not be loaded.");
    } finally {
      setClinicsLoading(false);
    }
  }, []);

  // 2. Fetch schedule targets (operating hours, policy version, doctor affiliations)
  const loadScheduleTargets = useCallback(async () => {
    setScheduleLoading(true);
    try {
      const data = await apiRequest("/api/v1/schedules/targets");
      const next = {
        clinics: data.clinics ?? [],
        doctor_affiliations: data.doctor_affiliations ?? [],
      };
      setScheduleTargets(next);
      if (!configClinicId && next.clinics.length > 0) {
        setConfigClinicId(next.clinics[0].clinic_id);
      }
      if (!selectedDoctorAffiliationId && next.doctor_affiliations.length > 0) {
        setSelectedDoctorAffiliationId(next.doctor_affiliations[0].doctor_clinic_id);
      }
    } catch (err) {
      setScheduleMessage(err.message || "Schedule settings could not be loaded.");
    } finally {
      setScheduleLoading(false);
    }
  }, [configClinicId, selectedDoctorAffiliationId]);

  // 3. Fetch analytics
  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true);
    setAnalyticsError("");
    try {
      const res = await apiRequest(
        `/api/v1/clinic-admin/analytics?from=${encodeURIComponent(analyticsFrom)}&to=${encodeURIComponent(analyticsTo)}`,
      );
      setAnalyticsClinics(res.clinics ?? []);
    } catch (err) {
      setAnalyticsError(err.message || "Clinic analytics could not be loaded.");
    } finally {
      setAnalyticsLoading(false);
    }
  }, [analyticsFrom, analyticsTo]);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    void loadAdminClinics();
    void loadScheduleTargets();
  }, [loadAdminClinics, loadScheduleTargets]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  // Synchronize clinic configuration draft when selected config clinic changes
  const activeConfigClinic = useMemo(
    () => scheduleTargets.clinics.find((c) => c.clinic_id === configClinicId),
    [scheduleTargets.clinics, configClinicId],
  );

  useEffect(() => {
    if (!activeConfigClinic) {
      setClinicSessions([]);
      return;
    }
    setClinicSessions(
      editableSessions(activeConfigClinic.sessions, activeConfigClinic.local_today || localToday()),
    );
    setPolicyForm({
      confirmationMode: activeConfigClinic.confirmation_mode || "instant",
      cancellationCutoff: String(activeConfigClinic.patient_cancellation_cutoff_minutes ?? 120),
    });
    setPolicyMessage("");
    setScheduleMessage("");
    setConflicts([]);
  }, [activeConfigClinic]);

  // Synchronize doctor schedule draft when selected doctor affiliation changes
  const activeDoctorAffiliation = useMemo(
    () => scheduleTargets.doctor_affiliations.find((a) => a.doctor_clinic_id === selectedDoctorAffiliationId),
    [scheduleTargets.doctor_affiliations, selectedDoctorAffiliationId],
  );

  useEffect(() => {
    if (!activeDoctorAffiliation) {
      setDoctorSessions([]);
      return;
    }
    setDoctorSessions(
      editableSessions(activeDoctorAffiliation.sessions, activeDoctorAffiliation.local_today || localToday()),
    );
  }, [activeDoctorAffiliation]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Filtered appointments by selected clinic
  const filteredAppointments = useMemo(() => {
    if (selectedClinicId === "all") return appointments;
    return appointments.filter((app) => app.clinic_id === selectedClinicId || app.clinic_timezone === adminClinics.find(c => c.id === selectedClinicId)?.timezone);
  }, [appointments, selectedClinicId, adminClinics]);

  // Aggregate summary metrics across all administered clinics
  const aggregatedMetrics = useMemo(() => {
    return analyticsClinics.reduce(
      (acc, c) => ({
        total: acc.total + (c.total_appointments || 0),
        pending: acc.pending + (c.pending_approvals || 0),
        confirmed: acc.confirmed + (c.confirmed || 0),
        completed: acc.completed + (c.completed || 0),
        cancelled: acc.cancelled + (c.cancelled || 0),
        rejected: acc.rejected + (c.rejected || 0),
        noShow: acc.noShow + (c.no_show || 0),
      }),
      { total: 0, pending: 0, confirmed: 0, completed: 0, cancelled: 0, rejected: 0, noShow: 0 },
    );
  }, [analyticsClinics]);

  // Handlers for Clinic Booking Policy
  async function handleSaveBookingPolicy(e) {
    e.preventDefault();
    if (!activeConfigClinic || policySaving) return;
    setPolicySaving(true);
    setPolicyMessage("");
    try {
      const result = await apiRequest(`/api/v1/schedules/clinics/${configClinicId}/booking-policy`, {
        method: "PUT",
        body: JSON.stringify({
          confirmationMode: policyForm.confirmationMode,
          patientCancellationCutoffMinutes: Number(policyForm.cancellationCutoff),
        }),
      });
      setPolicyMessage(
        `Booking policy saved. New bookings will snapshot policy version ${result.policy_version}.`,
      );
      await loadScheduleTargets();
    } catch (err) {
      setPolicyMessage(err.message || "Booking policy could not be saved.");
    } finally {
      setPolicySaving(false);
    }
  }

  // Handlers for Clinic Operating Hours
  async function handleSaveOperatingHours(e) {
    e.preventDefault();
    if (!activeConfigClinic || scheduleSaveLoading) return;
    setScheduleSaveLoading(true);
    setScheduleMessage("");
    setConflicts([]);
    const payload = clinicSessions.map((session) => ({
      weekday: Number(session.weekday),
      starts_at_local: session.starts_at_local,
      ends_at_local: session.ends_at_local,
      effective_from: session.effective_from,
      effective_to: session.effective_to || null,
    }));
    try {
      const result = await apiRequest(`/api/v1/schedules/clinics/${configClinicId}/operating-hours`, {
        method: "PUT",
        body: JSON.stringify({ sessions: payload }),
      });
      setConflicts(result.conflicts ?? []);
      setScheduleMessage(
        result.conflict_count
          ? `Operating hours saved. ${result.conflict_count} future appointment(s) fall outside new hours and need review.`
          : "Operating hours saved successfully. No future appointment conflicts.",
      );
      await loadScheduleTargets();
    } catch (err) {
      setScheduleMessage(err.message || "Operating hours could not be saved.");
    } finally {
      setScheduleSaveLoading(false);
    }
  }

  // Handlers for Doctor Schedule
  async function handleSaveDoctorSchedule(e) {
    e.preventDefault();
    if (!activeDoctorAffiliation || scheduleSaveLoading) return;
    setScheduleSaveLoading(true);
    setScheduleMessage("");
    setConflicts([]);
    const payload = doctorSessions.map((session) => ({
      weekday: Number(session.weekday),
      starts_at_local: session.starts_at_local,
      ends_at_local: session.ends_at_local,
      effective_from: session.effective_from,
      effective_to: session.effective_to || null,
    }));
    try {
      const result = await apiRequest(
        `/api/v1/schedules/doctor-affiliations/${selectedDoctorAffiliationId}/weekly-schedule`,
        {
          method: "PUT",
          body: JSON.stringify({ sessions: payload }),
        },
      );
      setConflicts(result.conflicts ?? []);
      setScheduleMessage(
        result.conflict_count
          ? `Doctor schedule saved. ${result.conflict_count} appointment(s) need review.`
          : "Doctor schedule saved successfully.",
      );
      await loadScheduleTargets();
    } catch (err) {
      setScheduleMessage(err.message || "Doctor schedule could not be saved.");
    } finally {
      setScheduleSaveLoading(false);
    }
  }

  // Quick preset filter for analytics
  function applyPresetDays(days) {
    const today = new Date();
    const start = new Date(today);
    start.setDate(start.getDate() - (days - 1));
    const toLocal = (d) =>
      new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    setAnalyticsFrom(toLocal(start));
    setAnalyticsTo(toLocal(today));
  }

  return (
    <div className="clinic-admin-dashboard-container">
      {/* 1. Administrator Header & Authorized Clinics Bar */}
      <section className="clinic-admin-header-card">
        <div className="clinic-admin-header-main">
          <div className="admin-avatar-circle">
            <Buildings size={28} weight="bold" />
          </div>
          <div className="admin-info-col">
            <div className="admin-title-row">
              <h2>Clinic Administration Portal</h2>
              <span className="admin-verified-badge">
                <ShieldCheck size={14} weight="fill" /> Authorized Administrator
              </span>
              {adminProfile?.email && (
                <span className="admin-email-tag" style={{ fontSize: "11px", color: "#6a7d8c" }}>
                  ({adminProfile.email})
                </span>
              )}
            </div>
            <p className="admin-subtext">
              Configure clinic operating hours, booking confirmation policies, doctor affiliations, and clinic performance.
            </p>
            {clinicsLoading && (
              <p className="appointment-state" style={{ margin: "6px 0" }}>Loading authorized clinics…</p>
            )}
            {clinicsError && (
              <p className="booking-feedback error" role="alert" style={{ margin: "6px 0" }}>{clinicsError}</p>
            )}
            {adminClinics.length > 0 && (
              <div className="admin-clinics-pill-bar">
                <span className="pill-bar-label">Authorized Clinics:</span>
                {adminClinics.map((c) => (
                  <span className="admin-clinic-pill" key={c.id}>
                    <MapPin size={12} /> {c.name} ({c.city})
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Top Analytics Metrics Strip */}
      <section className="clinic-metrics-summary-section">
        <div className="metrics-heading-row">
          <div>
            <span className="section-kicker">CLINIC PERFORMANCE</span>
            <h3>Operations Summary</h3>
          </div>
          <div className="analytics-quick-presets">
            <button
              className="button button-outline button-small"
              type="button"
              onClick={() => applyPresetDays(7)}
            >
              Last 7 Days
            </button>
            <button
              className="button button-outline button-small"
              type="button"
              onClick={() => applyPresetDays(30)}
            >
              Last 30 Days
            </button>
            <button
              className="button button-outline button-small"
              type="button"
              onClick={() => applyPresetDays(90)}
            >
              Last 90 Days
            </button>
          </div>
        </div>

        <div className="doctor-metrics-grid">
          <article className="doctor-metric-card">
            <div className="metric-icon-wrap">
              <CalendarCheck size={22} weight="bold" />
            </div>
            <div>
              <div className="metric-value">{numberFormat.format(aggregatedMetrics.total)}</div>
              <div className="metric-label">Total Visits ({analyticsFrom} to {analyticsTo})</div>
            </div>
          </article>

          <article className={`doctor-metric-card ${aggregatedMetrics.pending > 0 ? "highlight" : ""}`}>
            <div className="metric-icon-wrap">
              <Clock size={22} weight="bold" />
            </div>
            <div>
              <div className="metric-value">{numberFormat.format(aggregatedMetrics.pending)}</div>
              <div className="metric-label">Pending Approval</div>
            </div>
          </article>

          <article className="doctor-metric-card today-card">
            <div className="metric-icon-wrap">
              <CheckCircle size={22} weight="bold" />
            </div>
            <div>
              <div className="metric-value">{numberFormat.format(aggregatedMetrics.confirmed)}</div>
              <div className="metric-label">Confirmed Bookings</div>
            </div>
          </article>

          <article className="doctor-metric-card">
            <div className="metric-icon-wrap">
              <UserCheck size={22} weight="bold" />
            </div>
            <div>
              <div className="metric-value">{numberFormat.format(aggregatedMetrics.completed)}</div>
              <div className="metric-label">Completed Care</div>
            </div>
          </article>
        </div>
      </section>

      {/* 3. Navigation Tabs */}
      <nav className="clinic-admin-nav-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "affiliations"}
          className={`tab-btn ${activeTab === "affiliations" ? "active" : ""}`}
          onClick={() => setActiveTab("affiliations")}
        >
          <UserCheck size={16} /> Doctor Affiliations
          {pendingAffiliations.length > 0 && (
            <span className="count-pill">{pendingAffiliations.length}</span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "configuration"}
          className={`tab-btn ${activeTab === "configuration" ? "active" : ""}`}
          onClick={() => setActiveTab("configuration")}
        >
          <Buildings size={16} /> Operating Hours & Policy
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "schedules"}
          className={`tab-btn ${activeTab === "schedules" ? "active" : ""}`}
          onClick={() => setActiveTab("schedules")}
        >
          <Clock size={16} /> Doctor Schedules
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "appointments"}
          className={`tab-btn ${activeTab === "appointments" ? "active" : ""}`}
          onClick={() => setActiveTab("appointments")}
        >
          <CalendarCheck size={16} /> Clinic Appointments
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "analytics"}
          className={`tab-btn ${activeTab === "analytics" ? "active" : ""}`}
          onClick={() => setActiveTab("analytics")}
        >
          <Funnel size={16} /> Analytics Breakdown
        </button>
      </nav>

      {/* 4. Tab Contents */}

      {/* TAB 1: DOCTOR AFFILIATIONS */}
      {activeTab === "affiliations" && (
        <section className="admin-tab-content">
          <div className="affiliation-review-heading">
            <div>
              <span className="section-kicker">PROVIDER ONBOARDING</span>
              <h3>Doctor Affiliation Requests</h3>
            </div>
            <span>{pendingAffiliations.length} pending review</span>
          </div>
          <p className="section-description">
            Doctors requesting to practice at your administered clinics. Approving an affiliation creates active doctor services and makes the doctor discoverable to patients.
          </p>

          {affiliationMessage && (
            <p className="booking-feedback success" role="status">
              {affiliationMessage}
            </p>
          )}

          {affiliationsLoading && (
            <p className="appointment-state">Loading affiliation requests…</p>
          )}

          {!affiliationsLoading && pendingAffiliations.length === 0 ? (
            <div className="empty-discovery-state">
              <CheckCircle size={36} color="#159b8a" />
              <p>There are no pending doctor affiliation requests for your clinics.</p>
            </div>
          ) : (
            <div className="pending-affiliation-list">
              {pendingAffiliations.map((aff) => (
                <article className="doctor-appointment-card urgent-review" key={aff.affiliation_id}>
                  <div className="appointment-card-top">
                    <div>
                      <span className="appointment-clinic-tag">
                        <Buildings size={13} /> {aff.clinic_name}
                      </span>
                      {aff.specialization_name && (
                        <span className="service-pill" style={{ marginLeft: "8px" }}>
                          <Stethoscope size={12} /> {aff.specialization_name}
                        </span>
                      )}
                    </div>
                    <small>
                      Requested {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(aff.requested_at))}
                    </small>
                  </div>

                  <div className="appointment-details-grid">
                    <div>
                      <small className="detail-label">Doctor Name</small>
                      <span className="detail-value">{aff.doctor_full_name}</span>
                    </div>
                    <div>
                      <small className="detail-label">Professional Title</small>
                      <span className="detail-value">{aff.professional_title || "Practitioner"}</span>
                    </div>
                    {aff.service_name && (
                      <div>
                        <small className="detail-label">Proposed Service</small>
                        <span className="detail-value service-name">{aff.service_name}</span>
                      </div>
                    )}
                  </div>

                  {aff.bio && (
                    <p className="doctor-bio-text" style={{ margin: "4px 0" }}>
                      "{aff.bio}"
                    </p>
                  )}

                  <div className="appointment-actions">
                    <button
                      className="button button-primary button-small"
                      type="button"
                      onClick={() => onAffiliationReview(aff.affiliation_id, "approved")}
                      disabled={affiliationActionLoading === aff.affiliation_id}
                    >
                      <CheckCircle size={15} /> {affiliationActionLoading === aff.affiliation_id ? "Saving…" : "Approve Affiliation"}
                    </button>
                    <button
                      className="button button-outline button-small"
                      type="button"
                      onClick={() => setRejectPromptAffiliationId(aff.affiliation_id)}
                      disabled={affiliationActionLoading === aff.affiliation_id}
                    >
                      <XCircle size={15} /> Reject
                    </button>
                  </div>

                  {rejectPromptAffiliationId === aff.affiliation_id && (
                    <div className="reject-reason-box">
                      <label htmlFor={`reject-aff-${aff.affiliation_id}`}>
                        Rejection reason (optional):
                      </label>
                      <input
                        id={`reject-aff-${aff.affiliation_id}`}
                        type="text"
                        maxLength="1000"
                        placeholder="e.g. Specialization not currently accepted at this clinic"
                        value={rejectReasonText}
                        onChange={(e) => setRejectReasonText(e.target.value)}
                      />
                      <div className="reject-actions">
                        <button
                          className="button button-outline button-small"
                          type="button"
                          onClick={() => {
                            setRejectPromptAffiliationId(null);
                            setRejectReasonText("");
                          }}
                        >
                          Cancel
                        </button>
                        <button
                          className="button button-dark button-small"
                          type="button"
                          onClick={() => {
                            onAffiliationReview(aff.affiliation_id, "rejected", rejectReasonText);
                            setRejectPromptAffiliationId(null);
                            setRejectReasonText("");
                          }}
                        >
                          Confirm Rejection
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: OPERATING HOURS & BOOKING POLICY */}
      {activeTab === "configuration" && (
        <section className="admin-tab-content">
          <div className="affiliation-review-heading">
            <div>
              <span className="section-kicker">CLINIC CONFIGURATION</span>
              <h3>Operating Hours & Booking Policy</h3>
            </div>
          </div>
          <p className="section-description">
            Manage weekly facility hours, appointment confirmation mode, and patient cancellation cutoff windows.
          </p>

          {scheduleLoading && (
            <p className="appointment-state">Loading clinic schedules and booking policies…</p>
          )}

          {scheduleTargets.clinics.length > 1 && (
            <div className="appointments-filter-bar">
              <label className="clinic-spec-label">
                Select Clinic to Configure:
                <select
                  className="clinic-filter-select"
                  value={configClinicId}
                  onChange={(e) => setConfigClinicId(e.target.value)}
                >
                  {scheduleTargets.clinics.map((c) => (
                    <option key={c.clinic_id} value={c.clinic_id}>
                      {c.clinic_name} ({c.timezone})
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {activeConfigClinic && (
            <>
              {/* Booking Policy Editor */}
              <form className="booking-policy-editor" onSubmit={handleSaveBookingPolicy}>
                <div>
                  <strong>Booking Confirmation & Cancellation Policy</strong>
                  <p>
                    Policy changes apply only to new bookings. Existing appointments retain their original confirmation mode and cancellation snapshot.
                  </p>
                </div>

                <label>
                  Confirmation Mode
                  <select
                    value={policyForm.confirmationMode}
                    onChange={(e) =>
                      setPolicyForm((cur) => ({ ...cur, confirmationMode: e.target.value }))
                    }
                  >
                    <option value="instant">Instant Confirmation (Automated)</option>
                    <option value="doctor_approval">Doctor / Staff Approval Required</option>
                  </select>
                </label>

                <label>
                  Patient Cancellation Cutoff (Minutes)
                  <input
                    type="number"
                    min="0"
                    max="10080"
                    step="1"
                    required
                    value={policyForm.cancellationCutoff}
                    onChange={(e) =>
                      setPolicyForm((cur) => ({ ...cur, cancellationCutoff: e.target.value }))
                    }
                  />
                  <small className="schedule-policy-version">
                    Window: {formatMinutesHuman(policyForm.cancellationCutoff)}
                  </small>
                </label>

                <div className="schedule-editor-actions">
                  <span className="schedule-policy-version">
                    Current Version: v{activeConfigClinic.policy_version ?? 1}
                  </span>
                  <button className="button button-primary" type="submit" disabled={policySaving}>
                    {policySaving ? "Saving Policy…" : "Save Booking Policy"}
                  </button>
                </div>

                {policyMessage && <p className="booking-feedback success">{policyMessage}</p>}
              </form>

              {/* Operating Hours Editor */}
              <form className="operating-hours-editor" onSubmit={handleSaveOperatingHours}>
                <div className="affiliation-review-heading" style={{ marginTop: "24px" }}>
                  <div>
                    <span className="section-kicker">WEEKLY AVAILABILITY</span>
                    <h4>Clinic Operating Hours ({activeConfigClinic.clinic_name})</h4>
                  </div>
                  <button
                    className="button button-outline button-small"
                    type="button"
                    onClick={() =>
                      setClinicSessions((cur) => [
                        ...cur,
                        {
                          weekday: "1",
                          starts_at_local: "09:00",
                          ends_at_local: "17:00",
                          effective_from: activeConfigClinic.local_today || localToday(),
                          effective_to: "",
                        },
                      ])
                    }
                  >
                    + Add Day Session
                  </button>
                </div>
                <p className="schedule-timezone">
                  All hours use {activeConfigClinic.timezone}. Overnight operating hours must be split into two sessions across midnight.
                </p>

                <div className="schedule-session-list">
                  {clinicSessions.map((session, idx) => (
                    <div className="schedule-session-row" key={idx}>
                      <label>
                        Day
                        <select
                          value={session.weekday}
                          onChange={(e) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) => (i === idx ? { ...s, weekday: e.target.value } : s)),
                            )
                          }
                        >
                          {WEEKDAYS.map((d, dIdx) => (
                            <option key={d} value={String(dIdx + 1)}>
                              {d}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        Opens
                        <input
                          type="time"
                          required
                          value={session.starts_at_local}
                          onChange={(e) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) =>
                                i === idx ? { ...s, starts_at_local: e.target.value } : s,
                              ),
                            )
                          }
                        />
                      </label>

                      <label>
                        Closes
                        <input
                          type="time"
                          required
                          value={session.ends_at_local}
                          onChange={(e) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) =>
                                i === idx ? { ...s, ends_at_local: e.target.value } : s,
                              ),
                            )
                          }
                        />
                      </label>

                      <label>
                        Effective From
                        <input
                          type="date"
                          required
                          min={activeConfigClinic.local_today || localToday()}
                          value={session.effective_from}
                          onChange={(e) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) =>
                                i === idx ? { ...s, effective_from: e.target.value } : s,
                              ),
                            )
                          }
                        />
                      </label>

                      <label>
                        Effective To (Optional)
                        <input
                          type="date"
                          min={session.effective_from || activeConfigClinic.local_today || localToday()}
                          value={session.effective_to}
                          onChange={(e) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) =>
                                i === idx ? { ...s, effective_to: e.target.value } : s,
                              ),
                            )
                          }
                        />
                      </label>

                      <button
                        className="button button-outline schedule-remove"
                        type="button"
                        onClick={() =>
                          setClinicSessions((cur) => cur.filter((_, i) => i !== idx))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>

                <div className="schedule-editor-actions" style={{ marginTop: "16px" }}>
                  <button
                    className="button button-primary"
                    type="submit"
                    disabled={scheduleSaveLoading}
                  >
                    {scheduleSaveLoading ? "Saving Hours…" : "Save Clinic Operating Hours"}
                  </button>
                </div>

                {scheduleMessage && (
                  <p className="booking-feedback success" style={{ marginTop: "12px" }}>
                    {scheduleMessage}
                  </p>
                )}

                {scheduleConflicts.length > 0 && (
                  <div className="schedule-conflict-list">
                    <strong>Appointments affected by schedule update:</strong>
                    {scheduleConflicts.map((c) => (
                      <p key={c.appointment_id}>
                        {formatConflict(c, activeConfigClinic.timezone)}
                      </p>
                    ))}
                  </div>
                )}
              </form>
            </>
          )}
        </section>
      )}

      {/* TAB 3: DOCTOR SCHEDULES */}
      {activeTab === "schedules" && (
        <section className="admin-tab-content">
          <div className="affiliation-review-heading">
            <div>
              <span className="section-kicker">DOCTOR AVAILABILITY</span>
              <h3>Manage Doctor Schedules</h3>
            </div>
          </div>
          <p className="section-description">
            Oversee and adjust recurring consultation hours for doctors affiliated with your administered clinics.
          </p>

          {scheduleTargets.doctor_affiliations.length === 0 ? (
            <p className="appointment-state">No approved doctor affiliations exist for your clinics yet.</p>
          ) : (
            <>
              <label className="schedule-target">
                Select Affiliated Doctor:
                <select
                  value={selectedDoctorAffiliationId}
                  onChange={(e) => setSelectedDoctorAffiliationId(e.target.value)}
                >
                  {scheduleTargets.doctor_affiliations.map((a) => (
                    <option key={a.doctor_clinic_id} value={a.doctor_clinic_id}>
                      {a.doctor_name} · {a.clinic_name}
                    </option>
                  ))}
                </select>
              </label>

              {activeDoctorAffiliation && (
                <form onSubmit={handleSaveDoctorSchedule}>
                  <p className="schedule-timezone">
                    Times use {activeDoctorAffiliation.timezone}. Changes take effect according to each session's effective date.
                  </p>
                  <div className="schedule-session-list">
                    {doctorSessions.map((session, idx) => (
                      <div className="schedule-session-row" key={idx}>
                        <label>
                          Weekday
                          <select
                            value={session.weekday}
                            onChange={(e) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, weekday: e.target.value } : s,
                                ),
                              )
                            }
                          >
                            {WEEKDAYS.map((d, dIdx) => (
                              <option key={d} value={String(dIdx + 1)}>
                                {d}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label>
                          Starts
                          <input
                            type="time"
                            required
                            value={session.starts_at_local}
                            onChange={(e) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, starts_at_local: e.target.value } : s,
                                ),
                              )
                            }
                          />
                        </label>

                        <label>
                          Ends
                          <input
                            type="time"
                            required
                            value={session.ends_at_local}
                            onChange={(e) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, ends_at_local: e.target.value } : s,
                                ),
                              )
                            }
                          />
                        </label>

                        <label>
                          Effective From
                          <input
                            type="date"
                            required
                            min={activeDoctorAffiliation.local_today || localToday()}
                            value={session.effective_from}
                            onChange={(e) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, effective_from: e.target.value } : s,
                                ),
                              )
                            }
                          />
                        </label>

                        <label>
                          Effective To (Optional)
                          <input
                            type="date"
                            min={session.effective_from || activeDoctorAffiliation.local_today || localToday()}
                            value={session.effective_to}
                            onChange={(e) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, effective_to: e.target.value } : s,
                                ),
                              )
                            }
                          />
                        </label>

                        <button
                          className="button button-outline schedule-remove"
                          type="button"
                          onClick={() =>
                            setDoctorSessions((cur) => cur.filter((_, i) => i !== idx))
                          }
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="schedule-editor-actions" style={{ marginTop: "16px" }}>
                    <button
                      className="button button-outline"
                      type="button"
                      onClick={() =>
                        setDoctorSessions((cur) => [
                          ...cur,
                          {
                            weekday: "1",
                            starts_at_local: "10:00",
                            ends_at_local: "16:00",
                            effective_from: activeDoctorAffiliation.local_today || localToday(),
                            effective_to: "",
                          },
                        ])
                      }
                    >
                      + Add Availability Session
                    </button>
                    <button
                      className="button button-primary"
                      type="submit"
                      disabled={scheduleSaveLoading}
                    >
                      {scheduleSaveLoading ? "Saving…" : "Save Doctor Schedule"}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>
      )}

      {/* TAB 4: CLINIC APPOINTMENTS */}
      {activeTab === "appointments" && (
        <section className="admin-tab-content">
          <div className="affiliation-review-heading">
            <div>
              <span className="section-kicker">APPOINTMENT SUPERVISION</span>
              <h3>Clinic Appointments</h3>
            </div>
            <span>{filteredAppointments.length} total visits</span>
          </div>

          {actionMessage && (
            <p className="booking-feedback success" role="status">
              {actionMessage}
            </p>
          )}

          {adminClinics.length > 1 && (
            <div className="appointments-filter-bar">
              <label className="clinic-spec-label">
                Filter by Clinic:
                <select
                  className="clinic-filter-select"
                  value={selectedClinicId}
                  onChange={(e) => setSelectedClinicId(e.target.value)}
                >
                  <option value="all">All Administered Clinics</option>
                  {adminClinics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.city}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {filteredAppointments.length === 0 ? (
            <p className="appointment-state">No appointments recorded for this clinic view.</p>
          ) : (
            <div className="pending-affiliation-list">
              {filteredAppointments.map((app) => (
                <article className="doctor-appointment-card" key={app.id}>
                  <div className="appointment-card-top">
                    <div>
                      <span className={`appointment-status status-${app.status}`}>
                        {app.status.replaceAll("_", " ")}
                      </span>
                      <strong style={{ marginLeft: "10px", fontSize: "14px" }}>
                        {app.booking_reference}
                      </strong>
                    </div>
                    <small>
                      {new Intl.DateTimeFormat("en-IN", {
                        timeZone: app.clinic_timezone || "Asia/Kolkata",
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(app.scheduled_start_at))}
                    </small>
                  </div>

                  <div className="appointment-details-grid">
                    <div>
                      <small className="detail-label">Patient</small>
                      <span className="detail-value">
                        {app.patient?.full_name || "Patient"}
                        {app.patient?.phone_e164 ? ` · ${app.patient.phone_e164}` : ""}
                      </span>
                    </div>
                    <div>
                      <small className="detail-label">Confirmation Policy</small>
                      <span className="detail-value">
                        {app.confirmation_mode_snapshot === "instant" ? "Instant Confirmation" : "Doctor Approval Required"}
                      </span>
                    </div>
                    <div>
                      <small className="detail-label">Clinic Timezone</small>
                      <span className="detail-value">{app.clinic_timezone}</span>
                    </div>
                  </div>

                  <div className="appointment-actions">
                    {app.status === "pending" && (
                      <>
                        <button
                          className="button button-primary button-small"
                          type="button"
                          onClick={() => onStaffAction(app.id, "approve")}
                          disabled={actionLoading === app.id}
                        >
                          <CheckCircle size={15} /> Approve
                        </button>
                        <button
                          className="button button-outline button-small"
                          type="button"
                          onClick={() => onStaffAction(app.id, "reject")}
                          disabled={actionLoading === app.id}
                        >
                          <XCircle size={15} /> Reject
                        </button>
                      </>
                    )}

                    {app.status === "confirmed" && onCancelAppointment && (
                      <button
                        className="button button-outline button-small"
                        type="button"
                        onClick={() => setCancelPromptApptId(app.id)}
                        disabled={actionLoading === app.id}
                      >
                        Cancel on Behalf of Clinic
                      </button>
                    )}
                  </div>

                  {cancelPromptApptId === app.id && (
                    <div className="reject-reason-box">
                      <label htmlFor={`cancel-reason-${app.id}`}>
                        Clinic cancellation reason:
                      </label>
                      <input
                        id={`cancel-reason-${app.id}`}
                        type="text"
                        maxLength="1000"
                        placeholder="e.g. Doctor emergency or facility closure"
                        value={cancelReasonText}
                        onChange={(e) => setCancelReasonText(e.target.value)}
                      />
                      <div className="reject-actions">
                        <button
                          className="button button-outline button-small"
                          type="button"
                          onClick={() => {
                            setCancelPromptApptId(null);
                            setCancelReasonText("");
                          }}
                        >
                          Back
                        </button>
                        <button
                          className="button button-dark button-small"
                          type="button"
                          onClick={() => {
                            onCancelAppointment(app.id, cancelReasonText || "Cancelled by clinic administration");
                            setCancelPromptApptId(null);
                            setCancelReasonText("");
                          }}
                        >
                          Confirm Cancellation
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 5: ANALYTICS BREAKDOWN */}
      {activeTab === "analytics" && (
        <section className="admin-tab-content">
          <div className="affiliation-review-heading">
            <div>
              <span className="section-kicker">HISTORICAL METRICS</span>
              <h3>Detailed Clinic Analytics</h3>
            </div>
            <span>{analyticsClinics.length} clinics reported</span>
          </div>

          <form
            className="analytics-filter"
            onSubmit={(e) => {
              e.preventDefault();
              void loadAnalytics();
            }}
          >
            <label>
              From
              <input
                type="date"
                required
                value={analyticsFrom}
                max={analyticsTo}
                onChange={(e) => setAnalyticsFrom(e.target.value)}
              />
            </label>
            <label>
              To
              <input
                type="date"
                required
                value={analyticsTo}
                min={analyticsFrom}
                onChange={(e) => setAnalyticsTo(e.target.value)}
              />
            </label>
            <button className="button button-primary button-small" type="submit" disabled={analyticsLoading}>
              {analyticsLoading ? "Loading…" : "Update Range"}
            </button>
          </form>

          {analyticsError && <p className="booking-feedback error" role="alert">{analyticsError}</p>}
          {analyticsLoading && <p className="appointment-state">Refreshing analytics…</p>}

          {!analyticsLoading && analyticsClinics.map((clinic) => (
            <article className="analytics-clinic-card" key={clinic.clinic_id}>
              <div className="analytics-clinic-heading">
                <div>
                  <strong>{clinic.clinic_name}</strong>
                  <small>{clinic.timezone} · {analyticsFrom} to {analyticsTo}</small>
                </div>
                <div className="analytics-total">
                  <strong>{numberFormat.format(clinic.total_appointments)}</strong>
                  <small>Total Appointments</small>
                </div>
              </div>

              <div className="analytics-stat-grid">
                <div>
                  <strong>{numberFormat.format(clinic.pending_approvals)}</strong>
                  <span>Pending Approval</span>
                </div>
                <div>
                  <strong>{numberFormat.format(clinic.confirmed)}</strong>
                  <span>Confirmed</span>
                </div>
                <div>
                  <strong>{numberFormat.format(clinic.completed)}</strong>
                  <span>Completed</span>
                </div>
                <div>
                  <strong>{numberFormat.format(clinic.no_show)}</strong>
                  <span>No-Show</span>
                </div>
                <div>
                  <strong>{numberFormat.format(clinic.cancelled)}</strong>
                  <span>Cancelled</span>
                </div>
                <div>
                  <strong>{numberFormat.format(clinic.rejected)}</strong>
                  <span>Rejected</span>
                </div>
                <div>
                  <strong>{numberFormat.format(clinic.expired)}</strong>
                  <span>Expired Holds</span>
                </div>
                <div>
                  <strong>{numberFormat.format(clinic.rescheduled)}</strong>
                  <span>Rescheduled</span>
                </div>
              </div>
            </article>
          ))}
          <p className="analytics-note">
            Calculated on each clinic's calendar day in its local timezone. Pending counts exclude expired holds.
          </p>
        </section>
      )}
    </div>
  );
}
