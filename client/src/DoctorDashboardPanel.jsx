import { useMemo, useState } from "react";
import ScheduleManagementPanel from "./ScheduleManagementPanel.jsx";
import CustomDropdown from "./components/CustomDropdown.jsx";
import {
  CalendarCheck,
  CheckCircle,
  Clock,
  EnvelopeSimple,
  MapPin,
  Phone,
  Plus,
  Stethoscope,
  Tag,
  Warning,
  XCircle,
} from "@phosphor-icons/react";

function isTodayInTimezone(dateIso, timezone) {
  try {
    const appDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(dateIso));
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    return appDate === today;
  } catch {
    return false;
  }
}

export default function DoctorDashboardPanel({
  doctorProfile,
  userEmail = "",
  affiliations = [],
  appointments = [],
  onStaffAction,
  actionLoading = "",
  actionMessage = "",
  clinicDirectoryOptions = { clinics: [], specializations: [] },
  onApplyAffiliation,
  doctorApplyLoading = false,
}) {
  const [currentTime] = useState(() => Date.now());
  const [selectedClinicFilter, setSelectedClinicFilter] = useState("all");
  const [activeTab, setActiveTab] = useState("today");
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [newAffiliationForm, setNewAffiliationForm] = useState({
    clinicId: "",
    specializationId: "",
    serviceName: "General Consultation",
  });
  const [rejectPromptId, setRejectPromptId] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  // Map service ID to service info & clinic info
  const serviceMap = useMemo(() => {
    const map = new Map();
    for (const aff of affiliations) {
      for (const srv of aff.services ?? []) {
        map.set(srv.id, {
          service: srv,
          clinic: aff,
        });
      }
    }
    return map;
  }, [affiliations]);

  // Approved affiliation groupings
  const approvedAffiliations = useMemo(
    () => affiliations.filter((a) => a.verification_status === "approved"),
    [affiliations],
  );

  // Filter appointments by clinic
  const clinicFilteredAppointments = useMemo(() => {
    if (selectedClinicFilter === "all") return appointments;
    return appointments.filter((app) => {
      const match = serviceMap.get(app.doctor_clinic_service_id);
      return match?.clinic?.clinic_id === selectedClinicFilter;
    });
  }, [appointments, selectedClinicFilter, serviceMap]);

  // Appointment status metrics
  const metrics = useMemo(() => {
    let todayCount = 0;
    let pendingCount = 0;
    let upcomingCount = 0;
    let completedCount = 0;

    for (const app of appointments) {
      if (app.status === "pending") pendingCount++;
      if (app.status === "completed") completedCount++;
      if (app.status === "confirmed" && new Date(app.scheduled_start_at).getTime() >= currentTime) {
        upcomingCount++;
      }
      if (isTodayInTimezone(app.scheduled_start_at, app.clinic_timezone)) {
        todayCount++;
      }
    }
    return { todayCount, pendingCount, upcomingCount, completedCount };
  }, [appointments, currentTime]);

  // Filter appointments by active tab
  const displayedAppointments = useMemo(() => {
    return clinicFilteredAppointments.filter((app) => {
      if (activeTab === "today") {
        return isTodayInTimezone(app.scheduled_start_at, app.clinic_timezone);
      }
      if (activeTab === "pending") {
        return app.status === "pending";
      }
      if (activeTab === "upcoming") {
        return (
          app.status === "confirmed" &&
          new Date(app.scheduled_start_at).getTime() >= currentTime
        );
      }
      return true;
    });
  }, [clinicFilteredAppointments, activeTab, currentTime]);

  function handleNewAffiliationSubmit(event) {
    event.preventDefault();
    if (!newAffiliationForm.clinicId || !newAffiliationForm.specializationId) return;
    onApplyAffiliation({
      fullName: doctorProfile?.full_name || "",
      phoneE164: doctorProfile?.phone_e164 || "",
      professionalTitle: doctorProfile?.professional_title || "",
      bio: doctorProfile?.bio || "",
      clinicId: newAffiliationForm.clinicId,
      specializationId: newAffiliationForm.specializationId,
      serviceName: newAffiliationForm.serviceName,
    });
    setShowApplyModal(false);
  }

  function handleConfirmReject(appointmentId) {
    onStaffAction(appointmentId, "reject", rejectReason);
    setRejectPromptId(null);
    setRejectReason("");
  }

  return (
    <div className="doctor-dashboard-container">
      {/* 1. Doctor Profile Overview */}
      <section className="doctor-profile-card">
        <div className="doctor-profile-main">
          <div className="doctor-avatar-circle">
            <Stethoscope size={28} weight="bold" />
          </div>
          <div>
            <div className="doctor-title-row">
              <h2>{doctorProfile?.full_name || "Doctor"}</h2>
              <span className="doctor-verified-badge">
                <Stethoscope size={14} weight="bold" /> Practitioner Profile
              </span>
            </div>
            {doctorProfile?.professional_title && (
              <p className="doctor-professional-title">{doctorProfile.professional_title}</p>
            )}
            {doctorProfile?.bio && <p className="doctor-bio-text">{doctorProfile.bio}</p>}
            <div className="doctor-contact-bar">
              {doctorProfile?.email && (
                <span>
                  <EnvelopeSimple size={14} /> {doctorProfile.email}
                </span>
              )}
              {doctorProfile?.phone_e164 && (
                <span>
                  <Phone size={14} /> {doctorProfile.phone_e164}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Email Notification Notice */}
      <section className="email-notification-notice doctor-notice">
        <div className="notice-icon-box">
          <EnvelopeSimple size={20} weight="bold" />
        </div>
        <div className="notice-content">
          <div className="notice-title-row">
            <strong>Provider Email Notifications</strong>
            <span className="notice-badge">Registered Channel</span>
          </div>
          <p className="notice-description">
            Clinical appointment notices are sent to your registered provider email:{' '}
            <strong className="notice-email-target">{doctorProfile?.email || userEmail || "your registered email"}</strong>.
            You can expect email notifications for new patient bookings, confirmed approvals, schedule updates, and patient cancellations.
          </p>
          <p className="notice-note">
            <em>These transactional notifications keep your clinical practice informed of roster and appointment changes.</em>
          </p>
        </div>
      </section>

      {/* 2. Clinic Affiliations & Multi-Clinic Controls */}
      <section className="doctor-affiliations-section">
        <div className="affiliation-review-heading">
          <div>
            <span className="section-kicker">PRACTICE LOCATIONS</span>
            <h3>Clinic Affiliations</h3>
          </div>
          <button
            className="button button-outline button-small"
            type="button"
            onClick={() => setShowApplyModal(!showApplyModal)}
          >
            <Plus size={15} /> Request Clinic Affiliation
          </button>
        </div>

        {showApplyModal && (
          <form className="doctor-onboarding-form affiliation-request-form" onSubmit={handleNewAffiliationSubmit}>
            <h4>Request Affiliation with a New Clinic</h4>
            <p className="form-subtext">Expand your practice by affiliating with additional participating clinics.</p>
            <div>
              <span className="ms-field-label">Clinic</span>
              <CustomDropdown
                value={newAffiliationForm.clinicId}
                placeholder="Select a clinic"
                searchable
                ariaLabel="Select clinic for affiliation"
                invalid={!newAffiliationForm.clinicId}
                onChange={(val) => setNewAffiliationForm((cur) => ({ ...cur, clinicId: val }))}
                options={clinicDirectoryOptions.clinics.map((c) => ({
                  value: c.id,
                  label: `${c.name} · ${c.city}`,
                }))}
              />
            </div>
            <div>
              <span className="ms-field-label">Specialization</span>
              <CustomDropdown
                value={newAffiliationForm.specializationId}
                placeholder="Select a specialization"
                searchable
                ariaLabel="Select specialization for affiliation"
                invalid={!newAffiliationForm.specializationId}
                onChange={(val) => setNewAffiliationForm((cur) => ({ ...cur, specializationId: val }))}
                options={clinicDirectoryOptions.specializations.map((s) => ({
                  value: s.id,
                  label: s.name,
                }))}
              />
            </div>
            <label className="doctor-bio-field">
              Consultation Service Name
              <input
                required
                minLength="2"
                maxLength="160"
                value={newAffiliationForm.serviceName}
                onChange={(e) =>
                  setNewAffiliationForm((cur) => ({ ...cur, serviceName: e.target.value }))
                }
              />
            </label>
            <div className="doctor-onboarding-actions">
              <button
                className="button button-outline"
                type="button"
                onClick={() => setShowApplyModal(false)}
              >
                Cancel
              </button>
              <button
                className="button button-primary"
                type="submit"
                disabled={doctorApplyLoading || !newAffiliationForm.clinicId || !newAffiliationForm.specializationId}
              >
                {doctorApplyLoading ? "Submitting…" : "Submit Request"}
              </button>
            </div>
          </form>
        )}

        {affiliations.length === 0 ? (
          <p className="appointment-state">No clinic affiliations linked yet.</p>
        ) : (
          <div className="doctor-affiliations-grid">
            {affiliations.map((aff) => (
              <article className="doctor-affiliation-item" key={aff.id}>
                <div className="affiliation-header">
                  <div>
                    <strong>{aff.clinic_name}</strong>
                    <span className="affiliation-city">
                      <MapPin size={13} /> {aff.clinic_city} ({aff.timezone})
                    </span>
                  </div>
                  <span className={`status-badge badge-${aff.verification_status}`}>
                    {aff.verification_status === "approved" ? "Approved · Active" : aff.verification_status === "pending" ? "Pending Approval" : "Rejected"}
                  </span>
                </div>

                {aff.services && aff.services.length > 0 && (
                  <div className="affiliation-services-list">
                    <span className="services-label"><Tag size={12} /> Offered Services:</span>
                    {aff.services.map((srv) => (
                      <span className="service-pill" key={srv.id}>
                        {srv.display_name} ({srv.duration_minutes}m{srv.consultation_fee != null ? ` · ₹${srv.consultation_fee}` : ""})
                      </span>
                    ))}
                  </div>
                )}

                {aff.verification_status === "pending" && (
                  <p className="pending-notice">
                    <Clock size={14} /> Awaiting clinic administrator review. You will be able to schedule slots and accept bookings once approved.
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* 3. Appointment Metric Cards */}
      <section className="doctor-metrics-grid">
        <div className="doctor-metric-card">
          <span className="metric-icon metric-today"><CalendarCheck size={20} /></span>
          <div>
            <strong>{metrics.todayCount}</strong>
            <span>Today's Visits</span>
          </div>
        </div>
        <div className={`doctor-metric-card ${metrics.pendingCount > 0 ? "highlight-pending" : ""}`}>
          <span className="metric-icon metric-pending"><Warning size={20} /></span>
          <div>
            <strong>{metrics.pendingCount}</strong>
            <span>Pending Approvals</span>
          </div>
        </div>
        <div className="doctor-metric-card">
          <span className="metric-icon metric-upcoming"><Clock size={20} /></span>
          <div>
            <strong>{metrics.upcomingCount}</strong>
            <span>Upcoming Confirmed</span>
          </div>
        </div>
        <div className="doctor-metric-card">
          <span className="metric-icon metric-completed"><CheckCircle size={20} /></span>
          <div>
            <strong>{metrics.completedCount}</strong>
            <span>Completed</span>
          </div>
        </div>
      </section>

      {/* 4. Appointment Management & Multi-Clinic Filter */}
      <section className="doctor-appointments-management">
        <div className="appointments-filter-bar">
          <div className="filter-group">
            <label htmlFor="doctor-clinic-filter">Clinic View:</label>
            <CustomDropdown
              id="doctor-clinic-filter"
              value={selectedClinicFilter}
              ariaLabel="Filter appointments by clinic"
              onChange={(val) => setSelectedClinicFilter(val)}
              options={[
                { value: "all", label: `All Clinics (${appointments.length})` },
                ...approvedAffiliations.map((aff) => ({
                  value: aff.clinic_id,
                  label: `${aff.clinic_name} · ${aff.clinic_city}`,
                })),
              ]}
            />
          </div>

          <div className="appointment-tabs">
            <button
              className={`tab-btn ${activeTab === "today" ? "active" : ""}`}
              type="button"
              onClick={() => setActiveTab("today")}
            >
              Today ({metrics.todayCount})
            </button>
            <button
              className={`tab-btn ${activeTab === "pending" ? "active" : ""}`}
              type="button"
              onClick={() => setActiveTab("pending")}
            >
              Pending Approval ({metrics.pendingCount})
            </button>
            <button
              className={`tab-btn ${activeTab === "upcoming" ? "active" : ""}`}
              type="button"
              onClick={() => setActiveTab("upcoming")}
            >
              Upcoming ({metrics.upcomingCount})
            </button>
            <button
              className={`tab-btn ${activeTab === "all" ? "active" : ""}`}
              type="button"
              onClick={() => setActiveTab("all")}
            >
              All Appointments ({clinicFilteredAppointments.length})
            </button>
          </div>
        </div>

        {actionMessage && <p className="booking-feedback" role="status">{actionMessage}</p>}

        {displayedAppointments.length === 0 ? (
          <div className="empty-discovery-state">
            <p className="appointment-state">
              {activeTab === "today"
                ? "No appointments scheduled for today."
                : activeTab === "pending"
                  ? "No pending appointments awaiting approval."
                  : activeTab === "upcoming"
                    ? "No upcoming confirmed appointments."
                    : "No appointments linked to this doctor account."}
            </p>
          </div>
        ) : (
          <div className="appointment-list">
            {displayedAppointments.map((app) => {
              const serviceInfo = serviceMap.get(app.doctor_clinic_service_id);
              const clinicName = serviceInfo?.clinic?.clinic_name || "Clinic";
              const serviceTitle = serviceInfo?.service?.display_name || "Consultation";
              const isPending = app.status === "pending";
              const isConfirmed = app.status === "confirmed";

              // Check 15-minute eligibility for no-show
              const isNoShowEligible =
                currentTime >= new Date(app.scheduled_start_at).getTime() + 15 * 60 * 1000;

              return (
                <article className="appointment-card doctor-appointment-card" key={app.id}>
                  <div className="appointment-card-info">
                    <div className="appointment-card-header">
                      <span className={`appointment-status status-${app.status}`}>
                        {app.status.replaceAll("_", " ")}
                      </span>
                      <strong>{app.booking_reference}</strong>
                      <span className="appointment-clinic-tag">
                        <MapPin size={12} /> {clinicName}
                      </span>
                    </div>

                    <div className="appointment-details-grid">
                      <div>
                        <small className="detail-label">Service</small>
                        <span className="detail-value">{serviceTitle}</span>
                      </div>
                      <div>
                        <small className="detail-label">Scheduled Time</small>
                        <span className="detail-value">
                          {new Intl.DateTimeFormat("en-IN", {
                            timeZone: app.clinic_timezone,
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(new Date(app.scheduled_start_at))}
                        </span>
                      </div>
                      {app.patient?.full_name && (
                        <div>
                          <small className="detail-label">Patient</small>
                          <span className="detail-value">
                            {app.patient.full_name}
                            {app.patient.phone_e164 ? ` · ${app.patient.phone_e164}` : ""}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="appointment-actions">
                    {isPending && (
                      <>
                        <button
                          className="button button-primary button-small"
                          type="button"
                          onClick={() => onStaffAction(app.id, "approve")}
                          disabled={actionLoading === app.id}
                        >
                          <CheckCircle size={15} /> {actionLoading === app.id ? "Approving…" : "Approve"}
                        </button>
                        <button
                          className="button button-outline button-small"
                          type="button"
                          onClick={() => setRejectPromptId(app.id)}
                          disabled={actionLoading === app.id}
                        >
                          <XCircle size={15} /> Reject
                        </button>
                      </>
                    )}

                    {isConfirmed && (
                      <>
                        <button
                          className="button button-primary button-small"
                          type="button"
                          onClick={() => onStaffAction(app.id, "complete")}
                          disabled={actionLoading === app.id}
                        >
                          <CheckCircle size={15} /> {actionLoading === app.id ? "Saving…" : "Mark Completed"}
                        </button>
                        <button
                          className="button button-outline button-small"
                          type="button"
                          title={isNoShowEligible ? "Mark patient as no-show" : "No-show can be recorded only 15 minutes after scheduled start"}
                          onClick={() => onStaffAction(app.id, "no-show")}
                          disabled={actionLoading === app.id || !isNoShowEligible}
                        >
                          Mark No-Show
                        </button>
                      </>
                    )}
                  </div>

                  {rejectPromptId === app.id && (
                    <div className="reject-reason-box">
                      <label htmlFor={`reject-reason-${app.id}`}>Rejection reason (optional):</label>
                      <input
                        id={`reject-reason-${app.id}`}
                        type="text"
                        maxLength="1000"
                        placeholder="e.g. Schedule emergency, refer to colleague"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                      />
                      <div className="reject-actions">
                        <button
                          className="button button-outline button-small"
                          type="button"
                          onClick={() => { setRejectPromptId(null); setRejectReason(""); }}
                        >
                          Cancel
                        </button>
                        <button
                          className="button button-dark button-small"
                          type="button"
                          onClick={() => handleConfirmReject(app.id)}
                        >
                          Confirm Rejection
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Schedule Management Panel Integration */}
      <section className="doctor-schedules-section">
        <div className="affiliation-review-heading">
          <div>
            <span className="section-kicker">AVAILABILITY & SESSIONS</span>
            <h3>Manage Weekly Schedules</h3>
          </div>
        </div>
        <p className="section-description">
          Configure recurring weekly operating hours and consultation sessions for each of your approved clinic affiliations.
        </p>
        <ScheduleManagementPanel isClinicAdmin={false} isDoctor={true} />
      </section>
    </div>
  );
}
