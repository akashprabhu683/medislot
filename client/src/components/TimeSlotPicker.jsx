import { useMemo } from 'react'
import { Clock, SunHorizon, Sun, MoonStars } from '@phosphor-icons/react'

function getHourInTimezone(isoString, timeZone = 'Asia/Kolkata') {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hour12: false,
      timeZone,
    }).formatToParts(new Date(isoString))
    const hourPart = parts.find((p) => p.type === 'hour')?.value
    return Number(hourPart ?? 0)
  } catch {
    return new Date(isoString).getHours()
  }
}

export default function TimeSlotPicker({
  slots = [],
  selectedSlotStart = '',
  onSelectSlot,
  formatSlotLabel,
  timeZone = 'Asia/Kolkata',
  loading = false,
  error = '',
  emptyMessage = 'No open slots on selected date.',
  actionLabel = 'Book',
  disabled = false,
}) {
  const grouped = useMemo(() => {
    const groups = {
      Morning: [],
      Afternoon: [],
      Evening: [],
    }
    for (const slot of slots) {
      const hour = getHourInTimezone(slot.slot_start_at, timeZone)
      if (hour < 12) groups.Morning.push(slot)
      else if (hour < 17) groups.Afternoon.push(slot)
      else groups.Evening.push(slot)
    }
    return [
      { key: 'Morning', icon: <SunHorizon size={14} />, items: groups.Morning },
      { key: 'Afternoon', icon: <Sun size={14} />, items: groups.Afternoon },
      { key: 'Evening', icon: <MoonStars size={14} />, items: groups.Evening },
    ].filter((g) => g.items.length > 0)
  }, [slots, timeZone])

  if (loading) {
    return (
      <div className="ms-slot-skeleton" aria-busy="true" aria-label="Loading available time slots">
        <span className="ms-skeleton-chip" />
        <span className="ms-skeleton-chip" />
        <span className="ms-skeleton-chip" />
        <span className="ms-skeleton-chip" />
      </div>
    )
  }

  if (error) {
    return <p className="slot-empty error-text" role="alert">{error}</p>
  }

  if (!slots || slots.length === 0) {
    return <p className="slot-empty">{emptyMessage}</p>
  }

  return (
    <div className="ms-slot-groups" role="group" aria-label="Available appointment time slots">
      {grouped.map((group) => (
        <div key={group.key} className="ms-slot-group">
          <div className="ms-slot-group-header">
            {group.icon}
            <span>{group.key}</span>
          </div>
          <div className="slot-list">
            {group.items.map((slot) => {
              const label = formatSlotLabel ? formatSlotLabel(slot.slot_start_at, timeZone) : slot.slot_start_at
              const isSelected = selectedSlotStart === slot.slot_start_at
              const isUnavailable = slot.available === false
              return (
                <button
                  key={slot.slot_start_at}
                  type="button"
                  disabled={disabled || isUnavailable}
                  aria-pressed={isSelected}
                  className={`slot-button ms-slot-chip ${isSelected ? 'is-selected' : ''} ${isUnavailable ? 'is-unavailable' : ''}`}
                  onClick={() => onSelectSlot?.(slot)}
                >
                  <Clock size={14} />
                  <span>{label}</span>
                  {actionLabel ? <span className="ms-slot-action">· {actionLabel}</span> : null}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
