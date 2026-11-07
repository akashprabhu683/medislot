import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "./lib/api.js";

const WEEKDAYS = [
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
];

function localToday() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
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

export default function ScheduleManagementPanel({ isClinicAdmin, isDoctor }) {
  const [targets, setTargets] = useState({ clinics: [], doctor_affiliations: [] });
  const [loading, setLoading] = useState(true);
  const [saveLoading, setSaveLoading] = useState(false);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyForm, setPolicyForm] = useState({ confirmationMode: "instant", cancellationCutoff: "120" });
  const [policyMessage, setPolicyMessage] = useState("");
  const [selectedClinic, setSelectedClinic] = useState("");
  const [selectedAffiliation, setSelectedAffiliation] = useState("");
  const [sessions, setSessions] = useState([]);
  const [message, setMessage] = useState("");
  const [conflicts, setConflicts] = useState([]);
  const [activeTab, setActiveTab] = useState(isClinicAdmin ? "clinic" : "doctor");

  const clinic = useMemo(
    () => targets.clinics.find((item) => item.clinic_id === selectedClinic),
    [targets.clinics, selectedClinic],
  );
  const affiliation = useMemo(
    () => targets.doctor_affiliations.find((item) => item.doctor_clinic_id === selectedAffiliation),
    [targets.doctor_affiliations, selectedAffiliation],
  );
  async function saveBookingPolicy(event) {
    event.preventDefault();
    if (!clinic || policySaving) return;
    setPolicySaving(true);
    setPolicyMessage("");
    try {
      const result = await apiRequest(`/api/v1/schedules/clinics/${selectedClinic}/booking-policy`, {
        method: "PUT",
        body: JSON.stringify({
          confirmationMode: policyForm.confirmationMode,
          patientCancellationCutoffMinutes: Number(policyForm.cancellationCutoff),
        }),
      });
      setPolicyMessage(`Booking policy saved. New bookings will use policy version ${result.policy_version}.`);
      await loadTargets();
    } catch (error) {
      setPolicyMessage(error.message || "Booking policy could not be saved.");
    } finally {
      setPolicySaving(false);
    }
  }

  const canEditClinic = isClinicAdmin && targets.clinics.length > 0;
  const canEditDoctor = (isDoctor || isClinicAdmin) && targets.doctor_affiliations.length > 0;

  const resolvedTab = activeTab === "clinic" && !canEditClinic && canEditDoctor ? "doctor" : activeTab;
  const selectedTarget = resolvedTab === "clinic" ? clinic : affiliation;

  const loadTargets = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest("/api/v1/schedules/targets");
      const next = {
        clinics: data.clinics ?? [],
        doctor_affiliations: data.doctor_affiliations ?? [],
      };
      setTargets(next);
      setSelectedClinic((current) => current || next.clinics[0]?.clinic_id || "");
      setSelectedAffiliation((current) => current || next.doctor_affiliations[0]?.doctor_clinic_id || "");
    } catch (error) {
      setMessage(error.message || "Schedule settings could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // This effect intentionally starts an asynchronous API load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTargets();
  }, [loadTargets]);

  useEffect(() => {
    if (!selectedTarget) {
      // Synchronize the editor draft with the newly selected target.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSessions([]);
      return;
    }
    // Synchronize the editor draft with the newly selected target.
    setSessions(editableSessions(selectedTarget.sessions, selectedTarget.local_today || localToday()));
    if (resolvedTab === "clinic") {
      // Synchronize clinic policy controls when the selected clinic changes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPolicyForm({
        confirmationMode: selectedTarget.confirmation_mode || "instant",
        cancellationCutoff: String(selectedTarget.patient_cancellation_cutoff_minutes ?? 120),
      });
      setPolicyMessage("");
    }
    setConflicts([]);
    setMessage("");
  }, [selectedTarget, resolvedTab]);

  function updateSession(index, field, value) {
    setSessions((current) => current.map((session, rowIndex) => (
      rowIndex === index ? { ...session, [field]: value } : session
    )));
  }

  function addSession() {
    setSessions((current) => [...current, {
      weekday: "1",
      starts_at_local: "09:00",
      ends_at_local: "17:00",
      effective_from: selectedTarget?.local_today || localToday(),
      effective_to: "",
    }]);
  }

  async function saveSchedule(event) {
    event.preventDefault();
    if (!selectedTarget || saveLoading) return;

    setSaveLoading(true);
    setMessage("");
    setConflicts([]);
    const payload = sessions.map((session) => ({
      weekday: Number(session.weekday),
      starts_at_local: session.starts_at_local,
      ends_at_local: session.ends_at_local,
      effective_from: session.effective_from,
      effective_to: session.effective_to || null,
    }));

    try {
      const path = resolvedTab === "clinic"
        ? `/api/v1/schedules/clinics/${selectedClinic}/operating-hours`
        : `/api/v1/schedules/doctor-affiliations/${selectedAffiliation}/weekly-schedule`;
      const result = await apiRequest(path, {
        method: "PUT",
        body: JSON.stringify({ sessions: payload }),
      });
      setConflicts(result.conflicts ?? []);
      setMessage(
        result.conflict_count
          ? `Schedule saved. ${result.conflict_count} existing appointment(s) need review; they were not changed.`
          : "Schedule saved. No future appointment conflicts were found.",
      );
      await loadTargets();
    } catch (error) {
      setMessage(error.message || "Schedule could not be saved.");
    } finally {
      setSaveLoading(false);
    }
  }

  return (
    <section className="schedule-management-panel">
      <div className="affiliation-review-heading">
        <div><span className="section-kicker">SCHEDULE SETTINGS</span><h3>Manage availability</h3></div>
        <span>{loading ? "Loading" : "Weekly schedule"}</span>
      </div>
      {loading && <p className="appointment-state">Loading schedule permissions…</p>}
      {!loading && !canEditClinic && !canEditDoctor && (
        <p className="appointment-state">No clinic hours or approved doctor schedules are currently available to manage.</p>
      )}
      {!loading && (canEditClinic || canEditDoctor) && (
        <>
          <div className="schedule-tabs" role="tablist" aria-label="Schedule type">
            {canEditClinic && <button type="button" role="tab" aria-selected={activeTab === "clinic"} className={activeTab === "clinic" ? "active" : ""} onClick={() => setActiveTab("clinic")}>Clinic hours</button>}
            {canEditDoctor && <button type="button" role="tab" aria-selected={resolvedTab === "doctor"} className={activeTab === "doctor" ? "active" : ""} onClick={() => setActiveTab("doctor")}>Doctor hours</button>}
          </div>

          {activeTab === "clinic" && canEditClinic && (
            <label className="schedule-target">Clinic
              <select value={selectedClinic} onChange={(event) => setSelectedClinic(event.target.value)}>
                {targets.clinics.map((item) => <option key={item.clinic_id} value={item.clinic_id}>{item.clinic_name} · {item.timezone}</option>)}
              </select>
            </label>
          )}
          {activeTab === "doctor" && canEditDoctor && (
            <label className="schedule-target">Doctor affiliation
              <select value={selectedAffiliation} onChange={(event) => setSelectedAffiliation(event.target.value)}>
                {targets.doctor_affiliations.map((item) => <option key={item.doctor_clinic_id} value={item.doctor_clinic_id}>{item.doctor_name} · {item.clinic_name}</option>)}
              </select>
            </label>
          )}

          {resolvedTab === "clinic" && clinic && (
            <form className="booking-policy-editor" onSubmit={saveBookingPolicy}>
              <div>
                <strong>Booking policy</strong>
                <p>Policy changes apply to new bookings only. Existing appointments keep their original policy snapshot.</p>
              </div>
              <label>Booking confirmation
                <select value={policyForm.confirmationMode} onChange={(event) => setPolicyForm((current) => ({ ...current, confirmationMode: event.target.value }))}>
                  <option value="instant">Instant confirmation</option>
                  <option value="doctor_approval">Doctor approval required</option>
                </select>
              </label>
              <label>Patient cancellation cutoff (minutes)
                <input type="number" min="0" max="10080" step="1" required value={policyForm.cancellationCutoff} onChange={(event) => setPolicyForm((current) => ({ ...current, cancellationCutoff: event.target.value }))} />
              </label>
              <div className="schedule-editor-actions">
                <span className="schedule-policy-version">Current version: {clinic.policy_version ?? 1}</span>
                <button className="button button-primary" type="submit" disabled={policySaving}>{policySaving ? "Saving…" : "Save booking policy"}</button>
              </div>
              {policyMessage && <p className="booking-feedback" role="status">{policyMessage}</p>}
            </form>
          )}

          {selectedTarget && (
            <form onSubmit={saveSchedule}>
              <p className="schedule-timezone">All times use {selectedTarget.timezone}. Overnight sessions must be split across weekdays.</p>
              <div className="schedule-session-list">
                {sessions.map((session, index) => (
                  <div className="schedule-session-row" key={index}>
                    <label>Day
                      <select value={session.weekday} onChange={(event) => updateSession(index, "weekday", event.target.value)}>
                        {WEEKDAYS.map((day, dayIndex) => <option key={day} value={String(dayIndex + 1)}>{day}</option>)}
                      </select>
                    </label>
                    <label>Opens
                      <input type="time" required value={session.starts_at_local} onChange={(event) => updateSession(index, "starts_at_local", event.target.value)} />
                    </label>
                    <label>Closes
                      <input type="time" required value={session.ends_at_local} onChange={(event) => updateSession(index, "ends_at_local", event.target.value)} />
                    </label>
                    <label>Effective from
                      <input type="date" required min={selectedTarget.local_today || localToday()} value={session.effective_from} onChange={(event) => updateSession(index, "effective_from", event.target.value)} />
                    </label>
                    <label>Effective to
                      <input type="date" min={session.effective_from || selectedTarget.local_today || localToday()} value={session.effective_to} onChange={(event) => updateSession(index, "effective_to", event.target.value)} />
                    </label>
                    <button className="button button-outline schedule-remove" type="button" onClick={() => setSessions((current) => current.filter((_, rowIndex) => rowIndex !== index))}>Remove</button>
                  </div>
                ))}
              </div>
              <div className="schedule-editor-actions">
                <button className="button button-outline" type="button" onClick={addSession}>Add session</button>
                <button className="button button-primary" type="submit" disabled={saveLoading}>{saveLoading ? "Saving…" : "Save schedule"}</button>
              </div>
              {sessions.length === 0 && <p className="appointment-state">No weekly sessions means no recurring availability. Save an empty schedule to close recurring hours.</p>}
            </form>
          )}
        </>
      )}
      {message && <p className="booking-feedback" role="status">{message}</p>}
      {conflicts.length > 0 && (
        <div className="schedule-conflict-list">
          <strong>Appointments requiring review</strong>
          {conflicts.map((conflict) => (
            <p key={conflict.appointment_id}>{formatConflict(conflict, selectedTarget?.timezone || "Asia/Kolkata")}</p>
          ))}
        </div>
      )}
    </section>
  );
}
