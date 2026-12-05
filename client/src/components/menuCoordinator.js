import { useEffect } from 'react'

const CLOSE_MENUS_EVENT = 'medislot:close-menus'

export function broadcastMenuOpen(sourceId) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(CLOSE_MENUS_EVENT, { detail: { sourceId } }))
}

export function broadcastCloseAllMenus() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(CLOSE_MENUS_EVENT, { detail: { sourceId: null } }))
}

export function useDismissibleMenu({ isOpen, onClose, containerRef, menuId }) {
  useEffect(() => {
    if (!isOpen) return undefined

    function handlePointerDown(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        onClose()
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }

    function handleOtherMenuOpen(event) {
      if (event.detail?.sourceId !== menuId) {
        onClose()
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener(CLOSE_MENUS_EVENT, handleOtherMenuOpen)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener(CLOSE_MENUS_EVENT, handleOtherMenuOpen)
    }
  }, [isOpen, onClose, containerRef, menuId])
}
