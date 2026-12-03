import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { CommandPaletteContext } from './command-context.js'

// cmdk + the palette load on first open (spec §6.4, §12).
const CommandPalette = lazyWithRetry(() => import('./CommandPalette.jsx'))

function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

/**
 * Owns the palette's open state and its shortcuts: ⌘K / Ctrl+K toggle it from
 * anywhere; `/` opens it unless the user is typing in a field.
 */
export function CommandPaletteProvider({ children }) {
  const [open, setOpen] = useState(false)
  const [requested, setRequested] = useState(false) // load the chunk only once needed

  const openPalette = useCallback(() => {
    setRequested(true)
    setOpen(true)
  }, [])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.defaultPrevented || event.isComposing) return
      const key = event.key?.toLowerCase()
      if (key === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault()
        setRequested(true)
        setOpen((value) => !value)
        return
      }
      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey && !isTypingTarget(event.target)) {
        event.preventDefault()
        openPalette()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openPalette])

  // Warm the chunk when the browser is idle, so the first ⌘K feels instant.
  useEffect(() => {
    const warm = () => setRequested(true)
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(warm, { timeout: 4000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(warm, 2500)
    return () => window.clearTimeout(id)
  }, [])

  const value = useMemo(() => ({ open, setOpen, openPalette }), [open, openPalette])

  return (
    <CommandPaletteContext.Provider value={value}>
      {children}
      {requested && (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <CommandPalette open={open} onOpenChange={setOpen} />
          </Suspense>
        </ErrorBoundary>
      )}
    </CommandPaletteContext.Provider>
  )
}
