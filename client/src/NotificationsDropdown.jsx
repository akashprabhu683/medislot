import { useEffect, useRef, useState, useCallback } from 'react'
import { Bell, Check, Checks, Clock, X } from '@phosphor-icons/react'
import { apiRequest } from './lib/api.js'

export default function NotificationsDropdown({ user }) {
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [markingAll, setMarkingAll] = useState(false)
  const dropdownRef = useRef(null)

  const reloadNotifications = useCallback(async () => {
    if (!user) return
    try {
      setLoading(true)
      const res = await apiRequest('/api/v1/notifications?limit=25')
      if (res?.data) {
        setNotifications(res.data.notifications || [])
        setUnreadCount(res.data.unreadCount || 0)
      }
    } catch {
      // Non-blocking
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    let active = true
    if (!user) return

    apiRequest('/api/v1/notifications?limit=25')
      .then((res) => {
        if (!active) return
        if (res?.data) {
          setNotifications(res.data.notifications || [])
          setUnreadCount(res.data.unreadCount || 0)
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [user])

  // Close on click outside or escape
  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleKeyDown)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  async function handleMarkAsRead(id, isRead) {
    if (isRead) return
    try {
      await apiRequest(`/api/v1/notifications/${id}/read`, { method: 'PATCH' })
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n))
      )
      setUnreadCount((c) => Math.max(0, c - 1))
    } catch {
      // Non-blocking
    }
  }

  async function handleMarkAllAsRead() {
    if (unreadCount === 0 || markingAll) return
    try {
      setMarkingAll(true)
      await apiRequest('/api/v1/notifications/mark-all-read', { method: 'POST' })
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, is_read: true, read_at: new Date().toISOString() }))
      )
      setUnreadCount(0)
    } catch {
      // Non-blocking
    } finally {
      setMarkingAll(false)
    }
  }

  function formatTime(isoString) {
    if (!isoString) return ''
    try {
      const d = new Date(isoString)
      return new Intl.DateTimeFormat('en-IN', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(d)
    } catch {
      return ''
    }
  }

  return (
    <div className="notifications-container" ref={dropdownRef}>
      <button
        type="button"
        className="notifications-bell-btn"
        aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => {
          setOpen((prev) => !prev)
          if (!open) reloadNotifications()
        }}
      >
        <Bell size={20} weight={unreadCount > 0 ? 'fill' : 'regular'} />
        {unreadCount > 0 && (
          <span className="notifications-badge" aria-hidden="true">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="notifications-popover"
          role="dialog"
          aria-label="In-app notifications"
        >
          <div className="notifications-header">
            <div className="notifications-header-title">
              <strong>Notifications</strong>
              {unreadCount > 0 && (
                <span className="unread-counter-tag">{unreadCount} unread</span>
              )}
            </div>
            <div className="notifications-header-actions">
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="mark-all-read-btn"
                  onClick={handleMarkAllAsRead}
                  disabled={markingAll}
                >
                  <Checks size={14} /> {markingAll ? 'Marking…' : 'Mark all read'}
                </button>
              )}
              <button
                type="button"
                className="close-popover-btn"
                aria-label="Close notifications"
                onClick={() => setOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="notifications-list" role="feed">
            {loading && notifications.length === 0 ? (
              <div className="notifications-empty">Loading notifications…</div>
            ) : notifications.length === 0 ? (
              <div className="notifications-empty">
                <Bell size={24} className="empty-bell-icon" />
                <p>No notifications yet</p>
                <small>Updates regarding your bookings and clinic schedules will appear here.</small>
              </div>
            ) : (
              notifications.map((item) => (
                <div
                  key={item.id}
                  className={`notification-item ${item.is_read ? 'is-read' : 'is-unread'}`}
                  onClick={() => handleMarkAsRead(item.id, item.is_read)}
                  role="article"
                >
                  <div className="notif-indicator-col">
                    {!item.is_read ? (
                      <span className="unread-dot" title="Unread notification" />
                    ) : (
                      <Check size={14} className="read-check" />
                    )}
                  </div>
                  <div className="notif-body">
                    <div className="notif-title-row">
                      <span className="notif-title">{item.title}</span>
                      <span className="notif-time">
                        <Clock size={11} /> {formatTime(item.created_at)}
                      </span>
                    </div>
                    <p className="notif-message">{item.message}</p>
                    {item.booking_reference && (
                      <div className="notif-booking-ref">
                        Ref: <span>{item.booking_reference}</span>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
