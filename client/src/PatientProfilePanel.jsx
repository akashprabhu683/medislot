import { useEffect, useState } from "react";
import { fetchPatientProfile, savePatientProfile } from "./lib/patientProfileApi.js";
import {
  CheckCircle,
  EnvelopeSimple,
  FloppyDisk,
  User,
  Warning,
  X,
} from "@phosphor-icons/react";

export default function PatientProfilePanel({ user, onProfileUpdated, onClose }) {
  const [profile, setProfile] = useState(null);
  const [fullName, setFullName] = useState(() => user?.user_metadata?.full_name || "");
  const [phoneE164, setPhoneE164] = useState(
    () => user?.user_metadata?.phone_e164 || user?.user_metadata?.phone || "",
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function loadProfile() {
      setLoading(true);
      setError("");
      try {
        const profileData = await fetchPatientProfile();
        if (cancelled) return;
        if (profileData) {
          setProfile(profileData);
          if (profileData.fullName) setFullName(profileData.fullName);
          if (profileData.phoneE164) setPhoneE164(profileData.phoneE164);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Failed to load patient profile.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadProfile();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage("");
    setError("");

    const trimmedName = fullName.trim();
    const trimmedPhone = phoneE164.trim();

    if (!trimmedName) {
      setError("Please enter your full name.");
      return;
    }
    if (!/^\+[1-9][0-9]{7,14}$/.test(trimmedPhone)) {
      setError("Please enter a valid phone number in E.164 format (e.g. +919876543210).");
      return;
    }

    setSaving(true);
    try {
      const updated = await savePatientProfile({
        fullName: trimmedName,
        phoneE164: trimmedPhone,
      });

      const resolvedName = updated?.fullName ?? trimmedName;
      const resolvedPhone = updated?.phoneE164 ?? trimmedPhone;
      setMessage("Profile updated successfully!");
      setProfile((prev) => ({
        ...prev,
        ...(updated && typeof updated === "object" ? updated : {}),
        fullName: resolvedName,
        phoneE164: resolvedPhone,
      }));
      if (typeof onProfileUpdated === "function") {
        onProfileUpdated({ fullName: resolvedName, phoneE164: resolvedPhone });
      }
    } catch (err) {
      setError(err?.message || "Failed to update profile. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="patient-profile-card" id="patient-profile-section">
      <div className="patient-profile-header">
        <div className="patient-profile-title">
          <div className="patient-avatar-circle">
            <User size={24} weight="bold" />
          </div>
          <div>
            <h3>Patient Profile</h3>
            <p className="patient-profile-subtitle">
              Manage your personal information and contact details for appointment coordination.
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            className="button button-outline button-small"
            onClick={onClose}
            aria-label="Close profile panel"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {loading && <p className="appointment-state">Loading profile details…</p>}
      {error && (
        <p className="booking-feedback error" role="alert">
          <Warning size={16} /> {error}
        </p>
      )}
      {message && (
        <p className="booking-feedback success" role="status">
          <CheckCircle size={16} /> {message}
        </p>
      )}

      {!loading && (
        <form onSubmit={handleSubmit} className="patient-profile-form">
          <div className="profile-form-grid">
            <div className="form-group">
              <label htmlFor="patient-profile-name">
                Full Name <span className="required-star">*</span>
              </label>
              <input
                id="patient-profile-name"
                type="text"
                required
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. John Doe"
                disabled={saving}
              />
              <small className="field-hint">Your legal name as it should appear on clinic appointments.</small>
            </div>

            <div className="form-group">
              <label htmlFor="patient-profile-phone">
                Contact Phone (E.164) <span className="required-star">*</span>
              </label>
              <input
                id="patient-profile-phone"
                type="tel"
                required
                value={phoneE164}
                onChange={(e) => setPhoneE164(e.target.value)}
                placeholder="+919876543210"
                disabled={saving}
              />
              <small className="field-hint">Include country code (e.g. +91 for India, +1 for US/Canada).</small>
            </div>

            <div className="form-group full-width">
              <label htmlFor="patient-profile-email">
                Registered Account Email
              </label>
              <div className="read-only-email-box">
                <EnvelopeSimple size={16} />
                <input
                  id="patient-profile-email"
                  type="email"
                  readOnly
                  disabled
                  value={profile?.email || user?.email || ""}
                />
              </div>
              <small className="field-hint">
                Email address is tied to your login identity. Notification emails and booking receipts are routed here.
              </small>
            </div>
          </div>

          <div className="profile-form-actions">
            <button
              type="submit"
              className="button button-primary"
              disabled={saving}
            >
              <FloppyDisk size={16} />
              {saving ? "Saving…" : "Save Profile Changes"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
