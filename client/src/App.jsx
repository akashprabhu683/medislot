import { useEffect, useState } from 'react'
import { isSupabaseConfigured, supabase } from './lib/supabase.js'
import { apiRequest, publicApiRequest } from './lib/api.js'
import ScheduleManagementPanel from './ScheduleManagementPanel.jsx'
import ClinicAdminAnalyticsPanel from './ClinicAdminAnalyticsPanel.jsx'
import DoctorDashboardPanel from './DoctorDashboardPanel.jsx'
import {
  ArrowCounterClockwise,
  ArrowRight,
  CalendarCheck,
  CaretDown,
  CheckCircle,
  Clock,
  EnvelopeSimple,
  FirstAidKit,
  Heartbeat,
  MagnifyingGlass,
  MapPin,
  Phone,
  ShieldCheck,
  Stethoscope,
  Tag,
  VideoCamera,
} from '@phosphor-icons/react'
import './App.css'

const specialties = [
  { name: 'General Medicine', detail: 'Primary care and everyday health concerns', icon: FirstAidKit },
  { name: 'Cardiology', detail: 'Heart and cardiovascular care', icon: Heartbeat },
  { name: 'Dermatology', detail: 'Skin, hair and nail consultations', icon: FirstAidKit },
  { name: 'Pediatrics', detail: 'Infant, child and adolescent health', icon: Stethoscope },
]

function getLocalDateValue() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

const benefits = [
  { icon: ShieldCheck, title: 'Verified care providers', description: 'Clinic and doctor information designed to be clear and trustworthy.' },
  { icon: CalendarCheck, title: 'Convenient appointments', description: 'Find a suitable clinic and choose an appointment time that works.' },
  { icon: Clock, title: 'Less waiting, more clarity', description: 'Keep appointment details and updates together in one place.' },
]

