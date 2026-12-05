import { useId, useMemo, useRef, useState } from 'react'
import { Clock, X } from '@phosphor-icons/react'
import { broadcastMenuOpen, useDismissibleMenu } from './menuCoordinator.js'

function formatTime12h(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || 'Select time'
  const [h, m] = hhmm.split(':').map(Number)
  const suffix = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`
}

const TIME_GROUPS = [
  {
    label: 'Morning',
    times: ['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30'],
  },
  {
    label: 'Afternoon',
    times: ['12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30'],
  },
  {
    label: 'Evening',
    times: ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30'],
  },
]

export default function CustomTimePicker({
  id,
  value = '',
  onChange,
  min = '',
  max = '',
  placeholder = 'Select time',
  ariaLabel = 'Select time',
  disabled = false,
  className = '',
}) {
  const menuId = useId()
  const containerRef = useRef(null)
  const [isOpen, setIsOpen] = useState(false)

  useDismissibleMenu({
    isOpen,
    onClose: () => setIsOpen(false),
    containerRef,
    menuId,
  })

  const [hourVal, minuteVal] = useMemo(() => {
    if (!value || !/^\d{2}:\d{2}$/.test(value)) return ['09', '00']
    return value.split(':')
  }, [value])

  function toggleOpen() {
    if (disabled) return
    if (isOpen) {
      setIsOpen(false)
      return
    }
    broadcastMenuOpen(menuId)
    setIsOpen(true)
  }

  function isTimeDisabled(t) {
    return Boolean((min && t < min) || (max && t > max))
  }

  return (
    <div ref={containerRef} className={`ms-timepicker ${isOpen ? 'is-open' : ''} ${className}`}>
      <button
        id={id}
        type="button"
        className="ms-dropdown-trigger ms-timepicker-trigger"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={toggleOpen}
      >
        <span className="ms-dropdown-value">
          <Clock size={16} className="ms-dropdown-icon" />
          <span className={value ? '' : 'ms-dropdown-placeholder'}>
            {value ? formatTime12h(value) : placeholder}
          </span>
        </span>
      </button>

      {isOpen ? (
        <div className="ms-popover ms-timepicker-popover" role="dialog" aria-label={ariaLabel}>
          <div className="ms-popover-header">
            <span className="ms-popover-title">{ariaLabel}</span>
            <button
              type="button"
              className="ms-popover-close"
              aria-label="Close time picker"
              onClick={() => setIsOpen(false)}
            >
              <X size={14} weight="bold" />
            </button>
          </div>

          <div className="ms-timepicker-groups">
            {TIME_GROUPS.map((group) => (
              <div key={group.label} className="ms-timepicker-group">
                <span className="ms-timepicker-group-label">{group.label}</span>
                <div className="ms-timepicker-chips">
                  {group.times.map((t) => {
                    const isSelected = t === value
                    const chipDisabled = isTimeDisabled(t)
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={chipDisabled}
                        className={`ms-time-chip ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => {
                          onChange?.(t)
                          setIsOpen(false)
                        }}
                      >
                        {formatTime12h(t)}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="ms-timepicker-exact">
            <span className="ms-timepicker-group-label">Exact time</span>
            <div className="ms-timepicker-exact-row">
              <select
                aria-label="Hour"
                value={hourVal}
                onChange={(e) => onChange?.(`${e.target.value}:${minuteVal}`)}
              >
                {Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')).map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
              <span>:</span>
              <select
                aria-label="Minute"
                value={minuteVal}
                onChange={(e) => onChange?.(`${hourVal}:${e.target.value}`)}
              >
                {['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
