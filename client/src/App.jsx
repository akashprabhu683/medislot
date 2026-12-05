import { useEffect, useMemo, useRef, useState } from 'react'
import { isSupabaseConfigured, supabase } from './lib/supabase.js'
import { apiRequest, publicApiRequest } from './lib/api.js'
import DoctorDashboardPanel from './DoctorDashboardPanel.jsx'
import ClinicAdminDashboardPanel from './ClinicAdminDashboardPanel.jsx'
import DoctorOnboardingPage from './DoctorOnboardingPage.jsx'
import AuthenticatedDashboardHeader from './AuthenticatedDashboardHeader.jsx'
import RoleProfilePage from './RoleProfilePage.jsx'
import { getProfileHashForRole, parseProfileRoute, resolveUserRole } from './lib/profileHelpers.js'
import NotificationsDropdown from './NotificationsDropdown.jsx'
import {
  ArrowCounterClockwise,
  ArrowRight,
  CalendarCheck,
  CaretDown,
  EnvelopeSimple,
  FirstAidKit,
  Heartbeat,
  List,
  MagnifyingGlass,
  MapPin,
  Phone,
  ShieldCheck,
  Stethoscope,
  Tag,
  User,
  X,
} from '@phosphor-icons/react'
import './App.css'

function getSpecializationIcon(name = '') {
  const lower = name.toLowerCase()
  if (lower.includes('cardio') || lower.includes('heart')) return Heartbeat
  if (lower.includes('pediatric') || lower.includes('child')) return Stethoscope
  if (lower.includes('derma') || lower.includes('skin')) return FirstAidKit
  return Stethoscope
}

function getLocalDateValue() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

function getDateValueInTimeZone(dateStr, tz) {
  if (!dateStr) return getLocalDateValue()
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(dateStr))
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
    return `${values.year}-${values.month}-${values.day}`
  } catch {
    return getLocalDateValue()
  }
}

function formatApptTime(dateStr, tz, options) {
  if (!dateStr) return ''
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: tz || 'Asia/Kolkata',
      ...options,
    }).format(new Date(dateStr))
  } catch {
    try {
      return new Date(dateStr).toLocaleString('en-IN')
    } catch {
      return dateStr
    }
  }
}

