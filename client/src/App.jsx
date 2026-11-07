import { useEffect, useState } from 'react'
import { isSupabaseConfigured, supabase } from './lib/supabase.js'
import {
  ArrowRight,
  CalendarCheck,
  CaretDown,
  CheckCircle,
  Clock,
  FirstAidKit,
  Heartbeat,
  MapPin,
  MagnifyingGlass,
  ShieldCheck,
  Stethoscope,
  VideoCamera,
} from '@phosphor-icons/react'
import './App.css'

const specialties = [
  { name: 'General physician', detail: 'Everyday health concerns', icon: FirstAidKit },
  { name: 'Cardiology', detail: 'Heart and circulation', icon: Heartbeat },
  { name: 'Dermatology', detail: 'Skin, hair and nails', icon: FirstAidKit },
  { name: 'Orthopaedics', detail: 'Bones, joints and mobility', icon: Stethoscope },
]

const benefits = [
  { icon: ShieldCheck, title: 'Verified care providers', description: 'Clinic and doctor information designed to be clear and trustworthy.' },
  { icon: CalendarCheck, title: 'Convenient appointments', description: 'Find a suitable clinic and choose an appointment time that works.' },
  { icon: Clock, title: 'Less waiting, more clarity', description: 'Keep appointment details and updates together in one place.' },
]

function App() {
  const [specialty, setSpecialty] = useState('')
  const [location, setLocation] = useState('')
  const [searchMessage, setSearchMessage] = useState('')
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

  function handleSearch(event) {
    event.preventDefault()
    const selected = [specialty, location].filter(Boolean).join(' near ')
    setSearchMessage(
      selected
        ? `Search criteria saved: ${selected}. Live clinic search will be available when the booking API is connected.`
        : 'Choose a speciality or enter a location to narrow your clinic search.',
    )
  }

  return (
    <div className="site-shell">
      <header className="site-header">
        <a className="brand" href="#" aria-label="MEDISLOT home">
          <span className="brand-mark"><Heartbeat size={23} weight="bold" /></span>
          <span>medi<span>slot</span></span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#specialties">Specialities</a>
          <a href="#how-it-works">How it works</a>
          <a href="#why-medIslot">Why MEDISLOT</a>
        </nav>
        <div className="header-actions">
          {user ? (
            <>
              <span className="account-label">{user.email}</span>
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
                  <option value="">Choose a speciality</option>
                  <option>General physician</option>
                  <option>Cardiology</option>
                  <option>Dermatology</option>
                  <option>Orthopaedics</option>
                  <option>Paediatrics</option>
                  <option>Gynaecology</option>
                </select>
                <CaretDown className="field-caret" size={16} />
              </div>
              <label htmlFor="location">City or area</label>
              <div className="field-wrap">
                <MapPin size={19} />
                <input id="location" value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Enter a city or neighbourhood" />
              </div>
              <button className="button button-primary search-button" type="submit">Find appointments <ArrowRight size={18} /></button>
              {searchMessage && <p className="search-feedback" role="status">{searchMessage}</p>}
            </form>
            <div className="search-panel-foot"><ShieldCheck size={16} /> Your healthcare journey, organised in one place.</div>
          </div>
          <div className="hero-decoration decoration-one" />
          <div className="hero-decoration decoration-two" />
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
              <button className={specialty === name ? 'specialty-card selected' : 'specialty-card'} key={name} onClick={() => { setSpecialty(name); document.getElementById('specialty')?.focus(); }}>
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
