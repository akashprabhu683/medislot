import { useState } from 'react'
import {
  Activity,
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
  { name: 'Dermatology', detail: 'Skin, hair and nails', icon: Activity },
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
          <a className="login-link" href="#get-started">Log in</a>
          <a className="button button-dark button-small" href="#get-started">Get started <ArrowRight size={16} /></a>
        </div>
      </header>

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

      <footer className="site-footer">
        <a className="brand footer-brand" href="#"><span className="brand-mark"><Heartbeat size={21} weight="bold" /></span><span>medi<span>slot</span></span></a>
        <p>Making healthcare appointments easier to navigate.</p>
        <span className="copyright">© {new Date().getFullYear()} MEDISLOT</span>
      </footer>
    </div>
  )
}

export default App
