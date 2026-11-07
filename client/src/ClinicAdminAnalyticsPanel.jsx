import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "./lib/api.js";

function localDate(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function initialRange() {
  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 29);
  return { from: localDate(start), to: localDate(today) };
}

const numberFormat = new Intl.NumberFormat("en-IN");

export default function ClinicAdminAnalyticsPanel() {
  const initial = initialRange();
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [clinics, setClinics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await apiRequest(
        `/api/v1/clinic-admin/analytics?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`,
      );
      setClinics(result.clinics ?? []);
    } catch (requestError) {
      setError(requestError.message || "Clinic analytics could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    // Start an asynchronous, authenticated analytics request for the selected range.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAnalytics();
  }, [loadAnalytics]);

  return (
    <section className="clinic-analytics-panel">
      <div className="affiliation-review-heading">
        <div><span className="section-kicker">CLINIC OVERVIEW</span><h3>Appointment analytics</h3></div>
        <span>{clinics.length} clinics</span>
      </div>
      <form className="analytics-filter" onSubmit={(event) => { event.preventDefault(); void loadAnalytics(); }}>
        <label>From<input type="date" required value={fromDate} max={toDate} onChange={(event) => setFromDate(event.target.value)} /></label>
        <label>To<input type="date" required value={toDate} min={fromDate} onChange={(event) => setToDate(event.target.value)} /></label>
        <button className="button button-outline" type="submit" disabled={loading}>{loading ? "Loading…" : "Refresh"}</button>
      </form>
      {error && <p className="booking-feedback" role="alert">{error}</p>}
      {loading && <p className="appointment-state">Loading clinic analytics…</p>}
      {!loading && !error && clinics.length === 0 && (
        <p className="appointment-state">No active clinics are assigned to this administrator account.</p>
      )}
      {!loading && clinics.map((clinic) => (
        <article className="analytics-clinic-card" key={clinic.clinic_id}>
          <div className="analytics-clinic-heading">
            <div><strong>{clinic.clinic_name}</strong><small>{clinic.timezone} · {fromDate} to {toDate}</small></div>
            <div className="analytics-total"><strong>{numberFormat.format(clinic.total_appointments)}</strong><small>Total appointments</small></div>
          </div>
          <div className="analytics-stat-grid">
            <div><strong>{numberFormat.format(clinic.pending_approvals)}</strong><span>Pending approval</span></div>
            <div><strong>{numberFormat.format(clinic.confirmed)}</strong><span>Confirmed</span></div>
            <div><strong>{numberFormat.format(clinic.completed)}</strong><span>Completed</span></div>
            <div><strong>{numberFormat.format(clinic.no_show)}</strong><span>No-show</span></div>
            <div><strong>{numberFormat.format(clinic.cancelled)}</strong><span>Cancelled</span></div>
            <div><strong>{numberFormat.format(clinic.rejected)}</strong><span>Rejected</span></div>
            <div><strong>{numberFormat.format(clinic.expired)}</strong><span>Expired</span></div>
            <div><strong>{numberFormat.format(clinic.rescheduled)}</strong><span>Rescheduled</span></div>
          </div>
        </article>
      ))}
      <p className="analytics-note">Counts use each clinic's local calendar dates. Pending counts exclude expired approval holds.</p>
    </section>
  );
}