function App() {
  const [specialty, setSpecialty] = useState('')
  const [location, setLocation] = useState('')
  const [doctorNameQuery, setDoctorNameQuery] = useState('')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [searchMessage, setSearchMessage] = useState('')
  const [searchDate, setSearchDate] = useState(getLocalDateValue)
  const [searchResults, setSearchResults] = useState([])
  const [availableSpecializations, setAvailableSpecializations] = useState([])
  const [initialLoading, setInitialLoading] = useState(true)
  const [discoveryError, setDiscoveryError] = useState('')
  const [searchLoading, setSearchLoading] = useState(false)
  const [availabilityByService, setAvailabilityByService] = useState({})
  const [rescheduleAppointmentId, setRescheduleAppointmentId] = useState('')
  const [rescheduleDates, setRescheduleDates] = useState({})
  const [rescheduleErrors, setRescheduleErrors] = useState({})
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
  const authTriggerRef = useRef(null)
  const [routeHash, setRouteHash] = useState(() => (typeof window !== 'undefined' ? window.location.hash : ''))
  const [doctorProfile, setDoctorProfile] = useState(null)
  const [doctorAffiliations, setDoctorAffiliations] = useState([])

  useEffect(() => {
    const handleHashChange = () => setRouteHash(window.location.hash)
    window.addEventListener('hashchange', handleHashChange)
    window.addEventListener('popstate', handleHashChange)
    return () => {
      window.removeEventListener('hashchange', handleHashChange)
      window.removeEventListener('popstate', handleHashChange)
    }
  }, [])

  const currentRole = resolveUserRole(appointmentActor)
  const profileRoute = useMemo(
    () => parseProfileRoute(routeHash, appointmentActor, Boolean(user)),
    [routeHash, appointmentActor, user],
  )

  function openProfilePage(targetRole = null) {
    const hash = getProfileHashForRole(targetRole ?? currentRole)
    window.history.pushState(null, '', hash)
    setRouteHash(hash)
    setMobileNavOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function navigateToDashboardSection(sectionHash = '#my-appointments') {
    window.history.pushState(null, '', sectionHash)
    setRouteHash(sectionHash)
    setMobileNavOpen(false)
    window.setTimeout(() => {
      const id = sectionHash.replace(/^#/, '')
      if (id) document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
    }, 0)
  }

  const displayedClinics = useMemo(() => {
    if (!doctorNameQuery.trim()) return searchResults
    const query = doctorNameQuery.trim().toLowerCase()
    return searchResults
      .map((clinic) => {
        const matchingDoctors = (clinic.doctors ?? []).filter((doc) =>
          doc.full_name?.toLowerCase().includes(query)
        )
        if (matchingDoctors.length === 0) return null
        return {
          ...clinic,
          doctors: matchingDoctors,
        }
      })
      .filter(Boolean)
  }, [searchResults, doctorNameQuery])

  const drawerRef = useRef(null)
  const toggleButtonRef = useRef(null)
  const prevMobileNavOpenRef = useRef(mobileNavOpen)

  useEffect(() => {
    if (!mobileNavOpen) {
      if (prevMobileNavOpenRef.current && toggleButtonRef.current) {
        toggleButtonRef.current.focus()
      }
      prevMobileNavOpenRef.current = false
      return undefined
    }

    prevMobileNavOpenRef.current = true

    const focusTimer = setTimeout(() => {
      const drawer = drawerRef.current
      if (!drawer) return
      const focusable = drawer.querySelectorAll(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
      if (focusable.length > 0) {
        focusable[0].focus()
      }
    }, 50)

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMobileNavOpen(false)
        return
      }

      if (event.key === 'Tab') {
        const drawer = drawerRef.current
        if (!drawer) return
        const focusable = Array.from(
          drawer.querySelectorAll(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        )
        if (focusable.length === 0) {
          event.preventDefault()
          return
        }

        const firstElement = focusable[0]
        const lastElement = focusable[focusable.length - 1]

        if (event.shiftKey) {
          if (document.activeElement === firstElement || !drawer.contains(document.activeElement)) {
            event.preventDefault()
            lastElement.focus()
          }
        } else {
          if (document.activeElement === lastElement || !drawer.contains(document.activeElement)) {
            event.preventDefault()
            firstElement.focus()
          }
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      clearTimeout(focusTimer)
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = prevOverflow
    }
  }, [mobileNavOpen])

  useEffect(() => {
    if (!authMode) return

    function handleKeyDown(event) {
      if (event.key === 'Escape' && !authLoading) {
        event.preventDefault()
        setAuthMode('')
        authTriggerRef.current?.focus?.()
        return
      }

      if (event.key === 'Tab') {
        const dialog = document.querySelector('.auth-dialog')
        if (!dialog) return
        const focusable = Array.from(
          dialog.querySelectorAll(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        )
        if (focusable.length === 0) {
          event.preventDefault()
          return
        }
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey) {
          if (document.activeElement === first || !dialog.contains(document.activeElement)) {
            event.preventDefault()
            last.focus()
          }
        } else {
          if (document.activeElement === last || !dialog.contains(document.activeElement)) {
            event.preventDefault()
            first.focus()
          }
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const timer = setTimeout(() => {
      const dialog = document.querySelector('.auth-dialog')
      const firstInput = dialog?.querySelector('input, button:not(.auth-close)')
      firstInput?.focus()
    }, 50)

    return () => {
      clearTimeout(timer)
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = prevOverflow
      authTriggerRef.current?.focus?.()
    }
  }, [authMode, authLoading])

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
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      const nextUser = session?.user ?? null
      setUser((prevUser) => {
        if (prevUser?.id !== nextUser?.id) {
          setAppointmentActor({ isPatient: false, isDoctor: false, isClinicAdmin: false })
          setPendingAffiliations([])
          setMyAppointments([])
          setDoctorProfile(null)
          setDoctorAffiliations([])
        }
        return nextUser
      })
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
    if (!user || !appointmentActor.isDoctor) return undefined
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
    authTriggerRef.current = document.activeElement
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
        const refreshed = await apiRequest('/api/v1/appointments/mine').catch(() => null)
        if (refreshed) {
          setMyAppointments(refreshed.appointments ?? [])
          setCanCancelAppointments(Boolean(refreshed.canCancel))
          setAppointmentActor(refreshed.actor ?? { isPatient: true, isDoctor: false, isClinicAdmin: false })
        }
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
        const { error } = await supabase.auth.signInWithPassword({
          email: authEmail.trim(),
          password: authPassword,
        })
        if (error) throw error
        setAuthMessage('You are signed in to MEDISLOT.')
        setAuthMode('')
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
    setAppointmentActor({ isPatient: false, isDoctor: false, isClinicAdmin: false })
    setPendingAffiliations([])
    setDoctorProfile(null)
    setDoctorAffiliations([])
    setMyAppointments([])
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
    setDoctorNameQuery('')
    performSearch('', '')
  }

  async function handleCheckSlots(serviceId, appointmentId = '', requestedDate = searchDate) {
    if (appointmentId) {
      setRescheduleAppointmentId(appointmentId)
      setRescheduleErrors((current) => ({ ...current, [appointmentId]: '' }))
      setAvailabilityByService((current) => ({ ...current, [serviceId]: [] }))
    }
    setAvailabilityLoading(appointmentId || serviceId)
    try {
      const params = new URLSearchParams({ serviceId, date: requestedDate })
      const result = await publicApiRequest(`/api/v1/availability?${params.toString()}`)
      setAvailabilityByService((current) => ({ ...current, [serviceId]: result.slots ?? [] }))
    } catch (error) {
      if (appointmentId) {
        setRescheduleErrors((current) => ({ ...current, [appointmentId]: error.message || 'Availability could not be loaded. Please try another date.' }))
      } else {
        setBookingMessage(error.message || 'Availability could not be loaded.')
      }
    } finally {
      setAvailabilityLoading('')
    }
  }

  // Restore doctor application draft if returning from auth, or sync user profile
  useEffect(() => {
    let active = true
    try {
      const returnHash = sessionStorage.getItem('medislot_auth_return_hash')
      const savedDraft = sessionStorage.getItem('medislot_doctor_apply_draft')
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft)
        queueMicrotask(() => {
          if (!active) return
          setDoctorApplyForm((curr) => ({
            ...curr,
            ...parsed,
            fullName: curr.fullName || parsed.fullName || user?.user_metadata?.full_name || '',
            phoneE164: curr.phoneE164 || parsed.phoneE164 || user?.user_metadata?.phone_e164 || '',
          }))
        })
      } else if (user) {
        queueMicrotask(() => {
          if (!active) return
          setDoctorApplyForm((curr) => ({
            ...curr,
            fullName: curr.fullName || user.user_metadata?.full_name || '',
            phoneE164: curr.phoneE164 || user.user_metadata?.phone_e164 || '',
          }))
        })
      }
      if (user && returnHash === '#join-doctor') {
        sessionStorage.removeItem('medislot_auth_return_hash')
        sessionStorage.removeItem('medislot_doctor_apply_draft')
        if (window.location.hash !== '#join-doctor') {
          window.location.hash = '#join-doctor'
        }
      }
    } catch {
      // Storage might be restricted
    }
    return () => {
      active = false
    }
  }, [user])

  async function handleDoctorApplicationSubmit(eventOrPayload) {
    if (eventOrPayload && eventOrPayload.preventDefault) {
      eventOrPayload.preventDefault()
    }
    if (doctorApplyLoading) return
    const payload = eventOrPayload && !eventOrPayload.preventDefault
      ? eventOrPayload
      : doctorApplyForm

    if (!user) {
      try {
        sessionStorage.setItem('medislot_doctor_apply_draft', JSON.stringify(payload))
        sessionStorage.setItem('medislot_auth_return_hash', '#join-doctor')
      } catch {
        // Storage might be restricted
      }
      openAuth('signup')
      setAuthMessage('Create your MEDISLOT account or sign in to complete your doctor application. Your form draft has been preserved.')
      return
    }

    setDoctorApplyLoading(true)
    setDoctorApplyMessage('')
    try {
      await apiRequest('/api/v1/doctors/onboard', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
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

  async function handleAffiliationReview(affiliationId, decision, reason) {
    if (affiliationActionLoading) return
    setAffiliationActionLoading(affiliationId)
    setAffiliationMessage('')
    try {
      await apiRequest(`/api/v1/doctor-affiliations/${affiliationId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason }),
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

  async function handleCancelAppointment(appointmentId, reason) {
    if (appointmentActionLoading) return
    setAppointmentActionLoading(appointmentId)
    setAppointmentActionMessage('')
    try {
      const result = await apiRequest(`/api/v1/appointments/${appointmentId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: globalThis.crypto.randomUUID(),
          reason: reason || (appointmentActor.isClinicAdmin ? 'Cancelled by clinic administrator' : undefined),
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
      setRescheduleAppointmentId('')
      setRescheduleErrors((current) => ({ ...current, [appointmentId]: '' }))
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
    if (appointmentActor.isDoctor || appointmentActor.isClinicAdmin) {
      setBookingMessage('Doctor and clinic administrator accounts cannot book patient appointments.')
      return
    }
    if (!appointmentActor.isPatient) {
      const meta = user.user_metadata ?? {}
      setAuthFullName(meta.full_name ?? '')
      setAuthPhone(meta.phone_e164 ?? '')
      openAuth('profile-setup')
      setBookingMessage('Please complete your patient profile to book this appointment.')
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

      // The booking is already successful; refresh the dashboard independently so
      // a transient list-fetch failure cannot misreport the booking as failed.
      try {
        const refreshed = await apiRequest('/api/v1/appointments/mine')
        setMyAppointments(refreshed.appointments ?? [])
        setCanCancelAppointments(Boolean(refreshed.canCancel))
        setAppointmentActor(refreshed.actor ?? { isPatient: true, isDoctor: false, isClinicAdmin: false })
        setAppointmentsError('')
      } catch (refreshError) {
        setAppointmentsError(
          refreshError.message || 'Your booking succeeded, but the appointment list could not be refreshed. Reload to see the latest details.',
        )
      }

      await handleCheckSlots(serviceId)
    } catch (error) {
      if (error.code === 'PATIENT_PROFILE_REQUIRED') {
        const meta = user.user_metadata ?? {}
        setAuthFullName(meta.full_name ?? '')
        setAuthPhone(meta.phone_e164 ?? '')
        openAuth('profile-setup')
        setBookingMessage('Please complete your patient profile to book this appointment.')
      } else {
        setBookingMessage(error.message || 'The appointment could not be booked.')
      }
    } finally {
      setBookingLoading('')
    }
  }

  return (
    <div className="site-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <header className="site-header">
        <a className="brand" href="#" aria-label="MEDISLOT home">
          <span className="brand-mark"><Heartbeat size={23} weight="bold" /></span>
          <span>medi<span>slot</span></span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#clinics" onClick={(e) => { if (profileRoute.isProfilePage) { e.preventDefault(); navigateToDashboardSection('#clinics') } }}>Clinics</a>
          <a href="#specialties" onClick={(e) => { if (profileRoute.isProfilePage) { e.preventDefault(); navigateToDashboardSection('#specialties') } }}>Specialities</a>
          <a href="#my-appointments" onClick={(e) => { if (profileRoute.isProfilePage) { e.preventDefault(); navigateToDashboardSection('#my-appointments') } }}>
            {appointmentActor.isClinicAdmin ? 'Clinic Admin Portal' : appointmentActor.isDoctor ? 'Doctor Workspace' : 'My Appointments'}
          </a>
          {user && (
            <a
              href={getProfileHashForRole(currentRole)}
              className={profileRoute.isProfilePage ? 'nav-link-active' : ''}
              aria-current={profileRoute.isProfilePage ? 'page' : undefined}
              onClick={(e) => { e.preventDefault(); openProfilePage(currentRole) }}
            >
              Profile
            </a>
          )}
          <a href="#join-doctor" onClick={(e) => { if (profileRoute.isProfilePage) { e.preventDefault(); navigateToDashboardSection('#join-doctor') } }}>Join as Doctor</a>
          <a href="#about" onClick={(e) => { if (profileRoute.isProfilePage) { e.preventDefault(); navigateToDashboardSection('#about') } }}>About</a>
        </nav>
        <div className="header-actions">
          {user ? (
            <>
              <NotificationsDropdown user={user} />
              <span className="account-label" title={user.email}>{user.user_metadata?.full_name || user.email}</span>
              <button className="login-link account-button" type="button" onClick={handleSignOut}>Log out</button>
            </>
          ) : (
            <>
              <button className="login-link account-button" type="button" onClick={() => openAuth('login')}>Log in</button>
              <button className="button button-primary button-small" type="button" onClick={() => openAuth('signup')}>Get started <ArrowRight size={16} /></button>
            </>
          )}
          <button
            ref={toggleButtonRef}
            className="mobile-nav-toggle"
            type="button"
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            aria-controls="mobile-navigation-drawer"
            onClick={() => setMobileNavOpen((prev) => !prev)}
          >
            {mobileNavOpen ? <X size={22} weight="bold" /> : <List size={22} weight="bold" />}
          </button>
        </div>
      </header>

      {mobileNavOpen && (
        <div
          className="mobile-nav-backdrop"
          role="presentation"
          onClick={() => setMobileNavOpen(false)}
        >
          <nav
            ref={drawerRef}
            className="mobile-nav-drawer"
            id="mobile-navigation-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mobile-nav-header">
              <span className="brand-mark"><Heartbeat size={20} weight="bold" /></span>
              <span className="mobile-nav-title">Navigation</span>
              <button
                className="mobile-nav-close"
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileNavOpen(false)}
              >
                <X size={20} weight="bold" />
              </button>
            </div>
            <div className="mobile-nav-links">
              <a
                href="#clinics"
                onClick={() => setMobileNavOpen(false)}
              >
                Clinics
              </a>
              <a
                href="#specialties"
                onClick={() => setMobileNavOpen(false)}
              >
                Specialities
              </a>
              <a
                href="#my-appointments"
                onClick={(e) => {
                  if (profileRoute.isProfilePage) {
                    e.preventDefault()
                    navigateToDashboardSection('#my-appointments')
                  } else {
                    setMobileNavOpen(false)
                  }
                }}
              >
                {appointmentActor.isClinicAdmin
                  ? 'Clinic Admin Portal'
                  : appointmentActor.isDoctor
                    ? 'Doctor Workspace'
                    : 'My Appointments'}
              </a>
              {user && (
                <a
                  href={getProfileHashForRole(currentRole)}
                  onClick={(e) => {
                    e.preventDefault()
                    openProfilePage(currentRole)
                  }}
                >
                  Profile
                </a>
              )}
              <a
                href="#join-doctor"
                onClick={() => setMobileNavOpen(false)}
              >
                Join as Doctor
              </a>
              <a
                href="#about"
                onClick={() => setMobileNavOpen(false)}
              >
                About
              </a>
            </div>
            <div className="mobile-nav-footer">
              {user ? (
                <div className="mobile-nav-user">
                  <span className="mobile-user-name">{user.user_metadata?.full_name || user.email}</span>
                  <button
                    className="button button-outline button-small"
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false)
                      handleSignOut()
                    }}
                  >
                    Log out
                  </button>
                </div>
              ) : (
                <div className="mobile-nav-auth-actions">
                  <button
                    className="button button-outline button-small"
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false)
                      openAuth('login')
                    }}
                  >
                    Sign in
                  </button>
                  <button
                    className="button button-primary button-small"
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false)
                      openAuth('signup')
                    }}
                  >
                    Get started
                  </button>
                </div>
              )}
            </div>
          </nav>
        </div>
      )}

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
      <main id="main-content" tabIndex="-1">
        {user && profileRoute.isProfilePage ? (
          appointmentsLoading && !appointmentActor.isPatient && !appointmentActor.isDoctor && !appointmentActor.isClinicAdmin ? (
            <section className="profile-page-shell" aria-busy="true">
              <div className="profile-section-card">
                <p className="appointment-state">Loading profile…</p>
              </div>
            </section>
          ) : !profileRoute.authorized ? (
            <section className="profile-page-shell" aria-labelledby="profile-unauthorized-heading">
              <div className="profile-section-card">
                <h1 id="profile-unauthorized-heading">Profile Access Restricted</h1>
                <p className="booking-feedback error" role="alert">
                  You are not authorized to view another role&apos;s profile page.
                </p>
                <div className="profile-form-actions">
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => openProfilePage(currentRole)}
                  >
                    Open My Profile
                  </button>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => navigateToDashboardSection('#my-appointments')}
                  >
                    Back to Dashboard
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <RoleProfilePage
              role={profileRoute.resolvedRole}
              user={user}
              appointments={myAppointments}
              appointmentsLoading={appointmentsLoading}
              appointmentsError={appointmentsError}
              pendingAffiliations={pendingAffiliations}
              onProfileUpdated={(updated) => {
                setUser((prev) => (prev ? {
                  ...prev,
                  user_metadata: {
                    ...prev.user_metadata,
                    full_name: updated.fullName,
                    phone_e164: updated.phoneE164,
                    phone: updated.phoneE164,
                  },
                } : prev))
              }}
              onNavigateDashboard={() => navigateToDashboardSection('#clinics')}
              onNavigateAppointments={() => navigateToDashboardSection('#my-appointments')}
            />
          )
        ) : (
        <>
        {!user ? (
          /* Split-Screen Action Hero (Public Landing Page) */
          <section className="hero-section">
            <div className="hero-copy">
              <div className="eyebrow"><span className="eyebrow-dot" /> CLINIC APPOINTMENT SCHEDULING</div>
              <h1>Good health starts with <span>the right appointment.</span></h1>
              <p className="hero-description">MEDISLOT brings multiple medical clinics and consultation schedules together in one place. Explore participating clinics, find doctors by speciality or name, and book your visit directly with real-time slot availability.</p>

              <div className="hero-clinic-summary">
                <div className="hero-summary-card">
                  <span className="summary-label">Matching Clinics</span>
                  <span className="summary-value">
                    {displayedClinics.length > 0
                      ? `${displayedClinics.length} ${displayedClinics.length === 1 ? 'clinic available' : 'clinics available'}`
                      : 'No clinics match'}
                  </span>
                  <span className="summary-desc">
                    {specialty || location || doctorNameQuery.trim()
                      ? 'Filtered by active criteria'
                      : 'Multi-clinic healthcare options'}
                  </span>
                </div>
                <div className="hero-summary-card">
                  <span className="summary-label">Medical Specialities</span>
                  <span className="summary-value">
                    {availableSpecializations.length > 0 ? `${availableSpecializations.length} specialities` : 'Specialist care'}
                  </span>
                  <span className="summary-desc">From general medicine to cardiology</span>
                </div>
                <div className="hero-summary-card">
                  <span className="summary-label">Booking Mode</span>
                  <span className="summary-value">Direct & approval slots</span>
                  <span className="summary-desc">Real-time availability</span>
                </div>
              </div>
            </div>

            <div className="search-panel">
              <div className="search-panel-heading">
                <div>
                  <span className="panel-kicker">FIND & BOOK AN APPOINTMENT</span>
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
                <label htmlFor="doctor-name">Doctor name</label>
                <div className="field-wrap">
                  <User size={19} />
                  <input id="doctor-name" value={doctorNameQuery} onChange={(event) => setDoctorNameQuery(event.target.value)} placeholder="e.g. Dr. Anita Sharma" />
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button className="button button-primary search-button" type="submit" disabled={searchLoading}>
                    {searchLoading ? 'Searching…' : 'Find appointments'} <ArrowRight size={18} />
                  </button>
                  {(specialty || location || doctorNameQuery) && (
                    <button className="button button-outline" type="button" onClick={handleResetFilters} title="Reset filters" aria-label="Reset filters">
                      <ArrowCounterClockwise size={16} />
                    </button>
                  )}
                </div>
                {searchMessage && <p className="search-feedback" role="status">{searchMessage}</p>}
              </form>
              <div className="search-panel-foot"><ShieldCheck size={16} /> Multi-clinic appointment scheduling platform.</div>
            </div>
          </section>
        ) : (
          /* Separate Compact Dashboard Header for Authenticated Users */
          <AuthenticatedDashboardHeader
            user={user}
            appointmentActor={appointmentActor}
            myAppointments={myAppointments}
            doctorProfile={doctorProfile}
            doctorAffiliations={doctorAffiliations}
            pendingAffiliations={pendingAffiliations}
            onOpenProfile={() => openProfilePage(currentRole)}
          />
        )}

        {/* Practitioner & Clinic Directory with Department Navigation */}
        <section className="content-section directory-section" id="clinics" aria-labelledby="live-results-title">
          <div className="section-heading">
            <div>
              <span className="section-kicker">PRACTITIONER & CLINIC DIRECTORY</span>
              <h2 id="live-results-title">Available care options</h2>
            </div>
            <div className="directory-booking-controls">
              <p>Participating clinics and doctors from the directory.</p>
              <div className="directory-date-filter">
                <label htmlFor="directory-appointment-date">Appointment date</label>
                <div className="field-wrap date-field-wrap">
                  <CalendarCheck size={19} aria-hidden="true" />
                  <input
                    id="directory-appointment-date"
                    type="date"
                    min={getLocalDateValue()}
                    value={searchDate}
                    onChange={(event) => {
                      setSearchDate(event.target.value);
                      setAvailabilityByService({});
                      setBookingMessage('');
                    }}
                  />
                </div>
                <span className="directory-date-hint">Slots are shown in the clinic's local time.</span>
              </div>
            </div>
          </div>

          {initialLoading && <p className="appointment-state">Loading clinics and care options…</p>}
          {discoveryError && (
            <div className="booking-feedback error" role="alert">
              {discoveryError}
              <button className="button button-outline" type="button" onClick={() => performSearch()} style={{ marginLeft: '12px' }}>Retry</button>
            </div>
          )}
          {searchMessage && <p className="search-feedback" role="status">{searchMessage}</p>}
          {bookingMessage && <p className="booking-feedback" role="status">{bookingMessage}</p>}

          <div className="directory-container">
            {/* Department / Specialization Sidebar on Left */}
            <aside className="department-sidebar" id="specialties" aria-label="Medical departments">
              <div className="department-sidebar-header">
                <h3>Departments</h3>
                <span className="department-count">{availableSpecializations.length} specialities</span>
              </div>
              <div className="department-nav-list" role="tablist" aria-label="Specialization filter">
                <button
                  type="button"
                  className={`department-nav-item ${!specialty ? 'active' : ''}`}
                  onClick={() => {
                    setSpecialty('')
                    performSearch('', location)
                  }}
                  aria-pressed={!specialty}
                >
                  <span className="dept-icon"><Stethoscope size={18} weight="bold" /></span>
                  <span className="dept-text">
                    <strong>All Specialities</strong>
                    <small>View all care options</small>
                  </span>
                </button>
                {availableSpecializations.map((spec) => {
                  const Icon = getSpecializationIcon(spec.name)
                  const isSelected = specialty === spec.name
                  return (
                    <button
                      key={spec.id || spec.name}
                      type="button"
                      className={`department-nav-item ${isSelected ? 'active' : ''}`}
                      onClick={() => {
                        setSpecialty(spec.name)
                        performSearch(spec.name, location)
                      }}
                      aria-pressed={isSelected}
                    >
                      <span className="dept-icon"><Icon size={18} weight="bold" /></span>
                      <span className="dept-text">
                        <strong>{spec.name}</strong>
                        <small>{spec.description || 'Clinical consultations'}</small>
                      </span>
                    </button>
                  )
                })}
              </div>
            </aside>

            {/* Doctor and Clinic Results Panel on Right */}
            <div className="directory-results-panel">
              {!initialLoading && !searchLoading && displayedClinics.length === 0 && !discoveryError && (
                <div className="empty-discovery-state">
                  <p className="appointment-state">No clinics or doctors match your selected filters.</p>
                  <button className="button button-outline" type="button" onClick={handleResetFilters}>
                    <ArrowCounterClockwise size={15} /> Reset filters & view all clinics
                  </button>
                </div>
              )}

              <div className="live-clinic-list">
                {displayedClinics.map((clinic) => {
                  const fullClinicAddr = [
                    clinic.address_line1,
                    clinic.address_line2,
                    clinic.locality,
                    clinic.city,
                    clinic.state,
                    clinic.postal_code,
                  ].filter(Boolean).join(', ')

                  return (
                    <article className="live-clinic-card" key={clinic.id}>
                      <div className="live-clinic-heading">
                        <div className="clinic-main-info">
                          <div className="clinic-title-row">
                            <h3>{clinic.name}</h3>
                            <span className="clinic-timezone">{clinic.timezone}</span>
                          </div>
                          {clinic.description && <p className="clinic-desc">{clinic.description}</p>}
                          {fullClinicAddr && (
                            <p className="clinic-location">
                              <MapPin size={15} />
                              <span>{fullClinicAddr}</span>
                            </p>
                          )}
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
                            {fullClinicAddr && (
                              <a
                                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([clinic.name, fullClinicAddr].join(', '))}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="clinic-contact-link map-link"
                              >
                                <MapPin size={14} /> Directions
                              </a>
                            )}
                          </div>
                        </div>
                      </div>

                      {clinic.specializations && clinic.specializations.length > 0 && (
                        <div className="clinic-specializations-bar">
                          <span className="clinic-spec-label"><Tag size={13} /> Specializations:</span>
                          <div className="clinic-spec-tags">
                            {clinic.specializations.map((spec) => (
                              <span className="clinic-spec-tag" key={spec.id}>{spec.name}</span>
                            ))}
                          </div>
                        </div>
                      )}

                      {clinic.doctors.length === 0 ? (
                        <div className="empty-clinic-note-box">
                          <p className="empty-clinic-note">No approved doctors are currently listed for this clinic. Consultation services and booking slots will appear once practitioner schedules are approved.</p>
                        </div>
                      ) : (
                        <div className="doctor-directory-table">
                          <div className="doctor-directory-table-head">
                            <span>Doctor & Credentials</span>
                            <span>Consultation Services & Available Slots</span>
                          </div>
                          <div className="live-doctor-list">
                            {clinic.doctors.map((doctor) => (
                              <div className="doctor-directory-row" key={doctor.doctor_clinic_id}>
                                <div className="doctor-info-col">
                                  <div className="doctor-avatar-badge">
                                    <User size={22} weight="bold" />
                                  </div>
                                  <div className="doctor-details">
                                    <h4 className="doctor-name">{doctor.full_name}</h4>
                                    {doctor.professional_title && (
                                      <span className="doctor-title">{doctor.professional_title}</span>
                                    )}
                                    <span className="doctor-clinic-affiliation">
                                      Affiliated with {clinic.name}
                                    </span>
                                    {doctor.bio && <p className="doctor-bio">{doctor.bio}</p>}
                                  </div>
                                </div>

                                <div className="doctor-services-col">
                                  <div className="live-service-list">
                                    {doctor.services.map((service) => (
                                      <div className="live-service" key={service.id}>
                                        <div className="service-info">
                                          <strong>{service.display_name}</strong>
                                          <small className="service-duration">{service.duration_minutes} min consultation</small>
                                        </div>
                                        <button
                                          className="button button-outline button-small"
                                          type="button"
                                          onClick={() => handleCheckSlots(service.id)}
                                          disabled={availabilityLoading === service.id}
                                        >
                                          {availabilityLoading === service.id ? 'Checking…' : 'View slots'}
                                        </button>
                                        {availabilityByService[service.id] && (
                                          <div className="slot-list">
                                            {availabilityByService[service.id].length === 0 ? (
                                              <span className="empty-slots">No open slots on selected date.</span>
                                            ) : (
                                              availabilityByService[service.id].map((slot) => (
                                                <button
                                                  className="slot-button"
                                                  type="button"
                                                  key={slot.slot_start_at}
                                                  onClick={() => handleBookSlot(service.id, slot)}
                                                  disabled={bookingLoading === `${service.id}:${slot.slot_start_at}`}
                                                  title={`Book slot at ${new Intl.DateTimeFormat('en-IN', { timeZone: clinic.timezone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(slot.slot_start_at))}`}
                                                >
                                                  <span className="slot-time">
                                                    {new Intl.DateTimeFormat('en-IN', { timeZone: clinic.timezone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(slot.slot_start_at))}
                                                  </span>
                                                  <span className="slot-action-label">
                                                    {bookingLoading === `${service.id}:${slot.slot_start_at}` ? ' · Booking…' : ' · Book'}
                                                  </span>
                                                </button>
                                              ))
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Patient Appointments & Workspace Section */}
        <section className="content-section appointments-section" id="my-appointments" aria-labelledby="my-appointments-title">
          <div className="section-heading">
            <div>
              <span className="section-kicker">
                {appointmentActor.isClinicAdmin
                  ? 'CLINIC ADMINISTRATION'
                  : appointmentActor.isDoctor
                    ? 'DOCTOR WORKSPACE'
                    : 'YOUR APPOINTMENT ACTIVITY'}
              </span>
              <h2 id="my-appointments-title">
                {appointmentActor.isClinicAdmin
                  ? 'Clinic Administration Portal'
                  : appointmentActor.isDoctor
                    ? 'Doctor Workspace & Appointments'
                    : 'Your appointments'}
              </h2>
            </div>
            <p>
              {appointmentActor.isClinicAdmin
                ? 'Manage clinic operating hours, booking confirmation policies, doctor affiliations, and operations.'
                : appointmentActor.isDoctor
                  ? 'Manage assigned patient appointments, consultation schedules, and clinic affiliations.'
                  : 'Manage and track your healthcare visits, reschedule times, or cancel appointments.'}
            </p>
          </div>
          {!user ? (
            <div className="guest-appointments-prompt">
              <p>Sign in with your patient, doctor, or clinic administrator account to view appointments and manage clinics.</p>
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

              {appointmentActor.isClinicAdmin ? (
                <ClinicAdminDashboardPanel
                  adminProfile={user}
                  pendingAffiliations={pendingAffiliations}
                  affiliationsLoading={affiliationsLoading}
                  onAffiliationReview={handleAffiliationReview}
                  affiliationActionLoading={affiliationActionLoading}
                  affiliationMessage={affiliationMessage}
                  appointments={myAppointments}
                  onStaffAction={handleStaffAppointmentAction}
                  actionLoading={appointmentActionLoading}
                  actionMessage={appointmentActionMessage}
                  onCancelAppointment={handleCancelAppointment}
                />
              ) : appointmentActor.isDoctor ? (
                <DoctorDashboardPanel
                  doctorProfile={doctorProfile}
                  userEmail={user?.email}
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
                  <div className="email-notification-notice patient-email-notice">
                    <div className="notice-icon-box">
                      <EnvelopeSimple size={20} weight="bold" />
                    </div>
                    <div className="notice-content">
                      <div className="notice-title-row">
                        <strong>Transactional Email Notifications</strong>
                        <span className="notice-badge">Registered Channel</span>
                      </div>
                      <p className="notice-description">
                        Appointment communications are sent to your registered account email:{' '}
                        <strong className="notice-email-target">{user?.email || 'your registered account email'}</strong>.
                        You can expect email notifications for booking confirmations, clinic approvals, status changes, cancellations, and rescheduling.
                      </p>
                      <p className="notice-note">
                        <em>These automated transactional messages keep you informed of schedule and appointment status updates.</em>
                      </p>
                    </div>
                  </div>

                  {!appointmentsLoading && !appointmentsError && myAppointments.length === 0 && (
                    <p className="appointment-state">No appointments are linked to this account yet.</p>
                  )}
                  <div className="appointment-list">
                    {myAppointments.map((appointment) => {
                      const service = appointment.service
                      const docClinic = service?.doctor_clinic
                      const clinic = docClinic?.clinic
                      const doctor = docClinic?.doctor
                      const doctorProfile = doctor?.profile
                      const doctorName = doctorProfile?.full_name ? `Dr. ${doctorProfile.full_name}` : null
                      const doctorTitle = doctor?.professional_title || doctorProfile?.professional_title
                      const clinicName = clinic?.name
                      const clinicLocation = [clinic?.address_line1, clinic?.city].filter(Boolean).join(', ')
                      const serviceName = service?.display_name

                      const statusDescriptions = {
                        pending: 'Awaiting doctor approval. You will receive an email notification once reviewed.',
                        confirmed: 'Confirmed appointment. Please arrive 10 minutes prior to your scheduled time.',
                        completed: 'Consultation completed.',
                        cancelled: 'Appointment cancelled.',
                        rejected: 'Request could not be accommodated.',
                        expired: 'Pending hold expired before confirmation.',
                        no_show: 'Marked as no-show.',
                        rescheduled: 'Rescheduled to a new time slot.',
                      }
                      const statusNote = statusDescriptions[appointment.status] || ''

                      return (
                        <article className="appointment-card enhanced-patient-card" key={appointment.id}>
                          <div className="appointment-card-body">
                            <div className="appointment-card-top-row">
                              <span className={`appointment-status status-${appointment.status}`}>
                                {appointment.status.replaceAll('_', ' ')}
                              </span>
                              <span className="booking-ref-tag">
                                Ref: <strong>{appointment.booking_reference}</strong>
                              </span>
                            </div>

                            <div className="appointment-details-grid">
                              {doctorName && (
                                <div className="appointment-detail-item">
                                  <Stethoscope size={16} className="detail-icon" />
                                  <div>
                                    <div className="detail-label">Practitioner</div>
                                    <div className="detail-val">
                                      <strong>{doctorName}</strong>
                                      {doctorTitle ? ` · ${doctorTitle}` : ''}
                                    </div>
                                  </div>
                                </div>
                              )}

                              {clinicName && (
                                <div className="appointment-detail-item">
                                  <MapPin size={16} className="detail-icon" />
                                  <div>
                                    <div className="detail-label">Clinic & Location</div>
                                    <div className="detail-val">
                                      <strong>{clinicName}</strong>
                                      {clinicLocation ? ` (${clinicLocation})` : ''}
                                    </div>
                                  </div>
                                </div>
                              )}

                              {serviceName && (
                                <div className="appointment-detail-item">
                                  <Tag size={16} className="detail-icon" />
                                  <div>
                                    <div className="detail-label">Service</div>
                                    <div className="detail-val">{serviceName}</div>
                                  </div>
                                </div>
                              )}

                              <div className="appointment-detail-item">
                                <CalendarCheck size={16} className="detail-icon" />
                                <div>
                                  <div className="detail-label">Scheduled Time</div>
                                  <div className="detail-val">
                                    <strong>
                                      {formatApptTime(appointment.scheduled_start_at, appointment.clinic_timezone, {
                                        dateStyle: 'medium',
                                        timeStyle: 'short',
                                      })}
                                    </strong>
                                    {appointment.scheduled_end_at && (
                                      <span className="time-range-end">
                                        {' '}– {formatApptTime(appointment.scheduled_end_at, appointment.clinic_timezone, {
                                          timeStyle: 'short',
                                        })}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {statusNote && (
                              <div className={`appointment-status-note note-${appointment.status}`}>
                                <span>{statusNote}</span>
                              </div>
                            )}
                          </div>

                          <div className="appointment-actions">
                            {canCancelAppointments && appointment.status === 'confirmed' && (
                              <>
                                <button
                                  className="button button-outline"
                                  type="button"
                                  onClick={() => {
                                    const date = rescheduleDates[appointment.id] || getDateValueInTimeZone(appointment.scheduled_start_at, appointment.clinic_timezone)
                                    setRescheduleDates((current) => ({ ...current, [appointment.id]: date }))
                                    handleCheckSlots(appointment.doctor_clinic_service_id, appointment.id, date)
                                  }}
                                  disabled={availabilityLoading === appointment.id}
                                >
                                  {availabilityLoading === appointment.id ? 'Checking…' : 'Find a new time'}
                                </button>
                                {rescheduleAppointmentId === appointment.id && (
                                  <div className="appointment-reschedule-panel">
                                    <label className="reschedule-date-label">
                                      Choose a date for your new appointment
                                      <input
                                        type="date"
                                        min={getLocalDateValue()}
                                        value={rescheduleDates[appointment.id] || getDateValueInTimeZone(appointment.scheduled_start_at, appointment.clinic_timezone)}
                                        onChange={(event) => {
                                          const date = event.target.value
                                          setRescheduleDates((current) => ({ ...current, [appointment.id]: date }))
                                          handleCheckSlots(appointment.doctor_clinic_service_id, appointment.id, date)
                                        }}
                                      />
                                    </label>
                                    {rescheduleErrors[appointment.id] && <p className="empty-slots" role="alert">{rescheduleErrors[appointment.id]}</p>}
                                    {!rescheduleErrors[appointment.id] && availabilityLoading !== appointment.id && (availabilityByService[appointment.doctor_clinic_service_id] ?? []).length === 0 && (
                                      <p className="empty-slots" role="status">No available times on this date. Choose another date.</p>
                                    )}
                                  </div>
                                )}
                                {rescheduleAppointmentId === appointment.id && (availabilityByService[appointment.doctor_clinic_service_id] ?? []).length > 0 && (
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
                      )
                    })}
                  </div>
                </>
              )}
            </>
          )}
        </section>

        {/* Dedicated Doctor Onboarding Section */}
        <DoctorOnboardingPage
          user={user}
          appointmentActor={appointmentActor}
          doctorDirectoryOptions={doctorDirectoryOptions}
          form={doctorApplyForm}
          setForm={setDoctorApplyForm}
          onSubmit={handleDoctorApplicationSubmit}
          loading={doctorApplyLoading}
          message={doctorApplyMessage}
          onRequireAuth={(mode, msg) => {
            openAuth(mode)
            if (msg) setAuthMessage(msg)
          }}
        />

        {/* About MEDISLOT Section */}
        <section className="content-section about-section" id="about" aria-labelledby="about-title">
          <div className="about-container">
            <span className="section-kicker">ABOUT MEDISLOT</span>
            <h2 id="about-title">About MEDISLOT</h2>
            <p className="about-lead">
              MEDISLOT is a multi-clinic appointment booking platform designed to make finding and scheduling healthcare appointments simpler. Patients can explore participating clinics, discover available doctors and consultation services, check appointment availability, and manage their appointments through one convenient platform.
            </p>
            <p className="about-body">
              Whether you are looking for a nearby clinic or planning a consultation with a particular specialist, MEDISLOT helps you navigate the appointment-booking process with greater clarity and convenience.
            </p>
            <div className="about-actions">
              <a className="button button-outline" href="#clinics">
                Explore clinics <ArrowRight size={16} />
              </a>
            </div>
          </div>
        </section>

        {/* Closing Call to Action */}
        <section className="closing-cta" id="get-started">
          <div>
            <span className="section-kicker">YOUR NEXT STEP TOWARDS BETTER CARE</span>
            <h2>Make time for your health.</h2>
            <p>Start by finding a clinic and checking open appointment slots.</p>
          </div>
          <a className="button button-light" href="#clinics">Explore clinic directory <ArrowRight size={18} /></a>
        </section>
        </>
        )}
      </main>
      </>

      <footer className="site-footer">
        <a className="brand footer-brand" href="#"><span className="brand-mark"><Heartbeat size={21} weight="bold" /></span><span>medi<span>slot</span></span></a>
        <p>Multi-clinic appointment booking platform.</p>
        <span className="copyright">© {new Date().getFullYear()} MEDISLOT</span>
      </footer>
    </div>
  )
}

export default App
