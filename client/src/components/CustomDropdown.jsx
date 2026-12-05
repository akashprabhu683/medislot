import { useId, useMemo, useRef, useState } from 'react'
import { CaretDown, Check, MagnifyingGlass, X } from '@phosphor-icons/react'
import { broadcastMenuOpen, useDismissibleMenu } from './menuCoordinator.js'

export default function CustomDropdown({
  id,
  value = '',
  onChange,
  options = [],
  placeholder = 'Select an option',
  searchable = false,
  searchPlaceholder = 'Search options…',
  emptyText = 'No matching options',
  clearable = false,
  disabled = false,
  ariaLabel,
  className = '',
  invalid = false,
}) {
  const menuId = useId()
  const containerRef = useRef(null)
  const searchInputRef = useRef(null)
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState(-1)

  useDismissibleMenu({
    isOpen,
    onClose: () => {
      setIsOpen(false)
      setQuery('')
      setHighlightedIndex(-1)
    },
    containerRef,
    menuId,
  })

  const selectedOption = useMemo(
    () => options.find((opt) => String(opt.value) === String(value)) ?? null,
    [options, value],
  )

  const filteredOptions = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    if (!normalized) return options
    return options.filter((opt) => {
      const label = String(opt.label ?? '').toLowerCase()
      const desc = String(opt.description ?? '').toLowerCase()
      return label.includes(normalized) || desc.includes(normalized)
    })
  }, [options, query])

  function toggleOpen() {
    if (disabled) return
    if (isOpen) {
      setIsOpen(false)
      setQuery('')
      return
    }
    broadcastMenuOpen(menuId)
    setIsOpen(true)
    setHighlightedIndex(0)
    if (searchable) {
      setTimeout(() => searchInputRef.current?.focus(), 10)
    }
  }

  function selectOption(opt) {
    if (opt.disabled) return
    onChange?.(opt.value)
    setIsOpen(false)
    setQuery('')
    setHighlightedIndex(-1)
  }

  function handleTriggerKeyDown(event) {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!isOpen) {
        toggleOpen()
      } else if (event.key === 'ArrowDown') {
        setHighlightedIndex((prev) => Math.min(prev + 1, filteredOptions.length - 1))
      } else if (event.key === 'Enter' && highlightedIndex >= 0 && filteredOptions[highlightedIndex]) {
        selectOption(filteredOptions[highlightedIndex])
      }
    } else if (event.key === 'ArrowUp' && isOpen) {
      event.preventDefault()
      setHighlightedIndex((prev) => Math.max(prev - 1, 0))
    }
  }

  return (
    <div
      ref={containerRef}
      className={`ms-dropdown ${isOpen ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''} ${className}`}
    >
      <button
        id={id}
        type="button"
        className={`ms-dropdown-trigger ${invalid ? 'is-invalid' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel || placeholder}
        disabled={disabled}
        onClick={toggleOpen}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="ms-dropdown-value">
          {selectedOption?.icon ? <span className="ms-dropdown-icon">{selectedOption.icon}</span> : null}
          <span className={selectedOption ? '' : 'ms-dropdown-placeholder'}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <span className="ms-dropdown-actions">
          {clearable && value !== '' && !disabled ? (
            <span
              role="button"
              tabIndex={0}
              className="ms-dropdown-clear"
              aria-label="Clear selection"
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
          <CaretDown size={15} weight="bold" className={`ms-dropdown-caret ${isOpen ? 'is-rotated' : ''}`} />
        </span>
      </button>

      {isOpen ? (
        <div className="ms-popover ms-dropdown-menu" role="dialog" aria-label={ariaLabel || placeholder}>
          <div className="ms-popover-header">
            <span className="ms-popover-title">{ariaLabel || placeholder}</span>
            <button
              type="button"
              className="ms-popover-close"
              aria-label="Close menu"
              onClick={() => {
                setIsOpen(false)
                setQuery('')
              }}
            >
              <X size={14} weight="bold" />
            </button>
          </div>

          {searchable ? (
            <div className="ms-dropdown-search">
              <MagnifyingGlass size={15} className="ms-dropdown-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                className="ms-dropdown-search-input"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setHighlightedIndex(0)
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
              />
              {query ? (
                <button
                  type="button"
                  className="ms-dropdown-search-clear"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                >
                  <X size={13} weight="bold" />
                </button>
              ) : null}
            </div>
          ) : null}

          <ul className="ms-dropdown-list" role="listbox">
            {filteredOptions.length === 0 ? (
              <li className="ms-dropdown-empty">{emptyText}</li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = String(opt.value) === String(value)
                const isHighlighted = idx === highlightedIndex
                return (
                  <li key={`${opt.value}-${idx}`} role="option" aria-selected={isSelected}>
                    <button
                      type="button"
                      disabled={opt.disabled}
                      className={`ms-dropdown-option ${isSelected ? 'is-selected' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}
                      onClick={() => selectOption(opt)}
                    >
                      <span className="ms-dropdown-option-main">
                        {opt.icon ? <span className="ms-dropdown-icon">{opt.icon}</span> : null}
                        <span className="ms-dropdown-option-text">
                          <span className="ms-dropdown-option-label">{opt.label}</span>
                          {opt.description ? (
                            <span className="ms-dropdown-option-desc">{opt.description}</span>
                          ) : null}
                        </span>
                      </span>
                      {isSelected ? <Check size={15} weight="bold" className="ms-dropdown-check" /> : null}
                    </button>
                  </li>
                )
              })
            )}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