function App() {
  const [specialty, setSpecialty] = useState('')
  const [location, setLocation] = useState('')
  const [searchMessage, setSearchMessage] = useState('')
  const [searchDate, setSearchDate] = useState(getLocalDateValue)
  const [searchResults, setSearchResults] = useState([])
  const [availableSpecializations, setAvailableSpecializations] = useState([])
  const [initialLoading, setInitialLoading] = useState(true)
  const [discoveryError, setDiscoveryError] = useState('')
  const [searchLoading, setSearchLoading] = useState(false)
  const [availabilityByService, setAvailabilityByService] = useState({})
  const [availabilityLoading, setAvailabilityLoading] = useState('')
  const [bookingLoading, setBookingLoading] = useState('')
  const [bookingMessage, setBookingMessage] = useState('')
  const [myAppointments, setMyAppointments] = useState([])
  const [canCancelAppointments, setCanCancelAppointments] = useState(false)
  const [appointmentActor, setAppointmentActor] = useState({ isPatient: false, isDoctor: false, isClinicAdmin: false })
  const [pendingAffiliations, setPendingAffiliations] = useState([])
  const [affiliationsLoading, setAffiliationsLoading] = useState(false)
  const [affiliationActionLoading, setAffiliationActionLoading] = useState('')
  const [affiliationMessage, setAffiliationMessage] = useState('')
  const [doctorApplyOpen, setDoctorApplyOpen] = useState(false)
  const [doctorApplyLoading, setDoctorApplyLoading] = useState(false)
  const [doctorApplyMessage, setDoctorApplyMessage] = useState('')
  const [doctorDirectoryOptions, setDoctorDirectoryOptions] = useState({ clinics: [], specializations: [] })
  const [doctorApplyForm, setDoctorApplyForm] = useState({ fullName: '', phoneE164: '', professionalTitle: '', bio: '', clinicId: '', specializationId: '', serviceName: 'General Consultation' })
  const [appointmentsLoading, setAppointmentsLoading] = useState(false)
  const [appointmentsError, setAppointmentsError] = useState('')
  const [appointmentActionLoading, setAppointmentActionLoading] = useState('')
  const [appointmentActionMessage, setAppointmentActionMessage] = useState('')
  const [authMode, setAuthMode] = useState('')
  const [authEmail, setAuthEmail] = useState('')
  const [authFullName, setAuthFullName] = useState('')
  const [authPhone, setAuthPhone] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authPasswordConfirm, setAuthPasswordConfirm] = useState('')
  const [authMessage, setAuthMessage] = useState('')
  const [authError, setAuthError] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [user, setUser] = useState(null)
  const [doctorProfile, setDoctorProfile] = useState(null)
  const [doctorAffiliations, setDoctorAffiliations] = useState([])

  useEffect(() => {
    let active = true
    async function loadInitialDiscovery() {
      setInitialLoading(true)
      setDiscoveryError('')
      try {
        const result = await publicApiRequest('/api/v1/discovery')
        if (!active) return
        const clinics = result.clinics ?? []
        setSearchResults(clinics)
        setAvailableSpecializations(result.specializations ?? [])
        setDoctorDirectoryOptions({
          clinics,
          specializations: result.specializations ?? [],
        })
      } catch (error) {
        if (!active) return
        setDiscoveryError(error.message || 'Unable to connect to the clinic directory.')
      } finally {
        if (active) setInitialLoading(false)
      }
    }
    void loadInitialDiscovery()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!supabase) return undefined
    let active = true
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) setAuthError(error.message)
      setUser(data.session?.user ?? null)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null)
      if (event === 'PASSWORD_RECOVERY') {
        setAuthMode('update-password')
        setAuthEmail(session?.user?.email ?? '')
        setAuthPassword('')
        setAuthPasswordConfirm('')
        setAuthMessage('')
        setAuthError('')
      }
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!user) return undefined
    let active = true

    async function loadAppointments() {
      setAppointmentsLoading(true)
      setAppointmentsError('')
      try {
        const result = await apiRequest('/api/v1/appointments/mine')
        if (active) {
          setMyAppointments(result.appointments ?? [])
          setCanCancelAppointments(Boolean(result.canCancel))
          setAppointmentActor(result.actor ?? { isPatient: false, isDoctor: false, isClinicAdmin: false })
        }
      } catch (error) {
        if (active) setAppointmentsError(error.message || 'Appointments could not be loaded.')
      } finally {
        if (active) setAppointmentsLoading(false)
      }
    }

    void loadAppointments()
    return () => { active = false }
  }, [user])

  useEffect(() => {
    if (!user || !appointmentActor.isClinicAdmin) return undefined
    let active = true

    async function loadPendingAffiliations() {
      setAffiliationsLoading(true)
      try {
        const result = await apiRequest('/api/v1/doctor-affiliations/pending')
        if (active) setPendingAffiliations(result.affiliations ?? [])
      } catch (error) {
        if (active) setAffiliationMessage(error.message || 'Doctor requests could not be loaded.')
      } finally {
        if (active) setAffiliationsLoading(false)
      }
    }

    void loadPendingAffiliations()
    return () => { active = false }
  }, [user, appointmentActor.isClinicAdmin])

  useEffect(() => {
    if (!user || !appointmentActor.isDoctor) {
      setDoctorProfile(null)
      setDoctorAffiliations([])
      return undefined
    }
    let active = true

    async function loadDoctorAffiliations() {
      try {
        const result = await apiRequest('/api/v1/doctor-affiliations/mine')
        if (active && result?.isDoctor) {
          setDoctorProfile(result.doctor)
          setDoctorAffiliations(result.affiliations ?? [])
        }
      } catch {
        // Handled silently
      }
    }

    void loadDoctorAffiliations()
    return () => { active = false }
  }, [user, appointmentActor.isDoctor])

  function openAuth(mode) {
    setAuthMode(mode)
    setAuthMessage('')
    setAuthError('')
    setAuthPassword('')
    setAuthPasswordConfirm('')
    setAuthFullName('')
    setAuthPhone('')
  }

  async function handleAuthSubmit(event) {
    event.preventDefault()
    if (!supabase || authLoading) return
    setAuthLoading(true)
    setAuthMessage('')
    setAuthError('')
    try {
      if (authMode === 'profile-setup') {
        const { error } = await supabase.rpc('bootstrap_patient_profile', {
          p_full_name: authFullName.trim(),
          p_phone_e164: authPhone.trim(),
        })
        if (error) throw error
        setAuthMessage('Your patient profile is ready. You can now use MEDISLOT booking features.')
        setAuthMode('')
      } else if (authMode === 'update-password') {
        if (authPassword !== authPasswordConfirm) {
          throw new Error('The passwords do not match.')
        }
        const { error } = await supabase.auth.updateUser({ password: authPassword })
        if (error) throw error
        setAuthMessage('Your password has been changed. You can now sign in to MEDISLOT using your new password.')
        setAuthPassword('')
        setAuthPasswordConfirm('')
      } else if (authMode === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(authEmail.trim(), {
          redirectTo: window.location.origin,
        })
        if (error) throw error
        setAuthMessage('If an account is registered with this email, you will receive a password-reset link shortly. Open the email to continue. You can close this window after requesting the link.')
      } else if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: authEmail.trim(),
          password: authPassword,
          options: {
            emailRedirectTo: window.location.origin,
            data: { full_name: authFullName.trim(), phone_e164: authPhone.trim() },
          },
        })
        if (error) throw error
        if (data.session) {
          const { error: bootstrapError } = await supabase.rpc('bootstrap_patient_profile', {
            p_full_name: authFullName.trim(),
            p_phone_e164: authPhone.trim(),
          })
          if (bootstrapError) throw bootstrapError
          setAuthMessage('Your MEDISLOT account and patient profile are ready. You are now signed in.')
          setAuthMode('')
        } else {
          setAuthMessage('Almost there. We have sent a verification link to your email address. Open that message to verify your email, then return to MEDISLOT and sign in.')
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email: authEmail.trim(), password: authPassword })
        if (error) throw error
        const metadata = data.user?.user_metadata ?? {}
        if (metadata.full_name && metadata.phone_e164) {
          const { error: bootstrapError } = await supabase.rpc('bootstrap_patient_profile', {
            p_full_name: metadata.full_name,
            p_phone_e164: metadata.phone_e164,
          })
          if (bootstrapError) throw bootstrapError
          setAuthMessage('You are signed in to MEDISLOT.')
          setAuthMode('')
        } else {
          setAuthFullName(metadata.full_name ?? '')
          setAuthPhone(metadata.phone_e164 ?? '')
          setAuthMode('profile-setup')
          setAuthMessage('')
        }
      }
      setAuthPassword('')
    } catch (error) {
      const errorMessage = error.message || 'Authentication failed. Please try again.'
      const normalizedError = errorMessage.toLowerCase()
      if (
        authMode === 'reset' &&
        (normalizedError.includes('email rate limit exceeded') ||
          normalizedError.includes('over_email_send_rate_limit') ||
          error.status === 429)
      ) {
        setAuthError(
          'MEDISLOT has temporarily reached its email sending limit. Please wait before requesting another reset link. If you need frequent testing, the project administrator can configure a custom email provider in Supabase.'
        )
      } else {
        setAuthError(errorMessage)
      }
    } finally {
      setAuthLoading(false)
    }
  }

  async function handleSignOut() {
    if (!supabase) return
    setAuthError('')
    const { error } = await supabase.auth.signOut()
    if (error) setAuthError(error.message)
    else setAuthMessage('You have been signed out.')
  }

  async function performSearch(overrideSpecialty, overrideLocation) {
    if (searchLoading) return
    const activeSpecialty = overrideSpecialty !== undefined ? overrideSpecialty : specialty
    const activeLocation = overrideLocation !== undefined ? overrideLocation : location
    setSearchLoading(true)
    setSearchMessage('')
    setBookingMessage('')
    setDiscoveryError('')
    setAvailabilityByService({})
    try {
      const params = new URLSearchParams()
      if (activeSpecialty.trim()) params.set('specialty', activeSpecialty.trim())
      if (activeLocation.trim()) params.set('city', activeLocation.trim())
      const query = params.toString()
      const result = await publicApiRequest(`/api/v1/discovery${query ? `?${query}` : ''}`)
      const clinics = result.clinics ?? []
      setSearchResults(clinics)
      if (result.specializations?.length) {
        setAvailableSpecializations(result.specializations)
      }
      const doctorCount = clinics.reduce((total, clinic) => total + (clinic.doctors?.length ?? 0), 0)
      if (activeSpecialty.trim() || activeLocation.trim()) {
        setSearchMessage(
          clinics.length
            ? `Found ${clinics.length} clinic(s) matching your criteria.`
            : 'No clinics match those filters. Clear filters to view all clinics.',
        )
      }
    } catch (error) {
      setSearchResults([])
      setSearchMessage(error.message || 'Clinic search is temporarily unavailable.')
    } finally {
      setSearchLoading(false)
    }
  }

  function handleSearch(event) {
    if (event) event.preventDefault()
    performSearch()
  }

  function handleResetFilters() {
    setSpecialty('')
    setLocation('')
    performSearch('', '')
  }

  async function handleCheckSlots(serviceId) {
    setAvailabilityLoading(serviceId)
    try {
      const params = new URLSearchParams({ serviceId, date: searchDate })
      const result = await publicApiRequest(`/api/v1/availability?${params.toString()}`)
      setAvailabilityByService((current) => ({ ...current, [serviceId]: result.slots ?? [] }))
    } catch (error) {
      setBookingMessage(error.message || 'Availability could not be loaded.')
    } finally {
      setAvailabilityLoading('')
    }
  }

  async function openDoctorApplication() {
    setDoctorApplyOpen(true)
    setDoctorApplyMessage('')
    setDoctorApplyForm((current) => ({
      ...current,
      fullName: current.fullName || user?.user_metadata?.full_name || '',
      phoneE164: current.phoneE164 || user?.user_metadata?.phone_e164 || '',
    }))
    if (doctorDirectoryOptions.clinics.length > 0) return
    try {
      const result = await publicApiRequest('/api/v1/discovery')
      setDoctorDirectoryOptions({
        clinics: result.clinics ?? [],
        specializations: result.specializations ?? [],
      })
    } catch (error) {
      setDoctorApplyMessage(error.message || 'Clinic options could not be loaded.')
    }
  }

  async function handleDoctorApplicationSubmit(eventOrPayload) {
    if (eventOrPayload && eventOrPayload.preventDefault) {
      eventOrPayload.preventDefault()
    }
    if (doctorApplyLoading) return
    setDoctorApplyLoading(true)
    setDoctorApplyMessage('')
    try {
      const payload = eventOrPayload && !eventOrPayload.preventDefault
        ? eventOrPayload
        : doctorApplyForm
      await apiRequest('/api/v1/doctors/onboard', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setDoctorApplyOpen(false)
      setDoctorApplyMessage('Doctor affiliation requested successfully. The clinic administrator will review your application.')
      const refreshed = await apiRequest('/api/v1/appointments/mine')
      setAppointmentActor(refreshed.actor ?? { isPatient: false, isDoctor: false, isClinicAdmin: false })
      try {
        const affRes = await apiRequest('/api/v1/doctor-affiliations/mine')
        if (affRes?.isDoctor) {
          setDoctorProfile(affRes.doctor)
          setDoctorAffiliations(affRes.affiliations ?? [])
        }
      } catch {
        // Silently continue
      }
    } catch (error) {
      setDoctorApplyMessage(error.message || 'Doctor onboarding could not be submitted.')
    } finally {
      setDoctorApplyLoading(false)
    }
  }

  async function handleAffiliationReview(affiliationId, decision) {
    if (affiliationActionLoading) return
    setAffiliationActionLoading(affiliationId)
    setAffiliationMessage('')
    try {
      await apiRequest(`/api/v1/doctor-affiliations/${affiliationId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      })
      setAffiliationMessage(decision === 'approved'
        ? 'Doctor affiliation approved. The doctor can now appear in clinic discovery.'
        : 'Doctor affiliation rejected.')
      const result = await apiRequest('/api/v1/doctor-affiliations/pending')
      setPendingAffiliations(result.affiliations ?? [])
    } catch (error) {
      setAffiliationMessage(error.message || 'The affiliation decision could not be saved.')
    } finally {
      setAffiliationActionLoading('')
    }
  }

  async function handleStaffAppointmentAction(appointmentId, action, reason) {
    if (appointmentActionLoading) return
    setAppointmentActionLoading(appointmentId)
    setAppointmentActionMessage('')
    try {
      const body = {}
      if (action === 'reject') {
        body.reason = reason || 'Rejected by clinic/doctor staff'
      }
      const result = await apiRequest(`/api/v1/appointments/${appointmentId}/${action}`, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      const labels = {
        approve: 'Appointment approved.',
        reject: 'Appointment rejected.',
        complete: 'Appointment marked completed.',
        'no-show': 'Appointment marked as no-show.',
      }
      setAppointmentActionMessage(labels[action] ?? `Appointment status: ${result.appointment_status ?? 'updated'}.`)
      const refreshed = await apiRequest('/api/v1/appointments/mine')
      setMyAppointments(refreshed.appointments ?? [])
      setCanCancelAppointments(Boolean(refreshed.canCancel))
      setAppointmentActor(refreshed.actor ?? { isPatient: false, isDoctor: false, isClinicAdmin: false })
    } catch (error) {
      setAppointmentActionMessage(error.message || 'The appointment action could not be completed.')
    } finally {
      setAppointmentActionLoading('')
    }
  }

  async function handleCancelAppointment(appointmentId) {
    if (appointmentActionLoading) return
    setAppointmentActionLoading(appointmentId)
    setAppointmentActionMessage('')
    try {
      const result = await apiRequest(`/api/v1/appointments/${appointmentId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: globalThis.crypto.randomUUID(),
          ...(appointmentActor.isClinicAdmin ? { reason: 'Cancelled by clinic administrator' } : {}),
        }),
      })
      setAppointmentActionMessage(
        result.appointment_status === 'cancelled'
          ? 'Appointment cancelled successfully.'
          : `Appointment status: ${result.appointment_status}.`,
      )
      const refreshed = await apiRequest('/api/v1/appointments/mine')
      setMyAppointments(refreshed.appointments ?? [])
      setCanCancelAppointments(Boolean(refreshed.canCancel))
      setAppointmentActor(refreshed.actor ?? { isPatient: false, isDoctor: false, isClinicAdmin: false })
    } catch (error) {
      setAppointmentActionMessage(error.message || 'The appointment could not be cancelled.')
    } finally {
      setAppointmentActionLoading('')
    }
  }

  async function handleRescheduleAppointment(appointmentId, serviceId, slot) {
    if (appointmentActionLoading) return
    setAppointmentActionLoading(appointmentId)
    setAppointmentActionMessage('')
    try {
      const result = await apiRequest(`/api/v1/appointments/${appointmentId}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({
          startAt: slot.slot_start_at,
          idempotencyKey: globalThis.crypto.randomUUID(),
        }),
      })
      setAppointmentActionMessage(
        result.appointment_status === 'pending'
          ? 'Replacement request submitted. Your current confirmed appointment remains active until the clinic approves the new slot.'
          : 'Appointment rescheduled successfully.',
      )
      setAvailabilityByService((current) => ({ ...current, [serviceId]: [] }))
      const refreshed = await apiRequest('/api/v1/appointments/mine')
      setMyAppointments(refreshed.appointments ?? [])
      setCanCancelAppointments(Boolean(refreshed.canCancel))
    } catch (error) {
      setAppointmentActionMessage(error.message || 'The appointment could not be rescheduled.')
    } finally {
      setAppointmentActionLoading('')
    }
  }

  async function handleBookSlot(serviceId, slot) {
    if (!user) {
      setAuthMessage('')
      openAuth('login')
      setBookingMessage('Sign in with your patient account to book this slot.')
      return
    }
    if (bookingLoading) return
    const requestId = `${serviceId}:${slot.slot_start_at}`
    setBookingLoading(requestId)
    setBookingMessage('')
    try {
      const result = await apiRequest('/api/v1/appointments', {
        method: 'POST',
        body: JSON.stringify({
          serviceId,
          startAt: slot.slot_start_at,
          idempotencyKey: globalThis.crypto.randomUUID(),
        }),
      })
      setBookingMessage(
        `Booking ${result.booking_reference}: ${result.appointment_status === 'pending' ? 'awaiting clinic/doctor approval' : 'confirmed'}.`,
      )
      await handleCheckSlots(serviceId)
    } catch (error) {
      setBookingMessage(error.message || 'The appointment could not be booked.')
    } finally {
      setBookingLoading('')
    }
  }

  return (
    <div className="site-shell">
      <header className="site-header">
        <a className="brand" href="#" aria-label="MEDISLOT home">
          <span className="brand-mark"><Heartbeat size={23} weight="bold" /></span>
          <span>medi<span>slot</span></span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#clinics">Clinics</a>
          <a href="#specialties">Specialities</a>
          <a href="#my-appointments">
            {appointmentActor.isDoctor ? 'Doctor Workspace' : appointmentActor.isClinicAdmin ? 'Clinic Admin' : 'My Appointments'}
          </a>
          <a href="#how-it-works">How it works</a>
        </nav>
        <div className="header-actions">
          {user ? (
            <>
              <span className="account-label" title={user.email}>{user.user_metadata?.full_name || user.email}</span>
              <button className="login-link account-button" type="button" onClick={handleSignOut}>Log out</button>
            </>
          ) : (
            <>
              <button className="login-link account-button" type="button" onClick={() => openAuth('login')}>Log in</button>
              <button className="button button-dark button-small" type="button" onClick={() => openAuth('signup')}>Get started <ArrowRight size={16} /></button>
            </>
          )}
        </div>
      </header>

      <>
      {authMode && (
        <div className="auth-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !authLoading) setAuthMode('')
        }}>
          <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
            <button className="auth-close" type="button" aria-label="Close" onClick={() => setAuthMode('')} disabled={authLoading}>×</button>
            <span className="section-kicker">MEDISLOT ACCOUNT</span>
            <h2 id="auth-title">{authMode === 'signup' ? 'Create your MEDISLOT account' : authMode === 'profile-setup' ? 'Complete your patient profile' : authMode === 'reset' ? 'Forgot your password?' : authMode === 'update-password' ? 'Set a new password' : 'Sign in to MEDISLOT'}</h2>
            <p>{authMode === 'signup' ? 'Create an account to manage your healthcare appointments in one place.' : authMode === 'profile-setup' ? 'Add your name and phone number to complete patient registration.' : authMode === 'reset' ? 'Enter the email address linked to your account. We will send instructions to reset your password.' : authMode === 'update-password' ? 'Choose a strong password for your account, then confirm it below.' : 'Enter your account details to continue.'}</p>
            {!isSupabaseConfigured && <p className="auth-notice" role="status">Authentication is not configured yet. Add the Supabase URL and publishable key to client/.env, then restart Vite.</p>}
            {!authMessage && <form onSubmit={handleAuthSubmit}>
              {authMode !== 'profile-setup' && <>
                <label htmlFor="auth-email">Email address</label>
                <input id="auth-email" type="email" autoComplete="email" required value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} />
              </>}
              {(authMode === 'signup' || authMode === 'profile-setup') && <>
                <label htmlFor="auth-full-name">Full name</label>
                <input id="auth-full-name" type="text" autoComplete="name" minLength={1} maxLength={120} required value={authFullName} onChange={(event) => setAuthFullName(event.target.value)} />
                <label htmlFor="auth-phone">Phone number (E.164 format)</label>
                <input id="auth-phone" type="tel" autoComplete="tel" placeholder="+919876543210" pattern="[+][1-9][0-9]{7,14}" required value={authPhone} onChange={(event) => setAuthPhone(event.target.value)} />
              </>}
              {(authMode === 'signup' || authMode === 'login' || authMode === 'update-password') && (
                <>
                  <label htmlFor="auth-password">Password</label>
                  <input id="auth-password" type="password" autoComplete={authMode === 'signup' || authMode === 'update-password' ? 'new-password' : 'current-password'} minLength={8} required value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} />
                  {authMode === 'update-password' && <>
                    <label htmlFor="auth-password-confirm">Confirm new password</label>
                    <input id="auth-password-confirm" type="password" autoComplete="new-password" minLength={8} required value={authPasswordConfirm} onChange={(event) => setAuthPasswordConfirm(event.target.value)} />
                  </>}
                </>
              )}
              <button className="button button-primary auth-submit" type="submit" disabled={!isSupabaseConfigured || authLoading}>
                {authLoading ? 'Please wait…' : authMode === 'signup' ? 'Create account' : authMode === 'profile-setup' ? 'Save patient profile' : authMode === 'reset' ? 'Email me a reset link' : authMode === 'update-password' ? 'Save new password' : 'Sign in'}
              </button>
            </form>}
            {authMessage && <p className="auth-success" role="status">{authMessage}</p>}
            {authError && <p className="auth-error" role="alert">{authError}</p>}
            {authMode === 'login' && <p className="auth-switch"><button type="button" onClick={() => openAuth('reset')}>Forgot password?</button></p>}
            {(authMode === 'login' || authMode === 'signup') && <p className="auth-switch">
              {authMode === 'signup' ? 'Already registered?' : "New to MEDISLOT?"}
              {' '}<button type="button" onClick={() => openAuth(authMode === 'signup' ? 'login' : 'signup')}>{authMode === 'signup' ? 'Sign in instead' : 'Create an account'}</button>
            </p>}
            {authMode === 'reset' && <p className="auth-switch"><button type="button" onClick={() => openAuth('login')}>Back to sign in</button></p>}
          </section>
        </div>
      )}
      <main>
        <section className="hero-section">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> HEALTHCARE, MADE SIMPLER</div>
            <h1>Good health starts with <span>the right appointment.</span></h1>
            <p className="hero-description">Find clinics, explore verified doctors and make your next healthcare appointment with more confidence.</p>
            <div className="hero-points">
              <span><CheckCircle size={17} weight="fill" /> Multiple clinics</span>
              <span><CheckCircle size={17} weight="fill" /> Clear appointment details</span>
            </div>
          </div>

          <div className="search-panel">
            <div className="search-panel-heading">
              <div>
                <span className="panel-kicker">FIND THE CARE YOU NEED</span>
                <h2>Search for a doctor</h2>
              </div>
              <span className="search-icon"><MagnifyingGlass size={21} /></span>
            </div>
            <form onSubmit={handleSearch}>
              <label htmlFor="specialty">Medical speciality</label>
              <div className="field-wrap">
                <Stethoscope size={19} />
                <select id="specialty" value={specialty} onChange={(event) => setSpecialty(event.target.value)}>
                  <option value="">All specialities</option>
                  {availableSpecializations.map((spec) => (
                    <option key={spec.id} value={spec.name}>{spec.name}</option>
                  ))}
                </select>
                <CaretDown className="field-caret" size={16} />
              </div>
              <label htmlFor="location">City</label>
              <div className="field-wrap">
                <MapPin size={19} />
                <input id="location" value={location} onChange={(event) => setLocation(event.target.value)} placeholder="e.g. Bengaluru, Chennai" />
              </div>
              <label htmlFor="appointment-date">Appointment date</label>
              <div className="field-wrap date-field-wrap">
                <CalendarCheck size={19} />
                <input id="appointment-date" type="date" min={getLocalDateValue()} value={searchDate} onChange={(event) => { setSearchDate(event.target.value); setAvailabilityByService({}); }} />
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="button button-primary search-button" type="submit" disabled={searchLoading}>
                  {searchLoading ? 'Searching…' : 'Find appointments'} <ArrowRight size={18} />
                </button>
                {(specialty || location) && (
                  <button className="button button-outline" type="button" onClick={handleResetFilters} title="Reset filters">
                    <ArrowCounterClockwise size={16} />
                  </button>
                )}
              </div>
              {searchMessage && <p className="search-feedback" role="status">{searchMessage}</p>}
            </form>
            <div className="search-panel-foot"><ShieldCheck size={16} /> Your healthcare journey, organised in one place.</div>
          </div>
          <div className="hero-decoration decoration-one" />
          <div className="hero-decoration decoration-two" />
        </section>

        <section className="content-section live-results-section" id="clinics" aria-labelledby="live-results-title">
          <div className="section-heading">
            <div><span className="section-kicker">LIVE CLINIC DIRECTORY</span><h2 id="live-results-title">Available care options</h2></div>
            <p>Only active clinics and verified data from the hosted database are shown.</p>
          </div>
          {initialLoading && <p className="appointment-state">Loading verified clinics and care options…</p>}
          {discoveryError && (
            <div className="booking-feedback error" role="alert">
              {discoveryError}
              <button className="button button-outline" type="button" onClick={() => performSearch()} style={{ marginLeft: '12px' }}>Retry</button>
            </div>
          )}
          {searchMessage && <p className="search-feedback" role="status">{searchMessage}</p>}
          {bookingMessage && <p className="booking-feedback" role="status">{bookingMessage}</p>}

          {!initialLoading && !searchLoading && searchResults.length === 0 && !discoveryError && (
            <div className="empty-discovery-state">
              <p className="appointment-state">No clinics match your selected filters.</p>
              <button className="button button-outline" type="button" onClick={handleResetFilters}>
                <ArrowCounterClockwise size={15} /> Reset filters & view all clinics
              </button>
            </div>
          )}

          <div className="live-clinic-list">
            {searchResults.map((clinic) => (
              <article className="live-clinic-card" key={clinic.id}>
                <div className="live-clinic-heading">
                  <div>
                    <h3>{clinic.name}</h3>
                    {clinic.description && <p className="clinic-desc">{clinic.description}</p>}
                    <p className="clinic-location">
                      <MapPin size={15} /> {[clinic.address_line1, clinic.address_line2, clinic.locality, clinic.city, clinic.state, clinic.postal_code].filter(Boolean).join(', ')}
                    </p>
                    <div className="clinic-contact-info">
                      {clinic.contact_phone && (
                        <a href={`tel:${clinic.contact_phone}`} className="clinic-contact-link">
                          <Phone size={14} /> {clinic.contact_phone}
                        </a>
                      )}
                      {clinic.contact_email && (
                        <a href={`mailto:${clinic.contact_email}`} className="clinic-contact-link">
                          <EnvelopeSimple size={14} /> {clinic.contact_email}
                        </a>
                      )}
                    </div>
                  </div>
                  <span className="clinic-timezone">{clinic.timezone}</span>
                </div>

                {clinic.specializations && clinic.specializations.length > 0 && (
                  <div className="clinic-specializations-bar">
                    <span className="clinic-spec-label"><Tag size={13} /> Available Specializations:</span>
                    <div className="clinic-spec-tags">
                      {clinic.specializations.map((spec) => (
                        <span className="clinic-spec-tag" key={spec.id}>{spec.name}</span>
                      ))}
                    </div>
                  </div>
                )}

                {clinic.doctors.length === 0 ? (
                  <div className="empty-clinic-note-box">
                    <p className="empty-clinic-note">No approved doctors are currently listed for this clinic. Once doctors are onboarded and approved, their consultation services and booking slots will appear here.</p>
                  </div>
                ) : (
                  <div className="live-doctor-list">
                    {clinic.doctors.map((doctor) => (
                      <div className="live-doctor-card" key={doctor.doctor_clinic_id}>
                        <div className="live-doctor-heading">
                          <strong>{doctor.full_name}</strong>
                          {doctor.professional_title && <span>{doctor.professional_title}</span>}
                        </div>
                        {doctor.bio && <p>{doctor.bio}</p>}
                        <div className="live-service-list">
                          {doctor.services.map((service) => (
                            <div className="live-service" key={service.id}>
                              <div>
                                <strong>{service.display_name}</strong>
                                <small>{service.duration_minutes} minutes{service.consultation_fee != null ? ` · ₹${service.consultation_fee}` : ''}</small>
                              </div>
                              <button className="button button-outline" type="button" onClick={() => handleCheckSlots(service.id)} disabled={availabilityLoading === service.id}>
                                {availabilityLoading === service.id ? 'Checking…' : 'View slots'}
                              </button>
                              {availabilityByService[service.id] && (
                                <div className="slot-list">
                                  {availabilityByService[service.id].length === 0 ? (
                                    <span className="empty-slots">No available slots on this date.</span>
                                  ) : availabilityByService[service.id].map((slot) => (
                                    <button
                                      className="slot-button"
                                      type="button"
                                      key={slot.slot_start_at}
                                      onClick={() => handleBookSlot(service.id, slot)}
                                      disabled={bookingLoading === `${service.id}:${slot.slot_start_at}`}
                                    >
                                      {new Intl.DateTimeFormat('en-IN', { timeZone: clinic.timezone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(slot.slot_start_at))}
                                      {bookingLoading === `${service.id}:${slot.slot_start_at}` ? ' · Booking…' : ' · Book'}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>

        <section className="content-section appointments-section" id="my-appointments" aria-labelledby="my-appointments-title">
          <div className="section-heading">
            <div>
              <span className="section-kicker">
                {appointmentActor.isDoctor ? 'DOCTOR WORKSPACE' : 'YOUR MEDISLOT ACTIVITY'}
              </span>
              <h2 id="my-appointments-title">
                {appointmentActor.isDoctor ? 'Doctor Workspace & Appointments' : 'Your appointments'}
              </h2>
            </div>
            <p>
              {appointmentActor.isDoctor
                ? 'Manage assigned patient appointments, consultation schedules, and clinic affiliations.'
                : 'Manage and track your healthcare visits, reschedule times, or cancel appointments.'}
            </p>
          </div>
          {!user ? (
            <div className="guest-appointments-prompt">
              <p>Sign in with your patient or doctor account to view upcoming visits and manage appointments.</p>
              <div className="guest-auth-actions">
                <button className="button button-primary" type="button" onClick={() => openAuth('login')}>
                  Sign in
                </button>
                <button className="button button-outline" type="button" onClick={() => openAuth('signup')}>
                  Create account
                </button>
              </div>
            </div>
          ) : (
            <>
              {appointmentsLoading && <p className="appointment-state">Loading appointments…</p>}
              {appointmentsError && <p className="booking-feedback error" role="alert">{appointmentsError}</p>}
              {appointmentActionMessage && <p className="booking-feedback" role="status">{appointmentActionMessage}</p>}

              {appointmentActor.isDoctor ? (
                <DoctorDashboardPanel
                  doctorProfile={doctorProfile}
                  affiliations={doctorAffiliations}
                  appointments={myAppointments}
                  onStaffAction={handleStaffAppointmentAction}
                  actionLoading={appointmentActionLoading}
                  actionMessage={appointmentActionMessage}
                  clinicDirectoryOptions={doctorDirectoryOptions}
                  onApplyAffiliation={handleDoctorApplicationSubmit}
                  doctorApplyLoading={doctorApplyLoading}
                />
              ) : (
                <>
                  <div className="doctor-onboarding-panel">
                    <div className="affiliation-review-heading">
                      <div><span className="section-kicker">PROVIDER ACCESS</span><h3>Join MEDISLOT as a doctor</h3></div>
                      {!doctorApplyOpen && <button className="button button-outline" type="button" onClick={openDoctorApplication}>Apply as doctor</button>}
                    </div>
                    {doctorApplyMessage && <p className="booking-feedback" role="status">{doctorApplyMessage}</p>}
                    {doctorApplyOpen && (
                      <form className="doctor-onboarding-form" onSubmit={handleDoctorApplicationSubmit}>
                        <label>Full name<input required maxLength="120" value={doctorApplyForm.fullName} onChange={(event) => setDoctorApplyForm((current) => ({ ...current, fullName: event.target.value }))} /></label>
                        <label>Phone number (E.164)<input required pattern="[+][1-9][0-9]{7,14}" placeholder="+919876543210" value={doctorApplyForm.phoneE164} onChange={(event) => setDoctorApplyForm((current) => ({ ...current, phoneE164: event.target.value }))} /></label>
                        <label>Professional title<input maxLength="160" placeholder="Consultant" value={doctorApplyForm.professionalTitle} onChange={(event) => setDoctorApplyForm((current) => ({ ...current, professionalTitle: event.target.value }))} /></label>
                        <label>Clinic<select required value={doctorApplyForm.clinicId} onChange={(event) => setDoctorApplyForm((current) => ({ ...current, clinicId: event.target.value }))}><option value="">Choose a clinic</option>{doctorDirectoryOptions.clinics.map((clinic) => <option key={clinic.id} value={clinic.id}>{clinic.name} · {clinic.city}</option>)}</select></label>
                        <label>Specialization<select required value={doctorApplyForm.specializationId} onChange={(event) => setDoctorApplyForm((current) => ({ ...current, specializationId: event.target.value }))}><option value="">Choose a specialization</option>{doctorDirectoryOptions.specializations.map((specialization) => <option key={specialization.id} value={specialization.id}>{specialization.name}</option>)}</select></label>
                        <label>Service name<input required minLength="2" maxLength="160" value={doctorApplyForm.serviceName} onChange={(event) => setDoctorApplyForm((current) => ({ ...current, serviceName: event.target.value }))} /></label>
                        <label className="doctor-bio-field">Short professional bio<textarea maxLength="4000" rows="3" value={doctorApplyForm.bio} onChange={(event) => setDoctorApplyForm((current) => ({ ...current, bio: event.target.value }))} /></label>
                        <div className="doctor-onboarding-actions">
                          <button className="button button-outline" type="button" onClick={() => setDoctorApplyOpen(false)}>Close</button>
                          <button className="button button-primary" type="submit" disabled={doctorApplyLoading || doctorDirectoryOptions.clinics.length === 0 || doctorDirectoryOptions.specializations.length === 0}>{doctorApplyLoading ? 'Submitting…' : 'Submit application'}</button>
                        </div>
                        {doctorDirectoryOptions.clinics.length === 0 && <p className="appointment-state">No active clinics are configured yet. Clinic options will appear when an administrator adds clinics.</p>}
                      </form>
                    )}
                  </div>

                  {!appointmentsLoading && !appointmentsError && myAppointments.length === 0 && (
                    <p className="appointment-state">No appointments are linked to this account yet.</p>
                  )}
                  <div className="appointment-list">
                    {myAppointments.map((appointment) => (
                      <article className="appointment-card" key={appointment.id}>
                        <div>
                          <span className={`appointment-status status-${appointment.status}`}>{appointment.status.replaceAll('_', ' ')}</span>
                          <strong>{appointment.booking_reference}</strong>
                          <small>{new Intl.DateTimeFormat('en-IN', {
                            timeZone: appointment.clinic_timezone,
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(new Date(appointment.scheduled_start_at))}</small>
                        </div>
                        <div className="appointment-actions">
                          {canCancelAppointments && appointment.status === 'confirmed' && (
                            <>
                              <button
                                className="button button-outline"
                                type="button"
                                onClick={() => handleCheckSlots(appointment.doctor_clinic_service_id)}
                                disabled={availabilityLoading === appointment.doctor_clinic_service_id}
                              >
                                {availabilityLoading === appointment.doctor_clinic_service_id ? 'Checking…' : 'Find a new time'}
                              </button>
                              {(availabilityByService[appointment.doctor_clinic_service_id] ?? []).length > 0 && (
                                <div className="slot-list appointment-slot-list">
                                  {availabilityByService[appointment.doctor_clinic_service_id].map((slot) => (
                                    <button
                                      className="slot-button"
                                      type="button"
                                      key={slot.slot_start_at}
                                      onClick={() => handleRescheduleAppointment(appointment.id, appointment.doctor_clinic_service_id, slot)}
                                      disabled={appointmentActionLoading === appointment.id}
                                    >
                                      {new Intl.DateTimeFormat('en-IN', {
                                        timeZone: appointment.clinic_timezone,
                                        dateStyle: 'medium',
                                        timeStyle: 'short',
                                      }).format(new Date(slot.slot_start_at))}
                                      {appointmentActionLoading === appointment.id ? ' · Updating…' : ' · Reschedule'}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                          {canCancelAppointments && ['pending', 'confirmed'].includes(appointment.status) && (
                            <button
                              className="button button-outline"
                              type="button"
                              onClick={() => handleCancelAppointment(appointment.id)}
                              disabled={appointmentActionLoading === appointment.id}
                            >
                              {appointmentActionLoading === appointment.id ? 'Cancelling…' : 'Cancel appointment'}
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}

              {appointmentActor.isClinicAdmin && (
                <>
                  <div className="affiliation-review-panel">
                    <div className="affiliation-review-heading">
                      <div><span className="section-kicker">CLINIC ADMINISTRATION</span><h3>Doctor affiliation requests</h3></div>
                      <span>{pendingAffiliations.length} pending</span>
                    </div>
                    {affiliationsLoading && <p className="appointment-state">Loading affiliation requests…</p>}
                    {affiliationMessage && <p className="booking-feedback" role="status">{affiliationMessage}</p>}
                    {!affiliationsLoading && pendingAffiliations.length === 0 && (
                      <p className="appointment-state">There are no pending doctor requests for your clinics.</p>
                    )}
                    <div className="pending-affiliation-list">
                      {pendingAffiliations.map((affiliation) => (
                        <article className="pending-affiliation-card" key={affiliation.affiliation_id}>
                          <div>
                            <strong>{affiliation.doctor_full_name}</strong>
                            <span>{affiliation.professional_title || 'Doctor'} · {affiliation.clinic_name}</span>
                            {affiliation.bio && <p>{affiliation.bio}</p>}
                            <small>Requested {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(affiliation.requested_at))}</small>
                          </div>
                          <div className="appointment-actions">
                            <button className="button button-outline" type="button" onClick={() => handleAffiliationReview(affiliation.affiliation_id, 'approved')} disabled={affiliationActionLoading === affiliation.affiliation_id}>
                              {affiliationActionLoading === affiliation.affiliation_id ? 'Saving…' : 'Approve'}
                            </button>
                            <button className="button button-outline" type="button" onClick={() => handleAffiliationReview(affiliation.affiliation_id, 'rejected')} disabled={affiliationActionLoading === affiliation.affiliation_id}>
                              Reject
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                  <ClinicAdminAnalyticsPanel />
                  {!appointmentActor.isDoctor && (
                    <ScheduleManagementPanel
                      isClinicAdmin={true}
                      isDoctor={false}
                    />
                  )}
                </>
              )}
            </>
          )}
        </section>

        <section className="trust-strip" aria-label="MEDISLOT features">
          <div><span className="trust-icon"><MapPin size={19} /></span><span><strong>Multiple clinics</strong><small>Explore care options</small></span></div>
          <div><span className="trust-icon"><Stethoscope size={19} /></span><span><strong>Doctor discovery</strong><small>Find the right specialist</small></span></div>
          <div><span className="trust-icon"><CalendarCheck size={19} /></span><span><strong>Easy scheduling</strong><small>Plan your visit</small></span></div>
          <div><span className="trust-icon"><VideoCamera size={19} /></span><span><strong>Care options</strong><small>Clinic service information</small></span></div>
        </section>

        <section className="content-section specialties-section" id="specialties">
          <div className="section-heading">
            <div><span className="section-kicker">EXPLORE BY SPECIALITY</span><h2>What kind of care do you need?</h2></div>
            <p>Start with a speciality and find care that fits your needs.</p>
          </div>
          <div className="specialty-grid">
            {specialties.map(({ name, detail, icon: Icon }) => (
              <button
                className={specialty === name ? 'specialty-card selected' : 'specialty-card'}
                key={name}
                onClick={() => {
                  setSpecialty(name);
                  performSearch(name, location);
                  document.getElementById('clinics')?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                <span className="specialty-icon"><Icon size={25} weight="duotone" /></span>
                <span className="specialty-name">{name}</span>
                <span className="specialty-detail">{detail}</span>
                <ArrowRight className="specialty-arrow" size={18} />
              </button>
            ))}
          </div>
        </section>

        <section className="why-section" id="why-medIslot">
          <div className="why-intro">
            <span className="section-kicker">A CLEARER WAY TO GET CARE</span>
            <h2>Healthcare planning should feel simple.</h2>
            <p>MEDISLOT brings clinic discovery and appointment planning into a single, straightforward experience.</p>
            <a className="text-link" href="#get-started">Explore MEDISLOT <ArrowRight size={17} /></a>
          </div>
          <div className="benefit-list">
            {benefits.map(({ icon: Icon, title, description }, index) => (
              <article className="benefit-item" key={title}>
                <span className="benefit-number">0{index + 1}</span>
                <span className="benefit-icon"><Icon size={23} weight="duotone" /></span>
                <div><h3>{title}</h3><p>{description}</p></div>
              </article>
            ))}
          </div>
        </section>

        <section className="steps-section" id="how-it-works">
          <div className="steps-heading"><span className="section-kicker">THREE SIMPLE STEPS</span><h2>From search to scheduled.</h2></div>
          <div className="steps-grid">
            <article><span>01</span><h3>Discover</h3><p>Browse clinics, doctors and available services.</p></article>
            <article><span>02</span><h3>Choose</h3><p>Review the appointment details and select a suitable time.</p></article>
            <article><span>03</span><h3>Book</h3><p>Confirm your appointment and keep the details handy.</p></article>
          </div>
        </section>

        <section className="closing-cta" id="get-started">
          <div><span className="section-kicker">YOUR NEXT STEP TOWARDS BETTER CARE</span><h2>Make time for your health.</h2><p>Start by exploring the care options available to you.</p></div>
          <a className="button button-light" href="#specialties">Explore specialities <ArrowRight size={18} /></a>
        </section>
      </main>
      </>

      <footer className="site-footer">
        <a className="brand footer-brand" href="#"><span className="brand-mark"><Heartbeat size={21} weight="bold" /></span><span>medi<span>slot</span></span></a>
        <p>Making healthcare appointments easier to navigate.</p>
        <span className="copyright">© {new Date().getFullYear()} MEDISLOT</span>
      </footer>
    </div>
  )
}

export default App
