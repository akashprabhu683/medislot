import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "./lib/api.js";
import CustomDropdown from "./components/CustomDropdown.jsx";
import CustomDatePicker from "./components/CustomDatePicker.jsx";
import {
  CalendarCheck,
  CheckCircle,
  Clock,
  Funnel,
  MagnifyingGlass,
  Stethoscope,
  Users,
  XCircle,
} from "@phosphor-icons/react";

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

export default function ClinicAdminAnalyticsPanel({ adminClinics = [] }) {
  const initial = initialRange();
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [selectedClinicFilter, setSelectedClinicFilter] = useState("all");
  const [doctorSearch, setDoctorSearch] = useState("");
  const [sortBy, setSortBy] = useState("appointments_desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(6);
  const [trendView, setTrendView] = useState("daily"); // "daily" | "weekly"

  const [clinics, setClinics] = useState([]);
  const [overview, setOverview] = useState({
    patients_with_appointment_history: 0,
    total_active_doctors: 0,
    today_appointments: 0,
    upcoming_appointments: 0,
    cancelled_appointments: 0,
    completed_appointments: 0,
    total_appointments: 0,
    confirmed_appointments: 0,
    pending_appointments: 0,
  });
  const [dailyStats, setDailyStats] = useState([]);
  const [weeklyStats, setWeeklyStats] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [doctorPagination, setDoctorPagination] = useState({ total: 0, page: 1, limit: 6, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        from: fromDate,
        to: toDate,
        sortBy,
        page: String(currentPage),
        limit: String(pageSize),
      });
      if (selectedClinicFilter && selectedClinicFilter !== "all") {
        params.set("clinicId", selectedClinicFilter);
      }
      if (doctorSearch.trim()) {
        params.set("doctorSearch", doctorSearch.trim());
      }

      const result = await apiRequest(`/api/v1/clinic-admin/analytics?${params.toString()}`);
      setClinics(result.clinics ?? []);
      if (result.overview) {
        setOverview(result.overview);
      }
      setDailyStats(result.daily ?? []);
      setWeeklyStats(result.weekly ?? []);
      setDoctors(result.doctors ?? []);
      if (result.doctor_pagination) {
        setDoctorPagination(result.doctor_pagination);
      }
    } catch (requestError) {
      setError(requestError.message || "Clinic analytics could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, selectedClinicFilter, doctorSearch, sortBy, currentPage, pageSize]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadAnalytics();
    });
    return () => {
      active = false;
    };
  }, [loadAnalytics]);

  function applyPresetDays(days) {
    const today = new Date();
    const start = new Date(today);
    start.setDate(today.getDate() - (days - 1));
    setFromDate(localDate(start));
    setToDate(localDate(today));
    setCurrentPage(1);
  }

  function handleFilterSubmit(e) {
    e.preventDefault();
    setCurrentPage(1);
    void loadAnalytics();
  }

  function handleClearDoctorSearch() {
    setDoctorSearch("");
    setCurrentPage(1);
  }

  return (
    <section className="clinic-analytics-panel" aria-label="Clinic Analytics Dashboard">
      {/* 1. Header & Date Controls */}
      <div className="analytics-header-row">
        <div>
          <span className="section-kicker">CLINIC ANALYTICS</span>
          <h3>Operations & Appointment Performance</h3>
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

      {/* Date Range & Primary Filters */}
      <form className="analytics-filter" onSubmit={handleFilterSubmit}>
        <div>
          <span className="ms-field-label">From</span>
          <CustomDatePicker
            value={fromDate}
            max={toDate}
            ariaLabel="Analytics start date"
            onChange={(val) => {
              setFromDate(val);
              setCurrentPage(1);
            }}
          />
        </div>
        <div>
          <span className="ms-field-label">To</span>
          <CustomDatePicker
            value={toDate}
            min={fromDate}
            ariaLabel="Analytics end date"
            onChange={(val) => {
              setToDate(val);
              setCurrentPage(1);
            }}
          />
        </div>
        <div>
          <span className="ms-field-label">Clinic Scope</span>
          <CustomDropdown
            value={selectedClinicFilter}
            ariaLabel="Clinic Scope"
            onChange={(val) => {
              setSelectedClinicFilter(val);
              setCurrentPage(1);
            }}
            options={[
              { value: "all", label: "All Administered Clinics" },
              ...adminClinics.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </div>
        <button className="button button-primary button-small" type="submit" disabled={loading}>
          {loading ? "Refreshing…" : "Update Range"}
        </button>
      </form>

      {error && <p className="booking-feedback error" role="alert">{error}</p>}
      {loading && <p className="appointment-state">Refreshing clinic analytics…</p>}

      {/* 2. Top Metric Cards (6 core requirements) */}
      <div className="analytics-overview-grid">
        <article className="analytics-summary-card">
          <div className="summary-icon-badge badge-teal">
            <Users size={22} weight="bold" />
          </div>
          <div className="summary-card-body">
            <span className="summary-card-label">Patients with appointment history</span>
            <strong className="summary-card-value">
              {numberFormat.format(overview.patients_with_appointment_history ?? 0)}
            </strong>
            <small className="summary-card-subtext">Patients with appointment history at administered clinics</small>
          </div>
        </article>

        <article className="analytics-summary-card">
          <div className="summary-icon-badge badge-teal">
            <Stethoscope size={22} weight="bold" />
          </div>
          <div className="summary-card-body">
            <span className="summary-card-label">Total Active Doctors</span>
            <strong className="summary-card-value">{numberFormat.format(overview.total_active_doctors)}</strong>
            <small className="summary-card-subtext">Approved active practitioners</small>
          </div>
        </article>

        <article className="analytics-summary-card">
          <div className="summary-icon-badge badge-amber">
            <CalendarCheck size={22} weight="bold" />
          </div>
          <div className="summary-card-body">
            <span className="summary-card-label">Today's Appointments</span>
            <strong className="summary-card-value">{numberFormat.format(overview.today_appointments)}</strong>
            <small className="summary-card-subtext">Local clinic timezone</small>
          </div>
        </article>

        <article className="analytics-summary-card">
          <div className="summary-icon-badge badge-blue">
            <Clock size={22} weight="bold" />
          </div>
          <div className="summary-card-body">
            <span className="summary-card-label">Upcoming Appointments</span>
            <strong className="summary-card-value">{numberFormat.format(overview.upcoming_appointments)}</strong>
            <small className="summary-card-subtext">Scheduled active future visits</small>
          </div>
        </article>

        <article className="analytics-summary-card">
          <div className="summary-icon-badge badge-green">
            <CheckCircle size={22} weight="bold" />
          </div>
          <div className="summary-card-body">
            <span className="summary-card-label">Completed Consultations</span>
            <strong className="summary-card-value">{numberFormat.format(overview.completed_appointments)}</strong>
            <small className="summary-card-subtext">In selected date range</small>
          </div>
        </article>

        <article className="analytics-summary-card">
          <div className="summary-icon-badge badge-rose">
            <XCircle size={22} weight="bold" />
          </div>
          <div className="summary-card-body">
            <span className="summary-card-label">Cancelled Appointments</span>
            <strong className="summary-card-value">{numberFormat.format(overview.cancelled_appointments)}</strong>
            <small className="summary-card-subtext">In selected date range</small>
          </div>
        </article>
      </div>

      {/* 3. Daily and Weekly Statistics Section */}
      <section className="analytics-section-card">
        <div className="section-card-header">
          <div>
            <span className="section-kicker">TIME-BASED AGGREGATION</span>
            <h4>Appointment Statistics Trends</h4>
          </div>
          <div className="analytics-toggle-group">
            <button
              type="button"
              className={`button button-small ${trendView === "daily" ? "button-primary" : "button-outline"}`}
              onClick={() => setTrendView("daily")}
            >
              Daily View
            </button>
            <button
              type="button"
              className={`button button-small ${trendView === "weekly" ? "button-primary" : "button-outline"}`}
              onClick={() => setTrendView("weekly")}
            >
              Weekly View
            </button>
          </div>
        </div>

        {trendView === "daily" ? (
          dailyStats.length === 0 ? (
            <p className="appointment-state">No appointment activity recorded in the selected date range.</p>
          ) : (
            <div className="analytics-table-wrap">
              <table className="analytics-table">
                <thead>
                  <tr>
                    <th>Date (Clinic Local)</th>
                    <th>Total</th>
                    <th>Confirmed</th>
                    <th>Completed</th>
                    <th>Cancelled</th>
                    <th>Pending</th>
                    <th>No-Show</th>
                  </tr>
                </thead>
                <tbody>
                  {dailyStats.map((item) => (
                    <tr key={item.date}>
                      <td><strong>{item.date}</strong></td>
                      <td><span className="stat-pill stat-total">{item.total}</span></td>
                      <td><span className="stat-pill stat-confirmed">{item.confirmed}</span></td>
                      <td><span className="stat-pill stat-completed">{item.completed}</span></td>
                      <td><span className="stat-pill stat-cancelled">{item.cancelled}</span></td>
                      <td><span className="stat-pill stat-pending">{item.pending}</span></td>
                      <td><span className="stat-pill stat-noshow">{item.no_show}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          weeklyStats.length === 0 ? (
            <p className="appointment-state">No weekly appointment activity recorded in the selected date range.</p>
          ) : (
            <div className="analytics-table-wrap">
              <table className="analytics-table">
                <thead>
                  <tr>
                    <th>Week Commencing</th>
                    <th>Total</th>
                    <th>Confirmed</th>
                    <th>Completed</th>
                    <th>Cancelled</th>
                    <th>Pending</th>
                    <th>No-Show</th>
                  </tr>
                </thead>
                <tbody>
                  {weeklyStats.map((item) => (
                    <tr key={item.week_start}>
                      <td><strong>Week of {item.week_start}</strong></td>
                      <td><span className="stat-pill stat-total">{item.total}</span></td>
                      <td><span className="stat-pill stat-confirmed">{item.confirmed}</span></td>
                      <td><span className="stat-pill stat-completed">{item.completed}</span></td>
                      <td><span className="stat-pill stat-cancelled">{item.cancelled}</span></td>
                      <td><span className="stat-pill stat-pending">{item.pending}</span></td>
                      <td><span className="stat-pill stat-noshow">{item.no_show}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </section>

      {/* 4. Doctor-Wise Appointment Counts & Controls */}
      <section className="analytics-section-card">
        <div className="section-card-header">
          <div>
            <span className="section-kicker">PRACTITIONER METRICS</span>
            <h4>Doctor-Wise Appointment Breakdown</h4>
          </div>
          <span className="doctor-count-badge">
            {doctorPagination.total} {doctorPagination.total === 1 ? "doctor" : "doctors"} active
          </span>
        </div>

        {/* Doctor Controls: Search, Clinic Filter, Sort */}
        <div className="doctor-analytics-controls-bar">
          <div className="doctor-search-box">
            <MagnifyingGlass size={16} className="search-box-icon" />
            <input
              type="search"
              placeholder="Search by doctor or specialty…"
              value={doctorSearch}
              onChange={(e) => {
                setDoctorSearch(e.target.value);
                setCurrentPage(1);
              }}
            />
            {doctorSearch && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={handleClearDoctorSearch}
                aria-label="Clear doctor search"
              >
                ✕
              </button>
            )}
          </div>

          <div className="doctor-controls-group">
            <span className="control-label">
              <Funnel size={14} /> Sort By:
            </span>
            <CustomDropdown
              value={sortBy}
              ariaLabel="Sort doctors by"
              className="analytics-select-compact"
              onChange={(val) => {
                setSortBy(val);
                setCurrentPage(1);
              }}
              options={[
                { value: "appointments_desc", label: "Appointments (High to Low)" },
                { value: "appointments_asc", label: "Appointments (Low to High)" },
                { value: "name_asc", label: "Doctor Name (A to Z)" },
                { value: "name_desc", label: "Doctor Name (Z to A)" },
              ]}
            />
          </div>
        </div>

        {/* Doctor List */}
        {doctors.length === 0 ? (
          <p className="appointment-state">
            {doctorSearch
              ? `No doctors match "${doctorSearch}".`
              : "No active doctors found for the selected clinic scope."}
          </p>
        ) : (
          <div className="doctor-analytics-grid">
            {doctors.map((doc) => (
              <article className="doctor-analytics-card" key={`${doc.clinic_id}-${doc.doctor_id}`}>
                <div className="doctor-card-top">
                  <div>
                    <h5 className="doctor-name">{doc.doctor_name}</h5>
                    <span className="doctor-title">{doc.professional_title || "Practitioner"}</span>
                  </div>
                  <span className="doctor-total-badge">
                    <strong>{numberFormat.format(doc.total_appointments)}</strong>
                    <small>Visits</small>
                  </span>
                </div>

                <div className="doctor-clinic-meta">
                  <span className="meta-tag clinic-tag">{doc.clinic_name}</span>
                  <span className="meta-tag spec-tag">{doc.specialization_name}</span>
                </div>

                <div className="doctor-breakdown-row">
                  <div className="breakdown-item">
                    <span className="breakdown-num stat-confirmed-color">{doc.confirmed}</span>
                    <span className="breakdown-name">Confirmed</span>
                  </div>
                  <div className="breakdown-item">
                    <span className="breakdown-num stat-completed-color">{doc.completed}</span>
                    <span className="breakdown-name">Completed</span>
                  </div>
                  <div className="breakdown-item">
                    <span className="breakdown-num stat-pending-color">{doc.pending}</span>
                    <span className="breakdown-name">Pending</span>
                  </div>
                  <div className="breakdown-item">
                    <span className="breakdown-num stat-cancelled-color">{doc.cancelled}</span>
                    <span className="breakdown-name">Cancelled</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Doctor Pagination */}
        {doctorPagination.totalPages > 1 && (
          <div className="analytics-pagination-bar">
            <span className="pagination-info">
              Showing Page {doctorPagination.page} of {doctorPagination.totalPages} ({doctorPagination.total} doctors)
            </span>
            <div className="pagination-buttons">
              <button
                type="button"
                className="button button-small button-outline"
                disabled={currentPage <= 1 || loading}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="button button-small button-outline"
                disabled={currentPage >= doctorPagination.totalPages || loading}
                onClick={() => setCurrentPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 5. Per-Clinic Breakdown Cards */}
      <section className="analytics-section-card">
        <div className="section-card-header">
          <div>
            <span className="section-kicker">FACILITY BREAKDOWN</span>
            <h4>Per-Clinic Overview</h4>
          </div>
          <span>{clinics.length} clinics reported</span>
        </div>

        {clinics.length === 0 ? (
          <p className="appointment-state">No clinics available for this administrator account.</p>
        ) : (
          clinics.map((clinic) => (
            <article className="analytics-clinic-card" key={clinic.clinic_id}>
              <div className="analytics-clinic-heading">
                <div>
                  <strong>{clinic.clinic_name}</strong>
                  <small>{clinic.timezone} · {fromDate} to {toDate}</small>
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
          ))
        )}
      </section>

      <p className="analytics-note">
        All counts use each clinic's calendar day in its local timezone. Metrics exclude double-counting of patients or doctors across clinics.
      </p>
    </section>
  );
}
