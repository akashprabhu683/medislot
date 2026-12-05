import {
  Buildings,
  CalendarCheck,
  CheckCircle,
  ShieldCheck,
  Stethoscope,
  User,
} from "@phosphor-icons/react";
import CustomDropdown from "./components/CustomDropdown.jsx";

export default function DoctorOnboardingPage({
  user,
  appointmentActor = { isPatient: false, isDoctor: false, isClinicAdmin: false },
  doctorDirectoryOptions = { clinics: [], specializations: [] },
  form,
  setForm,
  onSubmit,
  loading = false,
  message = "",
  onRequireAuth,
}) {
  const clinics = doctorDirectoryOptions.clinics ?? [];
  const selectedClinic = clinics.find((c) => c.id === form.clinicId);
  const availableSpecializations = selectedClinic?.specializations?.length > 0
    ? selectedClinic.specializations
    : (doctorDirectoryOptions.specializations ?? []);
  const hasOptions = clinics.length > 0 && availableSpecializations.length > 0;

  function handleSubmit(event) {
    event.preventDefault();
    if (!user) {
      try {
        sessionStorage.setItem("medislot_doctor_apply_draft", JSON.stringify(form));
        sessionStorage.setItem("medislot_auth_return_hash", "#join-doctor");
      } catch {
        // Storage might be restricted; continue gracefully
      }
      if (onRequireAuth) {
        onRequireAuth(
          "signup",
          "Create a MEDISLOT account or sign in to complete your doctor affiliation application. Your form draft has been preserved."
        );
      }
      return;
    }
    onSubmit(event);
  }

  return (
    <section
      className="content-section doctor-onboarding-page-section"
      id="join-doctor"
      aria-labelledby="join-doctor-title"
    >
      <div className="section-heading">
        <span className="section-kicker">PROVIDER ONBOARDING</span>
        <h2 id="join-doctor-title">Join MEDISLOT as a Healthcare Provider</h2>
        <p className="section-description">
          Partner your medical practice with leading healthcare clinics. Expand patient reach,
          define consultation schedules, and manage appointments seamlessly through our unified platform.
        </p>
      </div>

      <div className="doctor-onboarding-intro-grid">
        <article className="doctor-onboarding-card">
          <Stethoscope size={24} weight="bold" className="provider-feature-icon" />
          <strong>Multi-Clinic Practice</strong>
          <p>
            Affiliate with accredited clinics across your region. Coordinate schedules and services
            from one centralized doctor workspace.
          </p>
        </article>
        <article className="doctor-onboarding-card">
          <CalendarCheck size={24} weight="bold" className="provider-feature-icon" />
          <strong>Autonomous Scheduling</strong>
          <p>
            Configure your recurring weekly consultation sessions, buffer intervals, appointment
            durations, and custom breaks with complete autonomy.
          </p>
        </article>
        <article className="doctor-onboarding-card">
          <ShieldCheck size={24} weight="bold" className="provider-feature-icon" />
          <strong>Controlled Booking Modes</strong>
          <p>
            Support instant confirmed appointments or maintain hold periods requiring your explicit
            review and approval before confirmation.
          </p>
        </article>
      </div>

      {appointmentActor.isDoctor && (
        <div className="doctor-guest-notice doctor-active-provider-notice" role="status">
          <CheckCircle size={22} weight="bold" />
          <div>
            <strong>You have an active doctor profile.</strong> You can apply for an additional
            clinic affiliation below, or manage your current appointments in the{" "}
            <a href="#my-appointments">Doctor Workspace</a>.
          </div>
        </div>
      )}

      {appointmentActor.isClinicAdmin && (
        <div className="doctor-guest-notice doctor-onboarding-admin-notice" role="status">
          <Buildings size={22} weight="bold" className="doctor-onboarding-admin-notice-icon" />
          <div className="doctor-onboarding-admin-notice-text">
            <strong>You are signed in as a Clinic Administrator.</strong> You can review pending
            doctor affiliation requests in the <a href="#my-appointments">Clinic Admin Portal</a>.
          </div>
        </div>
      )}

      {!user && (
        <div className="doctor-guest-notice" role="status">
          <User size={22} weight="bold" />
          <div className="guest-notice-text">
            <strong>Guest Application Mode:</strong> You can complete your provider details now.
            When you submit, you will be prompted to create your MEDISLOT account or sign in to
            finalize your application.
          </div>
          <button
            className="button button-outline button-small"
            type="button"
            onClick={() => onRequireAuth?.("signup")}
          >
            Sign up / Log in
          </button>
        </div>
      )}

      {user && !appointmentActor.isDoctor && !appointmentActor.isClinicAdmin && (
        <div className="doctor-guest-notice" role="status">
          <User size={22} weight="bold" />
          <div>
            Signed in as <strong>{user.user_metadata?.full_name || user.email}</strong>. Submitting
            will register your doctor credentials and send your affiliation request to the selected clinic
            administrator for review.
          </div>
        </div>
      )}

      <div className="doctor-onboarding-panel">
        <div className="affiliation-review-heading">
          <div>
            <span className="section-kicker">APPLICATION FORM</span>
            <h3>Provider Affiliation Request</h3>
          </div>
          <span className="provider-status-badge">
            {user ? "Authenticated" : "Draft Mode"}
          </span>
        </div>

        {message && (
          <p
            className={`booking-feedback ${message.toLowerCase().includes("success") ? "success" : ""}`}
            role="status"
          >
            {message}
          </p>
        )}

        <form className="doctor-onboarding-form" onSubmit={handleSubmit}>
          <label>
            Full name *
            <input
              required
              maxLength={120}
              placeholder="e.g. Dr. Anita Sharma"
              value={form.fullName}
              onChange={(e) => setForm((curr) => ({ ...curr, fullName: e.target.value }))}
            />
          </label>

          <label>
            Phone number (E.164 format) *
            <input
              required
              type="tel"
              pattern="[+][1-9][0-9]{7,14}"
              placeholder="+919876543210"
              value={form.phoneE164}
              onChange={(e) => setForm((curr) => ({ ...curr, phoneE164: e.target.value }))}
            />
          </label>

          <label>
            Professional title
            <input
              maxLength={160}
              placeholder="e.g. Senior Consultant Cardiologist"
              value={form.professionalTitle}
              onChange={(e) => setForm((curr) => ({ ...curr, professionalTitle: e.target.value }))}
            />
          </label>

          <div className="onboarding-field-group">
            <span className="onboarding-field-label">Target clinic *</span>
            <CustomDropdown
              value={form.clinicId}
              placeholder="Choose a clinic"
              searchable
              searchPlaceholder="Search clinics…"
              ariaLabel="Target clinic"
              invalid={!form.clinicId}
              onChange={(newClinicId) => {
                const clinicObj = clinics.find((c) => c.id === newClinicId);
                const clinicSpecs = clinicObj?.specializations ?? [];
                const keepsSpec = clinicSpecs.some((s) => s.id === form.specializationId);
                setForm((curr) => ({
                  ...curr,
                  clinicId: newClinicId,
                  specializationId: keepsSpec ? curr.specializationId : "",
                }));
              }}
              options={clinics.map((c) => ({
                value: c.id,
                label: `${c.name} · ${c.city}`,
                description: c.locality || c.address_line1 || "",
                icon: <Buildings size={16} />,
              }))}
            />
          </div>

          <div className="onboarding-field-group">
            <span className="onboarding-field-label">Specialization *</span>
            <CustomDropdown
              value={form.specializationId}
              placeholder="Choose a specialization"
              searchable
              searchPlaceholder="Search specializations…"
              ariaLabel="Specialization"
              invalid={!form.specializationId}
              onChange={(val) => setForm((curr) => ({ ...curr, specializationId: val }))}
              options={availableSpecializations.map((s) => ({
                value: s.id,
                label: s.name,
                description: s.description || "",
                icon: <Stethoscope size={16} />,
              }))}
            />
          </div>

          <label>
            Consultation service name *
            <input
              required
              minLength={2}
              maxLength={160}
              placeholder="e.g. Cardiology Consultation"
              value={form.serviceName}
              onChange={(e) => setForm((curr) => ({ ...curr, serviceName: e.target.value }))}
            />
          </label>

          <label className="doctor-bio-field">
            Professional bio & qualifications
            <textarea
              maxLength={4000}
              rows={3}
              placeholder="Provide a brief summary of medical experience, board certifications, and clinical focus areas."
              value={form.bio}
              onChange={(e) => setForm((curr) => ({ ...curr, bio: e.target.value }))}
            />
          </label>

          <div className="doctor-onboarding-actions">
            <button
              className="button button-primary"
              type="submit"
              disabled={loading || !hasOptions}
            >
              {loading
                ? "Submitting application…"
                : user
                  ? "Submit application"
                  : "Sign in to submit application"}
            </button>
          </div>

          {!hasOptions && (
            <p className="appointment-state">
              No active clinics or specializations are currently available. Clinic options will appear
              once an administrator configures active clinics.
            </p>
          )}
        </form>
      </div>
    </section>
  );
}
