import { useId, useMemo, useRef, useState } from 'react'
import { CalendarBlank, CaretLeft, CaretRight, X } from '@phosphor-icons/react'
import { broadcastMenuOpen, useDismissibleMenu } from './menuCoordinator.js'

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function parseYmd(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null
  const [y, m, d] = ymd.split('-').map(Number)
  return { year: y, month: m, day: d }
}

function formatYmd(year, month, day) {
  const m = String(month).padStart(2, '0')
  const d = String(day).padStart(2, '0')
  return `${year}-${m}-${d}`
}

function formatDisplayDate(ymd) {
  const parts = parseYmd(ymd)
  if (!parts) return ''
  return `${String(parts.day).padStart(2, '0')} ${MONTHS[parts.month - 1].slice(0, 3)} ${parts.year}`
}

function getTodayYmd() {
  const now = new Date()
  return formatYmd(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function mondayFirstWeekday(year, month, day) {
  const sun0 = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return sun0 === 0 ? 6 : sun0 - 1
}

export default function CustomDatePicker({
  id,
  value = '',
  onChange,
  min = '',
  max = '',
  placeholder = 'Select date',
  ariaLabel = 'Select date',
  disabled = false,
  clearable = false,
  className = '',
}) {
  const menuId = useId()
  const containerRef = useRef(null)
  const todayYmd = useMemo(() => getTodayYmd(), [])
  const initialParts = parseYmd(value) || parseYmd(min) || parseYmd(todayYmd)

  const [isOpen, setIsOpen] = useState(false)
  const [viewYear, setViewYear] = useState(initialParts.year)
  const [viewMonth, setViewMonth] = useState(initialParts.month)

  useDismissibleMenu({
    isOpen,
    onClose: () => setIsOpen(false),
    containerRef,
    menuId,
  })

  function openCalendar() {
    if (disabled) return
    if (isOpen) {
      setIsOpen(false)
      return
    }
    const target = parseYmd(value) || parseYmd(min) || parseYmd(todayYmd)
    setViewYear(target.year)
    setViewMonth(target.month)
    broadcastMenuOpen(menuId)
    setIsOpen(true)
  }

  function prevMonth() {
    if (viewMonth === 1) {
      setViewMonth(12)
      setViewYear((y) => y - 1)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  function nextMonth() {
    if (viewMonth === 12) {
      setViewMonth(1)
      setViewYear((y) => y + 1)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const cells = useMemo(() => {
    const totalDays = daysInMonth(viewYear, viewMonth)
    const leadingBlanks = mondayFirstWeekday(viewYear, viewMonth, 1)
    const items = []
    for (let i = 0; i < leadingBlanks; i += 1) {
      items.push({ key: `blank-${i}`, empty: true })
    }
    for (let day = 1; day <= totalDays; day += 1) {
      const ymd = formatYmd(viewYear, viewMonth, day)
      const isDisabled = Boolean((min && ymd < min) || (max && ymd > max))
      items.push({
        key: ymd,
        day,
        ymd,
        isToday: ymd === todayYmd,
        isSelected: ymd === value,
        isDisabled,
      })
    }
    return items
  }, [viewYear, viewMonth, min, max, todayYmd, value])

  return (
    <div ref={containerRef} className={`ms-datepicker ${isOpen ? 'is-open' : ''} ${className}`}>
      <button
        id={id}
        type="button"
        className="ms-dropdown-trigger ms-datepicker-trigger"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={openCalendar}
      >
        <span className="ms-dropdown-value">
          <CalendarBlank size={16} className="ms-dropdown-icon" />
          <span className={value ? '' : 'ms-dropdown-placeholder'}>
            {value ? formatDisplayDate(value) : placeholder}
          </span>
        </span>
        <span className="ms-dropdown-actions">
          {clearable && value && !disabled ? (
            <span
              role="button"
              tabIndex={0}
              className="ms-dropdown-clear"
              aria-label="Clear date"
              onClick={(e) => {
                e.stopPropagation()
                onChange?.('')
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  e.stopPropagation()
                  onChange?.('')
                }
              }}
            >
              <X size={14} weight="bold" />
            </span>
          ) : null}
        </span>
      </button>

      {isOpen ? (
        <div className="ms-popover ms-datepicker-popover" role="dialog" aria-label={ariaLabel}>
          <div className="ms-datepicker-header">
            <button type="button" className="ms-cal-nav" aria-label="Previous month" onClick={prevMonth}>
              <CaretLeft size={15} weight="bold" />
            </button>
            <div className="ms-cal-title">
              <span>{MONTHS[viewMonth - 1]}</span>
              <select
                className="ms-cal-year-select"
                aria-label="Select year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
              >
                {Array.from({ length: 11 }, (_, idx) => viewYear - 3 + idx).map((yr) => (
                  <option key={yr} value={yr}>{yr}</option>
                ))}
              </select>
            </div>
            <button type="button" className="ms-cal-nav" aria-label="Next month" onClick={nextMonth}>
              <CaretRight size={15} weight="bold" />
            </button>
            <button
              type="button"
              className="ms-popover-close"
              aria-label="Close calendar"
              onClick={() => setIsOpen(false)}
            >
              <X size={14} weight="bold" />
            </button>
          </div>

          <div className="ms-cal-weekdays">
            {WEEKDAYS.map((wd) => (
              <span key={wd} className="ms-cal-weekday">{wd}</span>
            ))}
          </div>

          <div className="ms-cal-grid">
            {cells.map((cell) =>
              cell.empty ? (
                <span key={cell.key} className="ms-cal-blank" />
              ) : (
                <button
                  key={cell.key}
                  type="button"
                  disabled={cell.isDisabled}
                  className={`ms-cal-day ${cell.isSelected ? 'is-selected' : ''} ${cell.isToday ? 'is-today' : ''}`}
                  aria-label={formatDisplayDate(cell.ymd)}
                  aria-pressed={cell.isSelected}
                  onClick={() => {
                    onChange?.(cell.ymd)
                    setIsOpen(false)
                  }}
                >
                  {cell.day}
                </button>
              ),
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
