import { useEffect, useState } from 'react'

// The on-screen keyboard shrinks the visual viewport by well over 150 px;
// URL-bar collapse and pinch-zoom changes stay below that or change scale.
const KEYBOARD_THRESHOLD_PX = 150

function isTextField(el) {
  if (!el || !(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA') return true
  if (el.tagName !== 'INPUT') return false
  const type = (el.getAttribute('type') || 'text').toLowerCase()
  return !['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image'].includes(type)
}

/**
 * True while the mobile on-screen keyboard is (probably) open: a text field has
 * focus and the visual viewport is much shorter than the layout viewport.
 * Used to hide the citizen bottom tabs (spec §8.9).
 */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return undefined

    const update = () => {
      const shrunk = window.innerHeight - vv.height * vv.scale > KEYBOARD_THRESHOLD_PX
      setOpen(shrunk && isTextField(document.activeElement))
    }

    vv.addEventListener('resize', update)
    window.addEventListener('focusin', update)
    window.addEventListener('focusout', update)
    return () => {
      vv.removeEventListener('resize', update)
      window.removeEventListener('focusin', update)
      window.removeEventListener('focusout', update)
    }
  }, [])

  return open
}
