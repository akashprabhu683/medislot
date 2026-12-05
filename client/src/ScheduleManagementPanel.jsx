import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "./lib/api.js";
import CustomDropdown from "./components/CustomDropdown.jsx";
import CustomDatePicker from "./components/CustomDatePicker.jsx";
import CustomTimePicker from "./components/CustomTimePicker.jsx";
import WeekdaySelector from "./components/WeekdaySelector.jsx";

const WEEKDAYS = [
  { value: "1", label: "Monday" },
  { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" },
  { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" },
  { value: "6", label: "Saturday" },
  { value: "7", label: "Sunday" },
];

function localToday() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function editableSessions(rows = [], today = localToday()) {
  // The database stores one weekday per row. Reconstruct a Custom group when
  // multiple weekdays share the exact same schedule configuration so saved
  // multi-day sessions remain editable as one group after reloading.
  const grouped = new Map();

  for (const row of rows) {
    const session = {
      weekday: String(row.weekday),
      custom_weekdays: [],
      starts_at_local: row.starts_at_local,
      ends_at_local: row.ends_at_local,
      effective_from: row.effective_from < today ? today : row.effective_from,
      effective_to: row.effective_to ?? "",
      breaks: (row.breaks ?? []).map((b) => ({
        starts_at_local: b.starts_at_local,
        ends_at_local: b.ends_at_local,
        label: b.label ?? "",
      })),
    };
    const signature = JSON.stringify({
      starts_at_local: session.starts_at_local,
      ends_at_local: session.ends_at_local,
      effective_from: session.effective_from,
      effective_to: session.effective_to,
      breaks: session.breaks,
    });
    const existing = grouped.get(signature);
    if (existing) {
      existing.custom_weekdays.push(session.weekday);
    } else {
      grouped.set(signature, { ...session, custom_weekdays: [session.weekday] });
    }
  }

  return [...grouped.values()].map((session) => {
    const weekdays = [...new Set(session.custom_weekdays)].sort((a, b) => Number(a) - Number(b));
    if (weekdays.length > 1) {
      return { ...session, weekday: "custom", custom_weekdays: weekdays };
    }
    return { ...session, weekday: weekdays[0], custom_weekdays: [] };
  });
}

function formatConflict(conflict, timezone) {
  const date = new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(conflict.scheduled_start_at));
  return `${conflict.booking_reference} · ${date}${conflict.reason ? ` (${conflict.reason.replaceAll("_", " ")})` : ""}`;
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

  // Unavailable dates state
  const [newUnavailableDate, setNewUnavailableDate] = useState("");
  const [newUnavailableReason, setNewUnavailableReason] = useState("");
  const [unavailableSaving, setUnavailableSaving] = useState(false);
  const [unavailableRemoving, setUnavailableRemoving] = useState("");
  const [unavailableMessage, setUnavailableMessage] = useState("");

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
      setPolicyForm({
        confirmationMode: selectedTarget.confirmation_mode || "instant",
        cancellationCutoff: String(selectedTarget.patient_cancellation_cutoff_minutes ?? 120),
      });
      setPolicyMessage("");
    }
    setConflicts([]);
    setMessage("");
    setUnavailableMessage("");
  }, [selectedTarget, resolvedTab]);

  function updateSession(index, field, value) {
    setSessions((current) => current.map((session, rowIndex) => (
      rowIndex === index ? { ...session, [field]: value } : session
    )));
  }

  function addSession() {
    setSessions((current) => [...current, {
      weekday: resolvedTab === "doctor" ? "custom" : "1",
      custom_weekdays: [],
      starts_at_local: "09:00",
      ends_at_local: "17:00",
      effective_from: selectedTarget?.local_today || localToday(),
      effective_to: "",
      breaks: [],
    }]);
  }

  function addBreak(sessionIndex) {
    setSessions((current) => current.map((session, sIndex) => {
      if (sIndex !== sessionIndex) return session;
      const currentBreaks = session.breaks || [];
      const newBreak = {
        starts_at_local: "13:00",
        ends_at_local: "14:00",
        label: "Lunch break",
      };
      return {
        ...session,
        breaks: [...currentBreaks, newBreak],
      };
    }));
  }

  function updateBreak(sessionIndex, breakIndex, field, value) {
    setSessions((current) => current.map((session, sIndex) => {
      if (sIndex !== sessionIndex) return session;
      const updatedBreaks = (session.breaks || []).map((brk, bIndex) => (
        bIndex === breakIndex ? { ...brk, [field]: value } : brk
      ));
      return { ...session, breaks: updatedBreaks };
    }));
  }

  function removeBreak(sessionIndex, breakIndex) {
    setSessions((current) => current.map((session, sIndex) => {
      if (sIndex !== sessionIndex) return session;
      return {
        ...session,
        breaks: (session.breaks || []).filter((_, bIndex) => bIndex !== breakIndex),
      };
    }));
  }

  async function saveSchedule(event) {
    event.preventDefault();
    if (!selectedTarget || saveLoading) return;

    // Validate doctor day selections and breaks client-side.
    if (resolvedTab === "doctor") {
      for (let i = 0; i < sessions.length; i++) {
        const s = sessions[i];
        if (s.weekday === "custom" && (!s.custom_weekdays || s.custom_weekdays.length === 0)) {
          setMessage(`Select at least one weekday for Custom session ${i + 1}.`);
          return;
        }
        if (s.starts_at_local >= s.ends_at_local) {
          setMessage(`Session ${i + 1} opening time must be earlier than closing time.`);
          return;
        }
        for (let j = 0; j < (s.breaks || []).length; j++) {
          const b = s.breaks[j];
          if (b.starts_at_local >= b.ends_at_local) {
            setMessage(`Break ${j + 1} in Session ${i + 1} start time must be before end time.`);
            return;
          }
          if (b.starts_at_local < s.starts_at_local || b.ends_at_local > s.ends_at_local) {
            setMessage(`Break "${b.label || j + 1}" (${b.starts_at_local} - ${b.ends_at_local}) must fall within working hours (${s.starts_at_local} - ${s.ends_at_local}).`);
            return;
          }
        }
      }
    }

    setSaveLoading(true);
    setMessage("");
    setConflicts([]);

    const payload = sessions.flatMap((session) => {
      const weekdays = resolvedTab === "doctor" && session.weekday === "custom"
        ? session.custom_weekdays
        : [session.weekday];
      return weekdays.map((weekday) => ({
        weekday: Number(weekday),
        starts_at_local: session.starts_at_local,
        ends_at_local: session.ends_at_local,
        effective_from: session.effective_from,
        effective_to: session.effective_to || null,
        ...(resolvedTab === "doctor" && {
          breaks: (session.breaks || []).map((b) => ({
            starts_at_local: b.starts_at_local,
            ends_at_local: b.ends_at_local,
            label: b.label ? b.label.trim() : null,
          })),
        }),
      }));
    });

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
          : "Schedule and breaks saved successfully.",
      );
      await loadTargets();
    } catch (error) {
      setMessage(error.message || "Schedule could not be saved.");
    } finally {
      setSaveLoading(false);
    }
  }

  async function handleAddUnavailableDate(event) {
    event.preventDefault();
    if (!selectedAffiliation || !newUnavailableDate || unavailableSaving) return;
    setUnavailableSaving(true);
    setUnavailableMessage("");
    try {
      const result = await apiRequest(`/api/v1/schedules/doctor-affiliations/${selectedAffiliation}/unavailable-dates`, {
        method: "POST",
        body: JSON.stringify({
          date: newUnavailableDate,
          reason: newUnavailableReason.trim() || undefined,
        }),
      });
      setUnavailableMessage(
        result.conflict_count
          ? `Unavailable date saved. ${result.conflict_count} existing appointment(s) require review on this date.`
          : "Unavailable date added. Booking slots are now blocked for this date.",
      );
      setNewUnavailableDate("");
      setNewUnavailableReason("");
      await loadTargets();
    } catch (error) {
      setUnavailableMessage(error.message || "Failed to save unavailable date.");
    } finally {
      setUnavailableSaving(false);
    }
  }

  async function handleRemoveUnavailableDate(dateStr) {
    if (!selectedAffiliation || unavailableRemoving) return;
    setUnavailableRemoving(dateStr);
    setUnavailableMessage("");
    try {
      await apiRequest(`/api/v1/schedules/doctor-affiliations/${selectedAffiliation}/unavailable-dates/${dateStr}`, {
        method: "DELETE",
      });
      setUnavailableMessage("Unavailable date removed. Standard schedule restored for this date.");
      await loadTargets();
    } catch (error) {
      setUnavailableMessage(error.message || "Failed to remove unavailable date.");
    } finally {
      setUnavailableRemoving("");
    }
  }

  return (
    <section className="schedule-management-panel">
      <div className="affiliation-review-heading">
        <div><span className="section-kicker">SCHEDULE SETTINGS</span><h3>Manage availability</h3></div>
        <span>{loading ? "Loading" : "Weekly schedule & time off"}</span>
      </div>
      {loading && <p className="appointment-state">Loading schedule permissions…</p>}
      {!loading && !canEditClinic && !canEditDoctor && (
        <p className="appointment-state">No clinic hours or approved doctor schedules are currently available to manage.</p>
      )}
      {!loading && (canEditClinic || canEditDoctor) && (
        <>
          <div className="schedule-tabs" role="tablist" aria-label="Schedule type">
            {canEditClinic && <button type="button" role="tab" aria-selected={activeTab === "clinic"} className={activeTab === "clinic" ? "active" : ""} onClick={() => setActiveTab("clinic")}>Clinic hours</button>}
            {canEditDoctor && <button type="button" role="tab" aria-selected={resolvedTab === "doctor"} className={activeTab === "doctor" ? "active" : ""} onClick={() => setActiveTab("doctor")}>Doctor hours & breaks</button>}
          </div>

          {activeTab === "clinic" && canEditClinic && (
            <div className="schedule-target">
              <span className="ms-field-label">Clinic</span>
              <CustomDropdown
                value={selectedClinic}
                onChange={(val) => setSelectedClinic(val)}
                searchable
                ariaLabel="Select clinic"
                options={targets.clinics.map((item) => ({
                  value: item.clinic_id,
                  label: `${item.clinic_name} · ${item.timezone}`,
                }))}
              />
            </div>
          )}
          {activeTab === "doctor" && canEditDoctor && (
            <div className="schedule-target">
              <span className="ms-field-label">Doctor affiliation</span>
              <CustomDropdown
                value={selectedAffiliation}
                onChange={(val) => setSelectedAffiliation(val)}
                searchable
                ariaLabel="Select doctor affiliation"
                options={targets.doctor_affiliations.map((item) => ({
                  value: item.doctor_clinic_id,
                  label: `${item.doctor_name} · ${item.clinic_name}`,
                }))}
              />
            </div>
          )}

          {resolvedTab === "clinic" && clinic && (
            <form className="booking-policy-editor" onSubmit={saveBookingPolicy}>
              <div>
                <strong>Booking policy</strong>
                <p>Policy changes apply to new bookings only. Existing appointments keep their original policy snapshot.</p>
              </div>
              <div>
                <span className="ms-field-label">Booking confirmation</span>
                <CustomDropdown
                  value={policyForm.confirmationMode}
                  onChange={(val) => setPolicyForm((current) => ({ ...current, confirmationMode: val }))}
                  ariaLabel="Booking confirmation"
                  options={[
                    { value: "instant", label: "Instant confirmation" },
                    { value: "doctor_approval", label: "Doctor approval required" },
                  ]}
                />
              </div>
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
                  <div className="schedule-session-card" key={index}>
                    <div className="schedule-session-row">
                      <div>
                        <span className="ms-field-label">Day</span>
                        <CustomDropdown
                          value={session.weekday}
                          ariaLabel="Session weekday"
                          onChange={(val) => updateSession(index, "weekday", val)}
                          options={[
                            ...WEEKDAYS.map((day) => ({ value: day.value, label: day.label })),
                            ...(resolvedTab === "doctor" ? [{ value: "custom", label: "Custom" }] : []),
                          ]}
                        />
                      </div>
                      {resolvedTab === "doctor" && session.weekday === "custom" && (
                        <fieldset className="schedule-custom-days">
                          <legend>Select working days</legend>
                          <p className="section-description">You can change this selection any time. Changes apply to every selected weekday in this session.</p>
                          <WeekdaySelector
                            selectedDays={session.custom_weekdays || []}
                            sundayValue={7}
                            asString
                            onChange={(nextDays) => updateSession(index, "custom_weekdays", nextDays)}
                          />
                        </fieldset>
                      )}
                      <div>
                        <span className="ms-field-label">Opens</span>
                        <CustomTimePicker
                          value={session.starts_at_local}
                          ariaLabel="Session opening time"
                          onChange={(val) => updateSession(index, "starts_at_local", val)}
                        />
                      </div>
                      <div>
                        <span className="ms-field-label">Closes</span>
                        <CustomTimePicker
                          value={session.ends_at_local}
                          ariaLabel="Session closing time"
                          onChange={(val) => updateSession(index, "ends_at_local", val)}
                        />
                      </div>
                      <div>
                        <span className="ms-field-label">Effective from</span>
                        <CustomDatePicker
                          min={selectedTarget.local_today || localToday()}
                          value={session.effective_from}
                          ariaLabel="Effective from date"
                          onChange={(val) => updateSession(index, "effective_from", val)}
                        />
                      </div>
                      <div>
                        <span className="ms-field-label">Effective to</span>
                        <CustomDatePicker
                          min={session.effective_from || selectedTarget.local_today || localToday()}
                          value={session.effective_to}
                          clearable
                          ariaLabel="Effective to date"
                          onChange={(val) => updateSession(index, "effective_to", val)}
                        />
                      </div>
                      <button className="button button-outline schedule-remove" type="button" onClick={() => setSessions((current) => current.filter((_, rowIndex) => rowIndex !== index))}>Remove session</button>
                    </div>

                    {/* Break Intervals Section (Doctor Mode) */}
                    {resolvedTab === "doctor" && (
                      <div className="session-breaks-wrapper">
                        <div className="session-breaks-header">
                          <span className="session-breaks-title">Configured breaks</span>
                          <button
                            type="button"
                            className="button button-outline button-small"
                            onClick={() => addBreak(index)}
                          >
                            + Add break
                          </button>
                        </div>
                        {session.breaks && session.breaks.length > 0 ? (
                          <div className="session-breaks-list">
                            {session.breaks.map((brk, bIndex) => (
                              <div className="session-break-row" key={bIndex}>
                                <div>
                                  <span className="ms-field-label">Break start</span>
                                  <CustomTimePicker
                                    value={brk.starts_at_local}
                                    ariaLabel="Break start time"
                                    onChange={(val) => updateBreak(index, bIndex, "starts_at_local", val)}
                                  />
                                </div>
                                <div>
                                  <span className="ms-field-label">Break end</span>
                                  <CustomTimePicker
                                    value={brk.ends_at_local}
                                    ariaLabel="Break end time"
                                    onChange={(val) => updateBreak(index, bIndex, "ends_at_local", val)}
                                  />
                                </div>
                                <label>Label (optional)
                                  <input
                                    type="text"
                                    placeholder="e.g. Lunch"
                                    maxLength={80}
                                    value={brk.label || ""}
                                    onChange={(event) => updateBreak(index, bIndex, "label", event.target.value)}
                                  />
                                </label>
                                <button
                                  type="button"
                                  className="button button-outline button-small"
                                  onClick={() => removeBreak(index, bIndex)}
                                >
                                  Remove
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="session-breaks-empty">No break intervals configured for this working day.</p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="schedule-editor-actions">
                <button className="button button-outline" type="button" onClick={addSession}>Add session</button>
                <button className="button button-primary" type="submit" disabled={saveLoading}>{saveLoading ? "Saving…" : "Save schedule & breaks"}</button>
              </div>
              {sessions.length === 0 && <p className="appointment-state">No weekly sessions means no recurring availability. Save an empty schedule to close recurring hours.</p>}
            </form>
          )}

          {/* Unavailable Dates Management Section (Doctor Affiliation) */}
          {resolvedTab === "doctor" && affiliation && (
            <div className="doctor-unavailable-dates-section">
              <div className="affiliation-review-heading">
                <div>
                  <span className="section-kicker">BLACKOUT DATES & TIME OFF</span>
                  <h4>Unavailable dates & leave</h4>
                </div>
              </div>
              <p className="section-description">
                Schedule specific dates off or vacations for {affiliation.clinic_name}. Patient slot generation is automatically suppressed on these dates.
              </p>

              <form className="unavailable-date-form" onSubmit={handleAddUnavailableDate}>
                <div>
                  <span className="ms-field-label">Date</span>
                  <CustomDatePicker
                    min={affiliation.local_today || localToday()}
                    value={newUnavailableDate}
                    ariaLabel="Unavailable date"
                    onChange={(val) => setNewUnavailableDate(val)}
                  />
                </div>
                <label>Reason (optional)
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="e.g. Annual leave, Medical conference, Personal day"
                    value={newUnavailableReason}
                    onChange={(e) => setNewUnavailableReason(e.target.value)}
                  />
                </label>
                <div>
                  <button
                    className="button button-primary"
                    type="submit"
                    disabled={unavailableSaving || !newUnavailableDate}
                  >
                    {unavailableSaving ? "Saving…" : "Add unavailable date"}
                  </button>
                </div>
              </form>

              {unavailableMessage && <p className="booking-feedback" role="status">{unavailableMessage}</p>}

              {affiliation.unavailable_dates && affiliation.unavailable_dates.length > 0 ? (
                <div className="unavailable-dates-list">
                  <h5>Upcoming unavailable dates ({affiliation.unavailable_dates.length}):</h5>
                  <div className="unavailable-dates-grid">
                    {affiliation.unavailable_dates.map((item) => (
                      <div className="unavailable-date-card" key={item.id || item.exception_date}>
                        <div>
                          <strong>
                            {new Intl.DateTimeFormat("en-IN", {
                              timeZone: affiliation.timezone || "Asia/Kolkata",
                              dateStyle: "medium",
                            }).format(new Date(`${item.exception_date}T00:00:00`))}
                          </strong>
                          {item.reason && <p className="unavailable-date-reason">{item.reason}</p>}
                        </div>
                        <button
                          type="button"
                          className="button button-outline button-small"
                          disabled={unavailableRemoving === item.exception_date}
                          onClick={() => handleRemoveUnavailableDate(item.exception_date)}
                        >
                          {unavailableRemoving === item.exception_date ? "Removing…" : "Remove"}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="appointment-state">No upcoming unavailable dates currently scheduled.</p>
              )}
            </div>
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
