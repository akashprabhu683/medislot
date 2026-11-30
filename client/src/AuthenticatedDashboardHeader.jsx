import {
  ArrowRight,
  Buildings,
  CalendarCheck,
  CheckCircle,
  Clock,
  ShieldCheck,
  Stethoscope,
  User,
} from "@phosphor-icons/react";

export default function AuthenticatedDashboardHeader({
  user,
  appointmentActor = { isPatient: false, isDoctor: false, isClinicAdmin: false },
  myAppointments = [],
  doctorProfile = null,
  doctorAffiliations = [],
  pendingAffiliations = [],
  onOpenProfile = null,
}) {
  const isClinicAdmin = Boolean(appointmentActor?.isClinicAdmin);
  const isDoctor = Boolean(appointmentActor?.isDoctor);

  // Common appointment metrics derived strictly from available data
  const totalAppointments = myAppointments.length;
  const confirmedAppointments = myAppointments.filter((a) => a.status === "confirmed").length;
  const pendingAppointments = myAppointments.filter(
    (a) => a.status === "pending" || a.status === "pending_approval"
  ).length;

  if (isClinicAdmin) {
    const adminName = user?.user_metadata?.full_name || user?.email || "Clinic Administrator";
    const pendingAffiliationCount = pendingAffiliations.length;

    return (
      <section className="auth-dashboard-header" aria-labelledby="dashboard-header-title">
        <div className="auth-header-card">
          <div className="auth-header-main">
            <div className="auth-header-greeting">
              <div className="auth-badge-row">
                <span className="section-kicker">CLINIC ADMINISTRATION</span>
                <span className="auth-role-pill role-pill-admin">
                  <ShieldCheck size={13} weight="bold" /> Clinic Admin
                </span>
              </div>
              <h1 id="dashboard-header-title">Welcome, {adminName}</h1>
              <p className="auth-header-desc">
                Oversee clinic consultation operations, review provider affiliations, manage schedules, and monitor patient bookings across your facilities.
              </p>
            </div>
            <div className="auth-header-actions">
              <a href="#my-appointments" className="button button-primary button-small">
                Open Admin Portal <ArrowRight size={15} />
              </a>
              {onOpenProfile && (
                <button
                  type="button"
                  className="button button-outline button-small"
                  onClick={onOpenProfile}
                >
                  <User size={15} /> Profile
                </button>
              )}
              <a href="#clinics" className="button button-outline button-small">
                <Buildings size={15} /> Directory Listing
              </a>
            </div>
          </div>

          <div className="auth-header-divider" />

          <div className="auth-header-metrics">
            <div className="auth-metric-card">
              <span className="metric-label">Clinic Appointments</span>
              <span className="metric-value">
                <CalendarCheck size={18} className="metric-icon" />
                {totalAppointments}
              </span>
              <span className="metric-note">Total across authorized clinic</span>
            </div>
            <div className="auth-metric-card">
              <span className="metric-label">Pending Affiliations</span>
              <span className={`metric-value ${pendingAffiliationCount > 0 ? "metric-highlight-amber" : ""}`}>
                <Clock size={18} className="metric-icon" />
                {pendingAffiliationCount}
              </span>
              <span className="metric-note">
                {pendingAffiliationCount === 1 ? "1 doctor request waiting" : `${pendingAffiliationCount} doctor requests`}
              </span>
            </div>
            <div className="auth-metric-card">
              <span className="metric-label">Pending Bookings</span>
              <span className={`metric-value ${pendingAppointments > 0 ? "metric-highlight-amber" : ""}`}>
                <Clock size={18} className="metric-icon" />
                {pendingAppointments}
              </span>
              <span className="metric-note">Awaiting approval</span>
            </div>
            <div className="auth-metric-card">
              <span className="metric-label">Confirmed Consultations</span>
              <span className="metric-value metric-highlight-teal">
                <CheckCircle size={18} className="metric-icon" />
                {confirmedAppointments}
              </span>
              <span className="metric-note">Scheduled on clinic roster</span>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (isDoctor) {
    const rawDoctorName = doctorProfile?.full_name || user?.user_metadata?.full_name || user?.email || "Doctor";
    const doctorDisplayName = rawDoctorName.replace(/^dr\.?\s*/i, "");
    const professionalTitle = doctorProfile?.professional_title || "Consultant Practitioner";
    const activeAffiliations = doctorAffiliations.filter((a) => a.is_active);

    return (
      <section className="auth-dashboard-header" aria-labelledby="dashboard-header-title">
        <div className="auth-header-card">
          <div className="auth-header-main">
            <div className="auth-header-greeting">
              <div className="auth-badge-row">
                <span className="section-kicker">DOCTOR WORKSPACE</span>
                <span className="auth-role-pill role-pill-doctor">
                  <Stethoscope size={13} weight="bold" /> Healthcare Provider
                </span>
              </div>
              <h1 id="dashboard-header-title">Welcome, Dr. {doctorDisplayName}</h1>
              <p className="auth-header-desc">
                {professionalTitle ? `${professionalTitle} · ` : ""}Review your assigned patient consultations, manage weekly consultation hours, and track clinic affiliations.
              </p>
            </div>
            <div className="auth-header-actions">
              <a href="#my-appointments" className="button button-primary button-small">
                Doctor Workspace <ArrowRight size={15} />
              </a>
              {onOpenProfile && (
                <button
                  type="button"
                  className="button button-outline button-small"
                  onClick={onOpenProfile}
                >
                  <User size={15} /> Profile
                </button>
              )}
              <a href="#join-doctor" className="button button-outline button-small">
                <Buildings size={15} /> Affiliation Status
              </a>
            </div>
          </div>

          <div className="auth-header-divider" />

          <div className="auth-header-metrics">
            <div className="auth-metric-card">
              <span className="metric-label">Assigned Appointments</span>
              <span className="metric-value">
                <CalendarCheck size={18} className="metric-icon" />
                {totalAppointments}
              </span>
              <span className="metric-note">Total patient bookings</span>
            </div>
            <div className="auth-metric-card">
              <span className="metric-label">Confirmed Consultations</span>
              <span className="metric-value metric-highlight-teal">
                <CheckCircle size={18} className="metric-icon" />
                {confirmedAppointments}
              </span>
              <span className="metric-note">Ready for consultation</span>
            </div>
            <div className="auth-metric-card">
              <span className="metric-label">Pending Approval</span>
              <span className={`metric-value ${pendingAppointments > 0 ? "metric-highlight-amber" : ""}`}>
                <Clock size={18} className="metric-icon" />
                {pendingAppointments}
              </span>
              <span className="metric-note">Requires your review</span>
            </div>
            <div className="auth-metric-card">
              <span className="metric-label">Active Affiliations</span>
              <span className="metric-value">
                <Buildings size={18} className="metric-icon" />
                {activeAffiliations.length}
              </span>
              <span className="metric-note">
                {activeAffiliations.length === 1 ? "1 partner clinic" : `${activeAffiliations.length} partner clinics`}
              </span>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // Patient / Default authenticated header
  const patientName = user?.user_metadata?.full_name || user?.email || "Patient";
  const now = new Date();
  const upcomingConfirmed = (myAppointments || [])
    .filter((a) => {
      if (a?.status !== "confirmed" || !a?.scheduled_start_at) return false;
      const t = new Date(a.scheduled_start_at).getTime();
      return !isNaN(t) && t >= now.getTime();
    })
    .sort((a, b) => new Date(a.scheduled_start_at) - new Date(b.scheduled_start_at));
  const nextAppt = upcomingConfirmed[0];

  let formattedNextTime = "None scheduled";
  if (nextAppt?.scheduled_start_at) {
    try {
      formattedNextTime = new Intl.DateTimeFormat("en-IN", {
        timeZone: nextAppt.clinic_timezone || undefined,
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(nextAppt.scheduled_start_at));
    } catch {
      try {
        formattedNextTime = new Date(nextAppt.scheduled_start_at).toLocaleDateString("en-IN");
      } catch {
        formattedNextTime = "Scheduled";
      }
    }
  }

  return (
    <section className="auth-dashboard-header" aria-labelledby="dashboard-header-title">
      <div className="auth-header-card">
        <div className="auth-header-main">
          <div className="auth-header-greeting">
            <div className="auth-badge-row">
              <span className="section-kicker">PATIENT DASHBOARD</span>
              <span className="auth-role-pill role-pill-patient">
                <User size={13} weight="bold" /> Patient Account
              </span>
            </div>
            <h1 id="dashboard-header-title">Welcome back, {patientName}</h1>
            <p className="auth-header-desc">
              Manage your upcoming healthcare appointments, reschedule times, or explore participating clinics and specialists across the network.
            </p>
          </div>
          <div className="auth-header-actions">
            {onOpenProfile && (
              <button
                type="button"
                className="button button-outline button-small"
                onClick={onOpenProfile}
              >
                <User size={15} /> My Profile
              </button>
            )}
            <a href="#my-appointments" className="button button-primary button-small">
              View Appointments <ArrowRight size={15} />
            </a>
            <a href="#clinics" className="button button-outline button-small">
              <Stethoscope size={15} /> Book a Doctor
            </a>
          </div>
        </div>

        <div className="auth-header-divider" />

        <div className="auth-header-metrics">
          <div className="auth-metric-card">
            <span className="metric-label">Confirmed Appointments</span>
            <span className="metric-value metric-highlight-teal">
              <CheckCircle size={18} className="metric-icon" />
              {confirmedAppointments}
            </span>
            <span className="metric-note">Active upcoming visits</span>
          </div>
          <div className="auth-metric-card">
            <span className="metric-label">Pending Confirmation</span>
            <span className={`metric-value ${pendingAppointments > 0 ? "metric-highlight-amber" : ""}`}>
              <Clock size={18} className="metric-icon" />
              {pendingAppointments}
            </span>
            <span className="metric-note">Awaiting provider review</span>
          </div>
          <div className="auth-metric-card">
            <span className="metric-label">Total Bookings</span>
            <span className="metric-value">
              <CalendarCheck size={18} className="metric-icon" />
              {totalAppointments}
            </span>
            <span className="metric-note">Appointments on file</span>
          </div>
          <div className="auth-metric-card">
            <span className="metric-label">Next Visit</span>
            <span className="metric-value metric-next-visit">
              <Clock size={18} className="metric-icon" />
              {formattedNextTime}
            </span>
            <span className="metric-note">
              {nextAppt ? nextAppt.booking_reference : "Ready to schedule"}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
