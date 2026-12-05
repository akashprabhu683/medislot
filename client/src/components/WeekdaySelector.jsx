const BASE_DAYS = [
  { key: 'mon', value: 1, short: 'Mon', full: 'Monday' },
  { key: 'tue', value: 2, short: 'Tue', full: 'Tuesday' },
  { key: 'wed', value: 3, short: 'Wed', full: 'Wednesday' },
  { key: 'thu', value: 4, short: 'Thu', full: 'Thursday' },
  { key: 'fri', value: 5, short: 'Fri', full: 'Friday' },
  { key: 'sat', value: 6, short: 'Sat', full: 'Saturday' },
  { key: 'sun', value: 0, short: 'Sun', full: 'Sunday' },
]

export default function WeekdaySelector({
  selectedDays = [],
  onChange,
  sundayValue = 0,
  asString = false,
  disabled = false,
  ariaLabel = 'Select weekdays',
}) {
  const days = BASE_DAYS.map((d) => {
    const raw = d.key === 'sun' ? sundayValue : d.value
    return { ...d, outValue: asString ? String(raw) : raw }
  })

  const normalizedSet = new Set(selectedDays.map((v) => String(v)))

  function toggleDay(outValue) {
    if (disabled) return
    const key = String(outValue)
    const exists = normalizedSet.has(key)
    const next = exists
      ? selectedDays.filter((d) => String(d) !== key)
      : Array.from(new Set([...selectedDays, outValue]))
    onChange?.(next)
  }

  return (
    <div className="ms-weekday-selector" role="group" aria-label={ariaLabel}>
      {days.map((day) => {
        const isSelected = normalizedSet.has(String(day.outValue))
        return (
          <button
            key={day.key}
            type="button"
            disabled={disabled}
            aria-label={day.full}
            aria-pressed={isSelected}
            className={`ms-weekday-chip ${isSelected ? 'is-selected' : ''}`}
            onClick={() => toggleDay(day.outValue)}
          >
            {day.short}
          </button>
        )
      })}
    </div>
  )
}
