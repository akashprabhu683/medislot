import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "./lib/api.js";
import ClinicAdminAnalyticsPanel from "./ClinicAdminAnalyticsPanel.jsx";
import CustomDropdown from "./components/CustomDropdown.jsx";
import CustomDatePicker from "./components/CustomDatePicker.jsx";
import CustomTimePicker from "./components/CustomTimePicker.jsx";
import {
  ArrowsClockwise,
  Buildings,
  CalendarCheck,
  CheckCircle,
  Clock,
  EnvelopeSimple,
  Funnel,
  MagnifyingGlass,
  MapPin,
  PencilSimple,
  Phone,
  Power,
  ShieldCheck,
  Stethoscope,
  User,
  UserCheck,
  Users,
  X,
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

  // Rejection prompt state for affiliations
  const [rejectPromptAffiliationId, setRejectPromptAffiliationId] = useState(null);
  const [rejectReasonText, setRejectReasonText] = useState("");

  // Cancellation prompt state for appointments
  const [cancelPromptApptId, setCancelPromptApptId] = useState(null);
  const [cancelReasonText, setCancelReasonText] = useState("");

  // Appointments tab sub-filter and search state
  const [appointmentStatusFilter, setAppointmentStatusFilter] = useState("all");
  const [appointmentSearchQuery, setAppointmentSearchQuery] = useState("");

  // Doctor Roster state
  const [roster, setRoster] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState("");
  const [rosterActionLoading, setRosterActionLoading] = useState("");
  const [rosterActionMessage, setRosterActionMessage] = useState("");

  // Service Edit state
  const [editingService, setEditingService] = useState(null);
  const [serviceForm, setServiceForm] = useState({
    consultationFee: "",
    durationMinutes: "30",
    slotIntervalMinutes: "30",
    isActive: true,
  });
  const [serviceSaveLoading, setServiceSaveLoading] = useState(false);
  const [serviceSaveError, setServiceSaveError] = useState("");

  // Reassign appointment state
  const [reassignModalAppt, setReassignModalAppt] = useState(null);
  const [reassignDoctorId, setReassignDoctorId] = useState("");
  const [reassignReason, setReassignReason] = useState("");
  const [reassignLoading, setReassignLoading] = useState(false);
  const [reassignError, setReassignError] = useState("");
  const [reassignSuccess, setReassignSuccess] = useState("");

  // Patients Directory state
  const [patients, setPatients] = useState([]);
  const [patientsTotal, setPatientsTotal] = useState(0);
  const [patientsPage, setPatientsPage] = useState(1);
  const [patientsTotalPages, setPatientsTotalPages] = useState(0);
  const [patientsLoading, setPatientsLoading] = useState(false);
  const [patientsError, setPatientsError] = useState("");
  const [patientsSearchInput, setPatientsSearchInput] = useState("");
  const patientsSearchInputRef = useRef(patientsSearchInput);
  useEffect(() => {
    patientsSearchInputRef.current = patientsSearchInput;
  }, [patientsSearchInput]);

  // Selected Patient History Modal state
  const [selectedPatientId, setSelectedPatientId] = useState(null);
  const [patientHistoryData, setPatientHistoryData] = useState(null);
  const [patientHistoryLoading, setPatientHistoryLoading] = useState(false);
  const [patientHistoryError, setPatientHistoryError] = useState("");

  const loadPatientHistory = useCallback(async (patientId) => {
    if (!patientId) return;
    setSelectedPatientId(patientId);
    setPatientHistoryLoading(true);
    setPatientHistoryError("");
    setPatientHistoryData(null);
    try {
      const res = await apiRequest(`/api/v1/clinic-admin/patients/${patientId}/appointments`);
      setPatientHistoryData(res);
    } catch (err) {
      setPatientHistoryError(err.message || "Failed to load patient appointment history.");
    } finally {
      setPatientHistoryLoading(false);
    }
  }, []);

  const closePatientHistory = useCallback(() => {
    setSelectedPatientId(null);
    setPatientHistoryData(null);
    setPatientHistoryError("");
    setPatientHistoryLoading(false);
  }, []);

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === "Escape") {
        if (reassignModalAppt) {
          setReassignModalAppt(null);
        } else if (editingService) {
          setEditingService(null);
        } else if (selectedPatientId) {
          closePatientHistory();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedPatientId, closePatientHistory, reassignModalAppt, editingService]);

  // Specializations tab state
  const [clinicSpecializations, setClinicSpecializations] = useState([]);
  const [availableGlobalSpecializations, setAvailableGlobalSpecializations] = useState([]);
  const [specsLoading, setSpecsLoading] = useState(false);
  const [specsError, setSpecsError] = useState("");
  const [specsMessage, setSpecsMessage] = useState("");
  const [selectedAddSpecId, setSelectedAddSpecId] = useState("");
  const [addSpecLoading, setAddSpecLoading] = useState(false);
  const [confirmRemoveSpecId, setConfirmRemoveSpecId] = useState(null);
  const [removeSpecLoading, setRemoveSpecLoading] = useState(false);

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
    try {
      const res = await apiRequest(
        `/api/v1/clinic-admin/analytics?from=${encodeURIComponent(analyticsFrom)}&to=${encodeURIComponent(analyticsTo)}`,
      );
      setAnalyticsClinics(res.clinics ?? []);
    } catch {
      // Handled silently for top summary strip
    }
  }, [analyticsFrom, analyticsTo]);

  // 4. Fetch doctor roster
  const loadRoster = useCallback(async () => {
    setRosterLoading(true);
    setRosterError("");
    try {
      const url = selectedClinicId && selectedClinicId !== "all"
        ? `/api/v1/doctor-affiliations/roster?clinicId=${selectedClinicId}`
        : "/api/v1/doctor-affiliations/roster";
      const res = await apiRequest(url);
      setRoster(res.roster ?? []);
    } catch (err) {
      setRosterError(err.message || "Doctor roster could not be loaded.");
    } finally {
      setRosterLoading(false);
    }
  }, [selectedClinicId]);

  // 5. Fetch patient directory
  const loadPatients = useCallback(async (page = 1, search = "", clinicId = selectedClinicId) => {
    setPatientsLoading(true);
    setPatientsError("");
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "10");
      if (search && search.trim()) {
        params.set("search", search.trim());
      }
      if (clinicId && clinicId !== "all") {
        params.set("clinicId", clinicId);
      }
      const res = await apiRequest(`/api/v1/clinic-admin/patients?${params.toString()}`);
      setPatients(res.patients ?? []);
      setPatientsTotal(res.total ?? 0);
      setPatientsPage(res.page ?? 1);
      setPatientsTotalPages(res.totalPages ?? 0);
    } catch (err) {
      setPatientsError(err.message || "Patient directory could not be loaded.");
    } finally {
      setPatientsLoading(false);
    }
  }, [selectedClinicId]);

  // 6. Fetch clinic specializations
  const loadSpecializations = useCallback(async (clinicId = selectedClinicId) => {
    setSpecsLoading(true);
    setSpecsError("");
    try {
      const url = clinicId && clinicId !== "all"
        ? `/api/v1/clinic-admin/specializations?clinicId=${clinicId}`
        : "/api/v1/clinic-admin/specializations";
      const res = await apiRequest(url);
      setClinicSpecializations(res.specializations ?? []);
      setAvailableGlobalSpecializations(res.availableSpecializations ?? []);
    } catch (err) {
      setSpecsError(err.message || "Specializations could not be loaded.");
    } finally {
      setSpecsLoading(false);
    }
  }, [selectedClinicId]);

  const handleAddSpecialization = async (e) => {
    e.preventDefault();
    if (!selectedAddSpecId) return;
    const targetClinic = selectedClinicId !== "all" ? selectedClinicId : adminClinics[0]?.id;
    if (!targetClinic) {
      setSpecsError("Please select a clinic to associate this specialization with.");
      return;
    }

    setAddSpecLoading(true);
    setSpecsMessage("");
    setSpecsError("");
    try {
      await apiRequest("/api/v1/clinic-admin/specializations", {
        method: "POST",
        body: JSON.stringify({
          clinicId: targetClinic,
          specializationId: selectedAddSpecId,
        }),
      });
      setSpecsMessage("Specialization successfully associated with clinic.");
      setSelectedAddSpecId("");
      await loadSpecializations(selectedClinicId);
    } catch (err) {
      setSpecsError(err.message || "Failed to add specialization.");
    } finally {
      setAddSpecLoading(false);
    }
  };

  const handleRemoveSpecialization = async (specializationId, fallbackClinicId) => {
    const targetClinic = selectedClinicId !== "all" ? selectedClinicId : fallbackClinicId;
    if (!targetClinic) {
      setSpecsError("Target clinic could not be identified.");
      return;
    }

    setRemoveSpecLoading(true);
    setSpecsMessage("");
    setSpecsError("");
    try {
      await apiRequest(`/api/v1/clinic-admin/specializations/${specializationId}?clinicId=${targetClinic}`, {
        method: "DELETE",
      });
      setSpecsMessage("Specialization association removed successfully.");
      setConfirmRemoveSpecId(null);
      await loadSpecializations(selectedClinicId);
    } catch (err) {
      setSpecsError(err.message || "Failed to remove specialization association.");
    } finally {
      setRemoveSpecLoading(false);
    }
  };

  const handleToggleAffiliationStatus = async (affiliationId, currentActive) => {
    const nextActive = !currentActive;
    setRosterActionLoading(affiliationId);
    setRosterActionMessage("");
    try {
      await apiRequest(`/api/v1/doctor-affiliations/${affiliationId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: nextActive }),
      });
      setRosterActionMessage(
        nextActive
          ? "Doctor affiliation successfully activated."
          : "Doctor affiliation successfully deactivated."
      );
      await loadRoster();
      await loadScheduleTargets();
    } catch (err) {
      setRosterActionMessage(err.message || "Failed to update affiliation status.");
    } finally {
      setRosterActionLoading("");
    }
  };

  const handleStartEditService = (affiliation, service) => {
    setEditingService({
      affiliationId: affiliation.affiliation_id,
      doctorName: affiliation.doctor_full_name,
      clinicName: affiliation.clinic_name,
      service,
    });
    setServiceForm({
      consultationFee: service.consultation_fee != null ? String(service.consultation_fee) : "",
      durationMinutes: String(service.duration_minutes ?? 30),
      slotIntervalMinutes: String(service.slot_interval_minutes ?? 30),
      isActive: Boolean(service.is_active),
    });
    setServiceSaveError("");
  };

  const handleSaveService = async (e) => {
    e.preventDefault();
    if (!editingService) return;
    setServiceSaveLoading(true);
    setServiceSaveError("");
    try {
      const body = {
        consultationFee: serviceForm.consultationFee === "" ? null : Number(serviceForm.consultationFee),
        durationMinutes: Number(serviceForm.durationMinutes),
        slotIntervalMinutes: Number(serviceForm.slotIntervalMinutes),
        isActive: serviceForm.isActive,
      };
      await apiRequest(
        `/api/v1/doctor-affiliations/${editingService.affiliationId}/services/${editingService.service.id}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        }
      );
      setEditingService(null);
      setRosterActionMessage("Doctor clinic service updated successfully.");
      await loadRoster();
    } catch (err) {
      setServiceSaveError(err.message || "Failed to update service.");
    } finally {
      setServiceSaveLoading(false);
    }
  };

  // Handler for appointment reassignment
  const handleOpenReassignModal = (appt) => {
    setReassignModalAppt(appt);
    setReassignReason("");
    setReassignError("");
    setReassignSuccess("");
    const availableDocs = roster.filter(
      (d) => d.is_active && d.verification_status === "approved" && (selectedClinicId === "all" || d.clinic_id === selectedClinicId)
    );
    setReassignDoctorId(availableDocs.length > 0 ? availableDocs[0].doctor_id : "");
  };

  const handleExecuteReassign = async (e) => {
    e.preventDefault();
    if (!reassignModalAppt || !reassignDoctorId || !reassignReason.trim()) {
      setReassignError("Please select a target doctor and provide an assignment reason.");
      return;
    }

    setReassignLoading(true);
    setReassignError("");
    setReassignSuccess("");
    try {
      await apiRequest(`/api/v1/appointments/${reassignModalAppt.id}/reassign`, {
        method: "POST",
        body: JSON.stringify({
          targetDoctorId: reassignDoctorId,
          reason: reassignReason.trim(),
        }),
      });
      setReassignSuccess("Appointment reassigned successfully.");
      setTimeout(() => {
        setReassignModalAppt(null);
        setReassignSuccess("");
      }, 1500);
      if (typeof onStaffAction === "function") {
        void onStaffAction(reassignModalAppt.id, "reassign_refresh");
      }
    } catch (err) {
      setReassignError(err.message || "Failed to reassign appointment.");
    } finally {
      setReassignLoading(false);
    }
  };

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    void loadAdminClinics();
    void loadScheduleTargets();
    void loadRoster();
  }, [loadAdminClinics, loadScheduleTargets, loadRoster]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    if (activeTab === "patients") {
      void loadPatients(1, patientsSearchInputRef.current, selectedClinicId);
    }
  }, [activeTab, selectedClinicId, loadPatients]);

  useEffect(() => {
    if (activeTab === "specializations") {
      void loadSpecializations(selectedClinicId);
    }
  }, [activeTab, selectedClinicId, loadSpecializations]);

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
  const adminApptsByClinic = useMemo(() => {
    if (selectedClinicId === "all") return appointments;
    return appointments.filter((app) => app.clinic_id === selectedClinicId || app.clinic_timezone === adminClinics.find(c => c.id === selectedClinicId)?.timezone);
  }, [appointments, selectedClinicId, adminClinics]);

  const todayOperationsSummary = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    let todayCount = 0;
    let pendingCount = 0;
    let confirmedCount = 0;
    let completedCount = 0;

    for (const app of adminApptsByClinic) {
      if (app.status === "pending") pendingCount++;
      if (app.status === "confirmed") confirmedCount++;
      const isToday = app.scheduled_start_at && app.scheduled_start_at.startsWith(todayStr);
      if (isToday) {
        todayCount++;
        if (app.status === "completed") completedCount++;
      }
    }
    return { todayCount, pendingCount, confirmedCount, completedCount };
  }, [adminApptsByClinic]);

  const filteredAppointments = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const query = appointmentSearchQuery.trim().toLowerCase();

    return adminApptsByClinic.filter((app) => {
      if (appointmentStatusFilter === "today") {
        if (!app.scheduled_start_at || !app.scheduled_start_at.startsWith(todayStr)) return false;
      } else if (appointmentStatusFilter === "pending") {
        if (app.status !== "pending") return false;
      } else if (appointmentStatusFilter === "confirmed") {
        if (app.status !== "confirmed") return false;
      } else if (appointmentStatusFilter === "completed") {
        if (app.status !== "completed") return false;
      } else if (appointmentStatusFilter === "inactive") {
        if (!["cancelled", "no_show", "rejected", "expired"].includes(app.status)) return false;
      }

      if (query) {
        const refMatch = app.booking_reference?.toLowerCase().includes(query);
        const nameMatch = app.patient?.full_name?.toLowerCase().includes(query);
        const phoneMatch = app.patient?.phone_e164?.toLowerCase().includes(query);
        if (!refMatch && !nameMatch && !phoneMatch) return false;
      }

      return true;
    });
  }, [adminApptsByClinic, appointmentStatusFilter, appointmentSearchQuery]);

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

      {/* Administrator Email Notification Notice */}
      <section className="email-notification-notice admin-notice">
        <div className="notice-icon-box">
          <EnvelopeSimple size={20} weight="bold" />
        </div>
        <div className="notice-content">
          <div className="notice-title-row">
            <strong>Administrator Email Notifications</strong>
            <span className="notice-badge">Registered Channel</span>
          </div>
          <p className="notice-description">
            Clinic operational notices are sent to your registered administrator email:{' '}
            <strong className="notice-email-target">{adminProfile?.email || "your registered email"}</strong>.
            You can expect email notifications for new pending requests requiring clinic review, booking cancellations, and doctor schedule changes across your authorized clinics.
          </p>
          <p className="notice-note">
            <em>These transactional notices keep authorized clinic administrators informed of operational and booking activity.</em>
          </p>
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
          aria-selected={activeTab === "roster"}
          className={`tab-btn ${activeTab === "roster" ? "active" : ""}`}
          onClick={() => setActiveTab("roster")}
        >
          <Users size={16} /> Doctor Roster
          {roster.length > 0 && (
            <span className="count-pill">{roster.length}</span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "affiliations"}
          className={`tab-btn ${activeTab === "affiliations" ? "active" : ""}`}
          onClick={() => setActiveTab("affiliations")}
        >
          <UserCheck size={16} /> Affiliation Requests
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
          aria-selected={activeTab === "specializations"}
          className={`tab-btn ${activeTab === "specializations" ? "active" : ""}`}
          onClick={() => setActiveTab("specializations")}
        >
          <Stethoscope size={16} /> Specializations
          {clinicSpecializations.length > 0 && (
            <span className="count-pill">{clinicSpecializations.length}</span>
          )}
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
          aria-selected={activeTab === "patients"}
          className={`tab-btn ${activeTab === "patients" ? "active" : ""}`}
          onClick={() => setActiveTab("patients")}
        >
          <User size={16} /> Patients
          {patientsTotal > 0 && (
            <span className="count-pill">{patientsTotal}</span>
          )}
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

      {/* TAB 0: DOCTOR ROSTER */}
      {activeTab === "roster" && (
        <section className="admin-tab-content">
          <div className="affiliation-review-heading">
            <div>
              <span className="section-kicker">CLINICAL STAFF</span>
              <h3>Affiliated Doctor Roster</h3>
            </div>
            <span>{roster.length} affiliated doctor{roster.length === 1 ? "" : "s"}</span>
          </div>
          <p className="section-description">
            Doctors practicing at your administered clinics. View contact details, toggle affiliation active status, and configure clinic-specific consultation fees and appointment durations.
          </p>

          {rosterActionMessage && (
            <p className="booking-feedback success" role="status">
              {rosterActionMessage}
            </p>
          )}

          {rosterError && (
            <p className="booking-feedback error" role="alert">
              {rosterError}
            </p>
          )}

          {rosterLoading && (
            <p className="appointment-state">Loading affiliated doctor roster…</p>
          )}

          {!rosterLoading && roster.length === 0 ? (
            <div className="empty-discovery-state">
              <CheckCircle size={36} color="#159b8a" />
              <p>No doctors are currently affiliated with your selected clinic.</p>
            </div>
          ) : (
            <div className="doctor-roster-list" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              {roster.map((doc) => (
                <article
                  className={`doctor-appointment-card ${!doc.is_active ? "inactive-affiliation-card" : ""}`}
                  key={doc.affiliation_id}
                  style={{
                    border: doc.is_active ? "1px solid #dbe2e6" : "1px dashed #c0ccd6",
                    background: doc.is_active ? "#ffffff" : "#fbfcfd",
                    borderRadius: "12px",
                    padding: "18px 20px",
                  }}
                >
                  <div className="appointment-card-top" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <div>
                      <span className="appointment-clinic-tag">
                        <Buildings size={13} /> {doc.clinic_name}
                      </span>
                      <span
                        className={`status-pill ${doc.is_active ? "status-confirmed" : "status-cancelled"}`}
                        style={{ marginLeft: "8px", textTransform: "capitalize" }}
                      >
                        {doc.is_active ? "Active Affiliation" : "Deactivated"}
                      </span>
                      <span className="detail-meta-pill" style={{ marginLeft: "6px", fontSize: "11px", color: "#6a7d8c" }}>
                        Status: {doc.verification_status}
                      </span>
                    </div>

                    <div className="roster-top-actions">
                      <button
                        className={`button button-small ${doc.is_active ? "button-outline" : "button-primary"}`}
                        type="button"
                        onClick={() => handleToggleAffiliationStatus(doc.affiliation_id, doc.is_active)}
                        disabled={rosterActionLoading === doc.affiliation_id || doc.verification_status !== "approved"}
                        title={doc.verification_status !== "approved" ? "Only approved affiliations can be toggled" : ""}
                      >
                        <Power size={14} />
                        {rosterActionLoading === doc.affiliation_id
                          ? "Updating…"
                          : doc.is_active
                          ? "Deactivate Affiliation"
                          : "Activate Affiliation"}
                      </button>
                    </div>
                  </div>

                  <div className="appointment-details-grid" style={{ marginTop: "12px" }}>
                    <div>
                      <small className="detail-label">Doctor Name</small>
                      <span className="detail-value font-semibold">{doc.doctor_full_name}</span>
                    </div>
                    <div>
                      <small className="detail-label">Professional Title</small>
                      <span className="detail-value">{doc.professional_title || "General Practitioner"}</span>
                    </div>
                    <div>
                      <small className="detail-label">Email</small>
                      <span className="detail-value" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <EnvelopeSimple size={13} /> {doc.email || "—"}
                      </span>
                    </div>
                    <div>
                      <small className="detail-label">Phone</small>
                      <span className="detail-value" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <Phone size={13} /> {doc.phone_e164 || "—"}
                      </span>
                    </div>
                  </div>

                  {/* Doctor Services at this clinic */}
                  <div className="roster-services-section" style={{ marginTop: "16px", borderTop: "1px solid #edf2f5", paddingTop: "12px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                      <strong style={{ fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.5px", color: "#4f6374" }}>
                        Clinic Services & Consultation Settings
                      </strong>
                      <span style={{ fontSize: "11px", color: "#7a8c99" }}>
                        {doc.services?.length || 0} configured service{doc.services?.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    {(!doc.services || doc.services.length === 0) ? (
                      <p style={{ fontSize: "12px", color: "#8a9aa6", fontStyle: "italic", margin: 0 }}>
                        No specific consultation services configured for this clinic.
                      </p>
                    ) : (
                      <div className="roster-services-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "10px" }}>
                        {doc.services.map((srv) => (
                          <div
                            key={srv.id}
                            style={{
                              border: "1px solid #e2e8ec",
                              borderRadius: "8px",
                              padding: "10px 12px",
                              background: srv.is_active ? "#ffffff" : "#f8f9fa",
                              display: "flex",
                              flexDirection: "column",
                              justifyContent: "space-between",
                            }}
                          >
                            <div>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                                <span style={{ fontWeight: 600, fontSize: "13px", color: "#1a2c38" }}>
                                  {srv.display_name}
                                </span>
                                <span
                                  className={`status-pill ${srv.is_active ? "status-confirmed" : "status-cancelled"}`}
                                  style={{ fontSize: "10px", padding: "1px 6px" }}
                                >
                                  {srv.is_active ? "Active" : "Inactive"}
                                </span>
                              </div>
                              {srv.specialization_name && (
                                <span style={{ fontSize: "11px", color: "#6a7d8c", display: "inline-block", marginTop: "2px" }}>
                                  Specialty: {srv.specialization_name}
                                </span>
                              )}
                              <div style={{ fontSize: "12px", color: "#3a4c58", marginTop: "6px", display: "flex", gap: "12px" }}>
                                <span>Fee: <strong>{srv.consultation_fee != null ? `₹${srv.consultation_fee}` : "Default"}</strong></span>
                                <span>Duration: <strong>{srv.duration_minutes ?? 30}m</strong></span>
                                <span>Interval: <strong>{srv.slot_interval_minutes ?? 30}m</strong></span>
                              </div>
                            </div>

                            <div style={{ marginTop: "8px", display: "flex", justifyContent: "flex-end" }}>
                              <button
                                type="button"
                                className="button button-outline button-small"
                                style={{ fontSize: "11px", padding: "2px 8px", height: "auto" }}
                                onClick={() => handleStartEditService(doc, srv)}
                              >
                                <PencilSimple size={12} /> Edit Service
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Modal / Overlay for editing doctor service */}
          {editingService && (
            <div
              className="auth-modal-overlay"
              role="dialog"
              aria-modal="true"
              aria-labelledby="edit-service-modal-title"
              style={{ zIndex: 1000 }}
            >
              <div className="auth-card" style={{ maxWidth: "480px", width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                  <h3 id="edit-service-modal-title" style={{ margin: 0, fontSize: "17px" }}>Edit Clinic Service</h3>
                  <button
                    type="button"
                    className="button button-outline button-small"
                    style={{ padding: "4px 8px" }}
                    onClick={() => setEditingService(null)}
                  >
                    ✕
                  </button>
                </div>
                <p style={{ fontSize: "12px", color: "#6a7d8c", margin: "0 0 14px 0" }}>
                  Update consultation fee, duration, and availability for <strong>{editingService.doctorName}</strong> at <strong>{editingService.clinicName}</strong>.
                </p>

                {serviceSaveError && (
                  <p className="booking-feedback error" role="alert" style={{ marginBottom: "12px" }}>
                    {serviceSaveError}
                  </p>
                )}

                <form onSubmit={handleSaveService} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                      Service Name
                    </label>
                    <input
                      type="text"
                      disabled
                      value={editingService.service.display_name}
                      style={{ width: "100%", background: "#f2f5f7", color: "#5a6d7c" }}
                    />
                  </div>

                  <div>
                    <label htmlFor="service-fee-input" style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                      Consultation Fee (₹ INR)
                    </label>
                    <input
                      id="service-fee-input"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Leave blank for clinic default"
                      value={serviceForm.consultationFee}
                      onChange={(e) => setServiceForm((prev) => ({ ...prev, consultationFee: e.target.value }))}
                      style={{ width: "100%" }}
                    />
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <div>
                      <label htmlFor="service-duration-input" style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                        Duration (minutes)
                      </label>
                      <input
                        id="service-duration-input"
                        type="number"
                        min="5"
                        max="240"
                        required
                        value={serviceForm.durationMinutes}
                        onChange={(e) => setServiceForm((prev) => ({ ...prev, durationMinutes: e.target.value }))}
                        style={{ width: "100%" }}
                      />
                    </div>
                    <div>
                      <label htmlFor="service-interval-input" style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                        Slot Interval (minutes)
                      </label>
                      <input
                        id="service-interval-input"
                        type="number"
                        min="5"
                        max="240"
                        required
                        value={serviceForm.slotIntervalMinutes}
                        onChange={(e) => setServiceForm((prev) => ({ ...prev, slotIntervalMinutes: e.target.value }))}
                        style={{ width: "100%" }}
                      />
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px", margin: "4px 0" }}>
                    <input
                      id="service-active-input"
                      type="checkbox"
                      checked={serviceForm.isActive}
                      onChange={(e) => setServiceForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                    />
                    <label htmlFor="service-active-input" style={{ fontSize: "13px", cursor: "pointer" }}>
                      Active for patient bookings at this clinic
                    </label>
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "10px" }}>
                    <button
                      type="button"
                      className="button button-outline button-small"
                      onClick={() => setEditingService(null)}
                      disabled={serviceSaveLoading}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="button button-primary button-small"
                      disabled={serviceSaveLoading}
                    >
                      {serviceSaveLoading ? "Saving…" : "Save Changes"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </section>
      )}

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
              <div className="clinic-spec-label">
                <span className="ms-field-label">Select Clinic to Configure:</span>
                <CustomDropdown
                  className="clinic-filter-select"
                  value={configClinicId}
                  ariaLabel="Select clinic to configure"
                  onChange={(val) => setConfigClinicId(val)}
                  options={scheduleTargets.clinics.map((c) => ({
                    value: c.clinic_id,
                    label: `${c.clinic_name} (${c.timezone})`,
                  }))}
                />
              </div>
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

                <div>
                  <span className="ms-field-label">Confirmation Mode</span>
                  <CustomDropdown
                    value={policyForm.confirmationMode}
                    ariaLabel="Confirmation Mode"
                    onChange={(val) =>
                      setPolicyForm((cur) => ({ ...cur, confirmationMode: val }))
                    }
                    options={[
                      { value: "instant", label: "Instant Confirmation (Automated)" },
                      { value: "doctor_approval", label: "Doctor / Staff Approval Required" },
                    ]}
                  />
                </div>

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
                      <div>
                        <span className="ms-field-label">Day</span>
                        <CustomDropdown
                          value={session.weekday}
                          ariaLabel="Clinic operating day"
                          onChange={(val) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) => (i === idx ? { ...s, weekday: val } : s)),
                            )
                          }
                          options={WEEKDAYS.map((d, dIdx) => ({
                            value: String(dIdx + 1),
                            label: d,
                          }))}
                        />
                      </div>

                      <div>
                        <span className="ms-field-label">Opens</span>
                        <CustomTimePicker
                          value={session.starts_at_local}
                          ariaLabel="Clinic opening time"
                          onChange={(val) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) =>
                                i === idx ? { ...s, starts_at_local: val } : s,
                              ),
                            )
                          }
                        />
                      </div>

                      <div>
                        <span className="ms-field-label">Closes</span>
                        <CustomTimePicker
                          value={session.ends_at_local}
                          ariaLabel="Clinic closing time"
                          onChange={(val) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) =>
                                i === idx ? { ...s, ends_at_local: val } : s,
                              ),
                            )
                          }
                        />
                      </div>

                      <div>
                        <span className="ms-field-label">Effective From</span>
                        <CustomDatePicker
                          min={activeConfigClinic.local_today || localToday()}
                          value={session.effective_from}
                          ariaLabel="Clinic effective from date"
                          onChange={(val) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) =>
                                i === idx ? { ...s, effective_from: val } : s,
                              ),
                            )
                          }
                        />
                      </div>

                      <div>
                        <span className="ms-field-label">Effective To (Optional)</span>
                        <CustomDatePicker
                          min={session.effective_from || activeConfigClinic.local_today || localToday()}
                          value={session.effective_to}
                          clearable
                          ariaLabel="Clinic effective to date"
                          onChange={(val) =>
                            setClinicSessions((cur) =>
                              cur.map((s, i) =>
                                i === idx ? { ...s, effective_to: val } : s,
                              ),
                            )
                          }
                        />
                      </div>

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
              <div className="schedule-target">
                <span className="ms-field-label">Select Affiliated Doctor:</span>
                <CustomDropdown
                  value={selectedDoctorAffiliationId}
                  searchable
                  ariaLabel="Select affiliated doctor"
                  onChange={(val) => setSelectedDoctorAffiliationId(val)}
                  options={scheduleTargets.doctor_affiliations.map((a) => ({
                    value: a.doctor_clinic_id,
                    label: `${a.doctor_name} · ${a.clinic_name}`,
                  }))}
                />
              </div>

              {activeDoctorAffiliation && (
                <form onSubmit={handleSaveDoctorSchedule}>
                  <p className="schedule-timezone">
                    Times use {activeDoctorAffiliation.timezone}. Changes take effect according to each session's effective date.
                  </p>
                  <div className="schedule-session-list">
                    {doctorSessions.map((session, idx) => (
                      <div className="schedule-session-row" key={idx}>
                        <div>
                          <span className="ms-field-label">Weekday</span>
                          <CustomDropdown
                            value={session.weekday}
                            ariaLabel="Doctor schedule weekday"
                            onChange={(val) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, weekday: val } : s,
                                ),
                              )
                            }
                            options={WEEKDAYS.map((d, dIdx) => ({
                              value: String(dIdx + 1),
                              label: d,
                            }))}
                          />
                        </div>

                        <div>
                          <span className="ms-field-label">Starts</span>
                          <CustomTimePicker
                            value={session.starts_at_local}
                            ariaLabel="Doctor session start time"
                            onChange={(val) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, starts_at_local: val } : s,
                                ),
                              )
                            }
                          />
                        </div>

                        <div>
                          <span className="ms-field-label">Ends</span>
                          <CustomTimePicker
                            value={session.ends_at_local}
                            ariaLabel="Doctor session end time"
                            onChange={(val) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, ends_at_local: val } : s,
                                ),
                              )
                            }
                          />
                        </div>

                        <div>
                          <span className="ms-field-label">Effective From</span>
                          <CustomDatePicker
                            min={activeDoctorAffiliation.local_today || localToday()}
                            value={session.effective_from}
                            ariaLabel="Doctor session effective from"
                            onChange={(val) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, effective_from: val } : s,
                                ),
                              )
                            }
                          />
                        </div>

                        <div>
                          <span className="ms-field-label">Effective To (Optional)</span>
                          <CustomDatePicker
                            min={session.effective_from || activeDoctorAffiliation.local_today || localToday()}
                            value={session.effective_to}
                            clearable
                            ariaLabel="Doctor session effective to"
                            onChange={(val) =>
                              setDoctorSessions((cur) =>
                                cur.map((s, i) =>
                                  i === idx ? { ...s, effective_to: val } : s,
                                ),
                              )
                            }
                          />
                        </div>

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

      {/* TAB: SPECIALIZATIONS MANAGEMENT */}
      {activeTab === "specializations" && (
        <section className="admin-tab-content">
          <div className="affiliation-review-heading">
            <div>
              <span className="section-kicker">CLINICAL OFFERINGS</span>
              <h3>Clinic Specializations</h3>
            </div>
            <span>
              {clinicSpecializations.length} active specialization{clinicSpecializations.length === 1 ? "" : "s"}
            </span>
          </div>

          <p className="section-description">
            Medical specializations offered at your administered clinics. Associate existing medical specializations with your clinics so doctors can configure consultation services and patients can discover relevant care.
          </p>

          {specsMessage && (
            <p className="booking-feedback success" role="status">
              {specsMessage}
            </p>
          )}

          {specsError && (
            <p className="booking-feedback error" role="alert">
              {specsError}
            </p>
          )}

          {/* Clinic selector and Add Specialization form */}
          <div className="appointments-filter-bar" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "16px" }}>
            {adminClinics.length > 1 && (
              <div className="clinic-spec-label" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span>Select Clinic:</span>
                <CustomDropdown
                  className="clinic-filter-select"
                  value={selectedClinicId}
                  ariaLabel="Select clinic for specializations"
                  onChange={(nextClinic) => {
                    setSelectedClinicId(nextClinic);
                    setSpecsMessage("");
                    setSpecsError("");
                    void loadSpecializations(nextClinic);
                  }}
                  options={[
                    { value: "all", label: "All Administered Clinics" },
                    ...adminClinics.map((c) => ({
                      value: c.id,
                      label: `${c.name} · ${c.city}`,
                    })),
                  ]}
                />
              </div>
            )}

            {/* Form to associate an unassociated global specialization */}
            <form
              onSubmit={handleAddSpecialization}
              style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}
            >
              <div style={{ minWidth: "240px" }}>
                <CustomDropdown
                  className="clinic-filter-select"
                  value={selectedAddSpecId}
                  placeholder="Select a specialization to add…"
                  searchable
                  ariaLabel="Select specialization to add"
                  onChange={(val) => setSelectedAddSpecId(val)}
                  options={availableGlobalSpecializations
                    .filter((s) => !clinicSpecializations.some((cs) => cs.specializationId === s.id && (selectedClinicId === "all" || cs.clinicId === selectedClinicId)))
                    .map((s) => ({
                      value: s.id,
                      label: s.name,
                    }))}
                />
              </div>
              <button
                className="button button-small button-primary"
                type="submit"
                disabled={!selectedAddSpecId || addSpecLoading}
              >
                {addSpecLoading ? "Adding…" : "+ Add Specialization"}
              </button>
            </form>
          </div>

          {specsLoading && (
            <p className="appointment-state">Loading clinic specializations…</p>
          )}

          {!specsLoading && clinicSpecializations.length === 0 && (
            <div className="empty-discovery-state">
              <CheckCircle size={36} color="#159b8a" />
              <p>No specializations are currently associated with this clinic view. Use the selector above to add an available specialization.</p>
            </div>
          )}

          {!specsLoading && clinicSpecializations.length > 0 && (
            <div className="doctor-roster-list" style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
              {clinicSpecializations.map((cs) => (
                <article
                  className="doctor-appointment-card"
                  key={cs.id}
                  style={{
                    border: "1px solid var(--border-color)",
                    background: "var(--surface-card)",
                    borderRadius: "12px",
                    padding: "16px 20px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", flexWrap: "wrap" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: "15px", color: "var(--color-primary)" }}>{cs.name}</strong>
                        <span className="status-pill status-confirmed" style={{ fontSize: "11px" }}>
                          Active Offering
                        </span>
                        {adminClinics.length > 1 && (
                          <span className="appointment-clinic-tag" style={{ fontSize: "11px" }}>
                            <Buildings size={12} /> {adminClinics.find((c) => c.id === cs.clinicId)?.name || "Administered Clinic"}
                          </span>
                        )}
                      </div>
                      {cs.description && (
                        <p style={{ margin: "6px 0 0", fontSize: "13px", color: "var(--text-muted)", lineHeight: 1.4 }}>
                          {cs.description}
                        </p>
                      )}
                    </div>

                    <div>
                      {confirmRemoveSpecId !== cs.specializationId ? (
                        <button
                          className="button button-small button-outline"
                          type="button"
                          onClick={() => {
                            setSpecsError("");
                            setSpecsMessage("");
                            setConfirmRemoveSpecId(cs.specializationId);
                          }}
                          style={{ color: "#c53030", borderColor: "#feb2b2" }}
                        >
                          Remove Association
                        </button>
                      ) : (
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", background: "rgba(197, 48, 48, 0.06)", padding: "8px 12px", borderRadius: "8px", border: "1px solid rgba(197, 48, 48, 0.2)" }}>
                          <span style={{ fontSize: "12px", color: "#c53030", fontWeight: 600 }}>
                            Confirm remove?
                          </span>
                          <button
                            className="button button-small"
                            type="button"
                            onClick={() => handleRemoveSpecialization(cs.specializationId, cs.clinicId)}
                            disabled={removeSpecLoading}
                            style={{ background: "#c53030", color: "#fff", borderColor: "#c53030" }}
                          >
                            {removeSpecLoading ? "Removing…" : "Yes, Remove"}
                          </button>
                          <button
                            className="button button-small button-outline"
                            type="button"
                            onClick={() => setConfirmRemoveSpecId(null)}
                            disabled={removeSpecLoading}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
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
              <div className="clinic-spec-label">
                <span className="ms-field-label">Filter by Clinic:</span>
                <CustomDropdown
                  className="clinic-filter-select"
                  value={selectedClinicId}
                  ariaLabel="Filter appointments by clinic"
                  onChange={(val) => setSelectedClinicId(val)}
                  options={[
                    { value: "all", label: "All Administered Clinics" },
                    ...adminClinics.map((c) => ({
                      value: c.id,
                      label: `${c.name} · ${c.city}`,
                    })),
                  ]}
                />
              </div>
            </div>
          )}

          {/* Today's Operations Summary */}
          <div className="clinic-daily-ops-bar">
            <div className="daily-ops-stat">
              <span className="daily-ops-num">{todayOperationsSummary.todayCount}</span>
              <span className="daily-ops-lbl">Today's Visits</span>
            </div>
            <div className="daily-ops-stat">
              <span className="daily-ops-num pending">{todayOperationsSummary.pendingCount}</span>
              <span className="daily-ops-lbl">Pending Review</span>
            </div>
            <div className="daily-ops-stat">
              <span className="daily-ops-num confirmed">{todayOperationsSummary.confirmedCount}</span>
              <span className="daily-ops-lbl">Confirmed Active</span>
            </div>
            <div className="daily-ops-stat">
              <span className="daily-ops-num completed">{todayOperationsSummary.completedCount}</span>
              <span className="daily-ops-lbl">Completed Today</span>
            </div>
          </div>

          {/* Operations Controls & Status Sub-Filter Tabs */}
          <div className="appointments-controls-bar">
            <div className="appt-subfilter-tabs">
              <button
                type="button"
                className={`subfilter-btn ${appointmentStatusFilter === "all" ? "active" : ""}`}
                onClick={() => setAppointmentStatusFilter("all")}
              >
                All Visits ({adminApptsByClinic.length})
              </button>
              <button
                type="button"
                className={`subfilter-btn ${appointmentStatusFilter === "today" ? "active" : ""}`}
                onClick={() => setAppointmentStatusFilter("today")}
              >
                Today's Queue ({todayOperationsSummary.todayCount})
              </button>
              <button
                type="button"
                className={`subfilter-btn ${appointmentStatusFilter === "pending" ? "active" : ""}`}
                onClick={() => setAppointmentStatusFilter("pending")}
              >
                Pending ({todayOperationsSummary.pendingCount})
              </button>
              <button
                type="button"
                className={`subfilter-btn ${appointmentStatusFilter === "confirmed" ? "active" : ""}`}
                onClick={() => setAppointmentStatusFilter("confirmed")}
              >
                Confirmed ({todayOperationsSummary.confirmedCount})
              </button>
              <button
                type="button"
                className={`subfilter-btn ${appointmentStatusFilter === "completed" ? "active" : ""}`}
                onClick={() => setAppointmentStatusFilter("completed")}
              >
                Completed
              </button>
              <button
                type="button"
                className={`subfilter-btn ${appointmentStatusFilter === "inactive" ? "active" : ""}`}
                onClick={() => setAppointmentStatusFilter("inactive")}
              >
                Cancelled / No-Show
              </button>
            </div>

            <div className="appt-search-input-wrap">
              <MagnifyingGlass size={15} className="search-icon-inside" />
              <input
                type="text"
                className="appt-search-input"
                placeholder="Search patient, phone, or reference…"
                value={appointmentSearchQuery}
                onChange={(e) => setAppointmentSearchQuery(e.target.value)}
              />
              {appointmentSearchQuery && (
                <button
                  type="button"
                  className="clear-search-btn"
                  onClick={() => setAppointmentSearchQuery("")}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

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

                    {app.status === "confirmed" && (() => {
                      const isNoShowEligible = Boolean(
                        app.scheduled_start_at &&
                        new Date(app.scheduled_start_at).getTime() + 15 * 60 * 1000 <= Date.now()
                      );
                      return (
                        <>
                          <button
                            className="button button-outline button-small"
                            type="button"
                            title={
                              isNoShowEligible
                                ? "Record patient absence for this visit"
                                : "No-show can be recorded only 15 minutes after scheduled start"
                            }
                            onClick={() => onStaffAction(app.id, "no-show")}
                            disabled={actionLoading === app.id || !isNoShowEligible}
                          >
                            Mark No-Show
                          </button>
                          {onCancelAppointment && (
                            <button
                              className="button button-outline button-small"
                              type="button"
                              onClick={() => setCancelPromptApptId(app.id)}
                              disabled={actionLoading === app.id}
                            >
                              Cancel on Behalf of Clinic
                            </button>
                          )}
                        </>
                      );
                    })()}

                    {(app.status === "pending" || app.status === "confirmed") && (
                      <button
                        className="button button-outline button-small"
                        type="button"
                        onClick={() => handleOpenReassignModal(app)}
                        disabled={actionLoading === app.id}
                        title="Reassign appointment to another affiliated doctor"
                      >
                        <ArrowsClockwise size={15} /> Reassign Doctor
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

          {/* Modal for Reassigning Doctor */}
          {reassignModalAppt && (
            <div
              className="auth-modal-overlay"
              role="dialog"
              aria-modal="true"
              aria-labelledby="reassign-modal-title"
              style={{ zIndex: 1000 }}
            >
              <div className="auth-card" style={{ maxWidth: "480px", width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                  <h3 id="reassign-modal-title" style={{ margin: 0, fontSize: "17px" }}>Reassign Appointment Doctor</h3>
                  <button
                    type="button"
                    className="button button-outline button-small"
                    style={{ padding: "4px 8px" }}
                    onClick={() => setReassignModalAppt(null)}
                  >
                    ✕
                  </button>
                </div>
                <p style={{ fontSize: "12px", color: "#6a7d8c", margin: "0 0 14px 0" }}>
                  Reassign booking <strong>{reassignModalAppt.booking_reference}</strong> ({new Intl.DateTimeFormat("en-IN", {
                    timeZone: reassignModalAppt.clinic_timezone || "Asia/Kolkata",
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(reassignModalAppt.scheduled_start_at))}) to another active, affiliated doctor.
                </p>

                {reassignError && (
                  <p className="booking-feedback error" role="alert" style={{ marginBottom: "12px" }}>
                    {reassignError}
                  </p>
                )}

                {reassignSuccess && (
                  <p className="booking-feedback success" role="status" style={{ marginBottom: "12px" }}>
                    {reassignSuccess}
                  </p>
                )}

                <form onSubmit={handleExecuteReassign} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div>
                    <label htmlFor="reassign-doc-select" style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                      Target Doctor
                    </label>
                    <CustomDropdown
                      id="reassign-doc-select"
                      value={reassignDoctorId}
                      searchable
                      ariaLabel="Select target doctor for reassignment"
                      onChange={(val) => setReassignDoctorId(val)}
                      options={roster
                        .filter((d) => d.is_active && d.verification_status === "approved" && (selectedClinicId === "all" || d.clinic_id === selectedClinicId))
                        .map((d) => ({
                          value: d.doctor_id,
                          label: `${d.doctor_full_name} (${d.professional_title || "Practitioner"}) · ${d.clinic_name}`,
                        }))}
                    />
                  </div>

                  <div>
                    <label htmlFor="reassign-reason-input" style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "4px" }}>
                      Reason for Reassignment (Audit required)
                    </label>
                    <textarea
                      id="reassign-reason-input"
                      rows="3"
                      required
                      maxLength="1000"
                      placeholder="e.g. Primary doctor on unexpected clinical leave; reassigned to available on-duty specialist."
                      value={reassignReason}
                      onChange={(e) => setReassignReason(e.target.value)}
                      style={{ width: "100%", padding: "8px", resize: "vertical" }}
                    />
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "10px" }}>
                    <button
                      type="button"
                      className="button button-outline button-small"
                      onClick={() => setReassignModalAppt(null)}
                      disabled={reassignLoading}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="button button-primary button-small"
                      disabled={reassignLoading}
                    >
                      {reassignLoading ? "Reassigning…" : "Confirm Reassignment"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 5: PATIENTS DIRECTORY */}
      {activeTab === "patients" && (
        <section className="admin-tab-content">
          <div className="affiliation-review-heading">
            <div>
              <span className="section-kicker">PATIENT DIRECTORY</span>
              <h3>Clinic Patients</h3>
            </div>
            <span>
              {patientsTotal} registered patient{patientsTotal === 1 ? "" : "s"}
            </span>
          </div>

          <p className="section-description">
            Patients who have scheduled visits at your administered clinics. Search by name, email, or phone number to view appointment history and visit counts.
          </p>

          {/* Search and Clinic Filter Bar */}
          <div className="appointments-filter-bar patient-directory-filter-bar">
            <form
              className="patient-search-form"
              onSubmit={(e) => {
                e.preventDefault();
                setPatientsPage(1);
                void loadPatients(1, patientsSearchInput, selectedClinicId);
              }}
              style={{ display: "flex", gap: "8px", flex: 1, maxWidth: "480px" }}
            >
              <div style={{ position: "relative", flex: 1 }}>
                <input
                  type="search"
                  placeholder="Search by name, email, or phone…"
                  value={patientsSearchInput}
                  onChange={(e) => setPatientsSearchInput(e.target.value)}
                  className="clinic-filter-select"
                  style={{ width: "100%", paddingLeft: "34px" }}
                />
                <MagnifyingGlass
                  size={16}
                  style={{
                    position: "absolute",
                    left: "10px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--text-muted)",
                  }}
                />
              </div>
              <button className="button button-small button-primary" type="submit" disabled={patientsLoading}>
                Search
              </button>
              {patientsSearchInput && (
                <button
                  className="button button-small button-outline"
                  type="button"
                  onClick={() => {
                    setPatientsSearchInput("");
                    setPatientsPage(1);
                    void loadPatients(1, "", selectedClinicId);
                  }}
                >
                  Clear
                </button>
              )}
            </form>

            {adminClinics.length > 1 && (
              <div className="clinic-spec-label" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span>Clinic:</span>
                <CustomDropdown
                  className="clinic-filter-select"
                  value={selectedClinicId}
                  ariaLabel="Filter patients by clinic"
                  onChange={(nextId) => {
                    setSelectedClinicId(nextId);
                    setPatientsPage(1);
                    void loadPatients(1, patientsSearchInput, nextId);
                  }}
                  options={[
                    { value: "all", label: "All Administered Clinics" },
                    ...adminClinics.map((c) => ({
                      value: c.id,
                      label: `${c.name} · ${c.city}`,
                    })),
                  ]}
                />
              </div>
            )}
          </div>

          {/* Error State */}
          {patientsError && (
            <p className="booking-feedback error" role="alert">
              {patientsError}
            </p>
          )}

          {/* Loading State */}
          {patientsLoading && (
            <p className="appointment-state">Loading patient directory…</p>
          )}

          {/* Empty State */}
          {!patientsLoading && !patientsError && patients.length === 0 && (
            <div className="empty-discovery-state">
              <CheckCircle size={36} color="#159b8a" />
              <p>
                {patientsSearchInput
                  ? "No patients matched your search criteria."
                  : "No patients have booked appointments at this clinic yet."}
              </p>
            </div>
          )}

          {/* Patients Table */}
          {!patientsLoading && patients.length > 0 && (
            <>
              <div className="patient-directory-table-container" style={{ overflowX: "auto" }}>
                <table className="patient-directory-table" style={{ width: "100%", borderCollapse: "collapse", marginTop: "12px" }}>
                  <thead>
                    <tr style={{ textAlign: "left", borderBottom: "2px solid var(--border-color)", fontSize: "13px", color: "var(--text-muted)" }}>
                      <th style={{ padding: "12px 14px" }}>Patient Name</th>
                      <th style={{ padding: "12px 14px" }}>Email Address</th>
                      <th style={{ padding: "12px 14px" }}>Phone Number</th>
                      <th style={{ padding: "12px 14px", textAlign: "center" }}>Clinic Appointments</th>
                      <th style={{ padding: "12px 14px" }}>Most Recent Visit</th>
                      <th style={{ padding: "12px 14px", textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {patients.map((p) => (
                      <tr
                        key={p.id}
                        style={{
                          borderBottom: "1px solid var(--border-color)",
                          background: "var(--surface-card)",
                        }}
                      >
                        <td style={{ padding: "14px", fontWeight: "600", color: "var(--color-primary)" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <div
                              style={{
                                width: "32px",
                                height: "32px",
                                borderRadius: "50%",
                                background: "var(--color-primary-tint)",
                                color: "var(--color-primary)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: "700",
                                fontSize: "13px",
                              }}
                            >
                              {(p.fullName || "P").charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <div>{p.fullName || "Unknown Patient"}</div>
                              <small style={{ fontSize: "11px", color: "var(--text-muted)", fontFamily: "monospace" }}>
                                {p.id.slice(0, 8)}…
                              </small>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: "14px", fontSize: "13px", color: "var(--text-body)" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <EnvelopeSimple size={14} color="var(--text-muted)" />
                            <a href={`mailto:${p.email}`} style={{ color: "inherit", textDecoration: "none" }}>
                              {p.email}
                            </a>
                          </div>
                        </td>
                        <td style={{ padding: "14px", fontSize: "13px", color: "var(--text-body)" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            <Phone size={14} color="var(--text-muted)" />
                            <span>{p.phone || "—"}</span>
                          </div>
                        </td>
                        <td style={{ padding: "14px", textAlign: "center" }}>
                          <span
                            className="count-pill"
                            style={{
                              background: "var(--color-primary-tint)",
                              color: "var(--color-primary)",
                              fontWeight: "700",
                            }}
                          >
                            {p.appointmentCount} visit{p.appointmentCount === 1 ? "" : "s"}
                          </span>
                        </td>
                        <td style={{ padding: "14px", fontSize: "13px", color: "var(--text-body)" }}>
                          {p.lastAppointmentDate ? (
                            new Intl.DateTimeFormat("en-IN", {
                              dateStyle: "medium",
                              timeStyle: "short",
                            }).format(new Date(p.lastAppointmentDate))
                          ) : (
                            "—"
                          )}
                        </td>
                        <td style={{ padding: "14px", textAlign: "right" }}>
                          <button
                            type="button"
                            className="button button-small button-outline"
                            onClick={() => void loadPatientHistory(p.id)}
                            title={`View appointment history for ${p.fullName || "patient"}`}
                          >
                            View History
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              {patientsTotalPages > 1 && (
                <div
                  className="patient-pagination-bar"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: "20px",
                    paddingTop: "16px",
                    borderTop: "1px solid var(--border-color)",
                    flexWrap: "wrap",
                    gap: "12px",
                  }}
                >
                  <span style={{ fontSize: "13px", color: "var(--text-muted)" }}>
                    Showing page {patientsPage} of {patientsTotalPages} ({patientsTotal} total patients)
                  </span>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      className="button button-small button-outline"
                      type="button"
                      disabled={patientsPage <= 1 || patientsLoading}
                      onClick={() => {
                        const prevPage = patientsPage - 1;
                        setPatientsPage(prevPage);
                        void loadPatients(prevPage, patientsSearchInput, selectedClinicId);
                      }}
                    >
                      Previous
                    </button>
                    <button
                      className="button button-small button-outline"
                      type="button"
                      disabled={patientsPage >= patientsTotalPages || patientsLoading}
                      onClick={() => {
                        const nextPage = patientsPage + 1;
                        setPatientsPage(nextPage);
                        void loadPatients(nextPage, patientsSearchInput, selectedClinicId);
                      }}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Patient Appointment History Modal */}
          {selectedPatientId && (
            <div
              className="patient-history-modal-overlay"
              role="dialog"
              aria-modal="true"
              aria-labelledby="patient-history-title"
              onClick={(e) => {
                if (e.target === e.currentTarget) closePatientHistory();
              }}
            >
              <div className="patient-history-modal">
                <div className="patient-history-header">
                  <div>
                    <span className="section-kicker">PATIENT RECORD & APPOINTMENT HISTORY</span>
                    <h3 id="patient-history-title" style={{ margin: 0 }}>
                      {patientHistoryData?.patient?.fullName || (patientHistoryLoading ? "Loading Patient Record…" : "Patient History")}
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="button button-outline button-small patient-history-close-btn"
                    onClick={closePatientHistory}
                    aria-label="Close dialog"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="patient-history-body">
                  {patientHistoryLoading && (
                    <div className="patient-history-loading">
                      <ArrowsClockwise size={28} className="spin-icon" />
                      <p>Loading patient appointment history…</p>
                    </div>
                  )}

                  {patientHistoryError && (
                    <div className="booking-feedback error" role="alert" style={{ margin: "16px 0" }}>
                      <p>{patientHistoryError}</p>
                      <button
                        type="button"
                        className="button button-small button-outline"
                        onClick={() => void loadPatientHistory(selectedPatientId)}
                        style={{ marginTop: "8px" }}
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {!patientHistoryLoading && !patientHistoryError && patientHistoryData && (
                    <>
                      {/* Patient Overview Card */}
                      <div className="patient-overview-card">
                        <div className="patient-overview-item">
                          <span className="patient-overview-label">Full Name</span>
                          <span className="patient-overview-val">{patientHistoryData.patient.fullName || "—"}</span>
                        </div>
                        <div className="patient-overview-item">
                          <span className="patient-overview-label">Email Address</span>
                          <span className="patient-overview-val">{patientHistoryData.patient.email || "—"}</span>
                        </div>
                        <div className="patient-overview-item">
                          <span className="patient-overview-label">Phone Number</span>
                          <span className="patient-overview-val">{patientHistoryData.patient.phone || "—"}</span>
                        </div>
                        <div className="patient-overview-item">
                          <span className="patient-overview-label">Registered Since</span>
                          <span className="patient-overview-val">
                            {patientHistoryData.patient.createdAt
                              ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(patientHistoryData.patient.createdAt))
                              : "—"}
                          </span>
                        </div>
                      </div>

                      {/* Summary Metrics */}
                      <div className="patient-summary-metrics">
                        <div className="patient-metric-pill total">
                          <span className="metric-number">{patientHistoryData.summary.total}</span>
                          <span className="metric-label">Total Visits</span>
                        </div>
                        <div className="patient-metric-pill confirmed">
                          <span className="metric-number">{patientHistoryData.summary.confirmed}</span>
                          <span className="metric-label">Confirmed</span>
                        </div>
                        <div className="patient-metric-pill pending">
                          <span className="metric-number">{patientHistoryData.summary.pending}</span>
                          <span className="metric-label">Pending</span>
                        </div>
                        <div className="patient-metric-pill completed">
                          <span className="metric-number">{patientHistoryData.summary.completed}</span>
                          <span className="metric-label">Completed</span>
                        </div>
                        <div className="patient-metric-pill cancelled">
                          <span className="metric-number">{patientHistoryData.summary.cancelled}</span>
                          <span className="metric-label">Cancelled</span>
                        </div>
                        <div className="patient-metric-pill no_show">
                          <span className="metric-number">{patientHistoryData.summary.no_show}</span>
                          <span className="metric-label">No-Show</span>
                        </div>
                      </div>

                      {/* Chronological Appointment Timeline */}
                      <div className="patient-history-timeline-section">
                        <h4 style={{ margin: "20px 0 12px", fontSize: "15px", color: "var(--color-primary)" }}>
                          Administered Clinic Appointments ({patientHistoryData.appointments.length})
                        </h4>

                        {patientHistoryData.appointments.length === 0 ? (
                          <p className="no-data" style={{ padding: "24px 0", textAlign: "center", color: "var(--text-muted)" }}>
                            No appointments found for this patient at your administered clinics.
                          </p>
                        ) : (
                          <div className="patient-timeline-list">
                            {patientHistoryData.appointments.map((appt) => (
                              <div key={appt.id} className={`patient-timeline-card status-border-${appt.status}`}>
                                <div className="patient-timeline-header">
                                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                    <span className={`status-badge status-${appt.status}`}>
                                      {appt.status.replace("_", " ").toUpperCase()}
                                    </span>
                                    <span className="appt-reference" style={{ fontWeight: 600, fontSize: "13px" }}>
                                      #{appt.bookingReference}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    className="button button-small button-outline"
                                    onClick={() => {
                                      closePatientHistory();
                                      setActiveTab("appointments");
                                    }}
                                    title="Inspect appointment in supervision tab"
                                  >
                                    View in Supervision
                                  </button>
                                </div>

                                <div className="patient-timeline-grid">
                                  <div>
                                    <span className="detail-label">Clinic:</span> {appt.clinicName || "—"}
                                  </div>
                                  <div>
                                    <span className="detail-label">Doctor:</span> {appt.doctorName || "—"}{" "}
                                    {appt.specializationName ? `(${appt.specializationName})` : ""}
                                  </div>
                                  <div style={{ gridColumn: "1 / -1" }}>
                                    <span className="detail-label">Schedule:</span>{" "}
                                    {appt.scheduledStartAt
                                      ? `${new Intl.DateTimeFormat("en-IN", {
                                          dateStyle: "medium",
                                          timeStyle: "short",
                                        }).format(new Date(appt.scheduledStartAt))} – ${new Intl.DateTimeFormat("en-IN", {
                                          timeStyle: "short",
                                        }).format(new Date(appt.scheduledEndAt))}`
                                      : "—"}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>

                <div className="patient-history-footer">
                  <button
                    type="button"
                    className="button button-outline button-small"
                    onClick={closePatientHistory}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 6: ANALYTICS BREAKDOWN */}
      {activeTab === "analytics" && (
        <section className="admin-tab-content">
          <ClinicAdminAnalyticsPanel adminClinics={adminClinics} />
        </section>
      )}
    </div>
  );
}
