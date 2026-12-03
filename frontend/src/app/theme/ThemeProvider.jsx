import { useCallback, useEffect, useMemo, useState } from 'react'
import { THEME_STORAGE_KEY, ThemeContext } from './theme-context.js'

const DARK_QUERY = '(prefers-color-scheme: dark)'

function readStoredMode() {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

function writeStoredMode(mode) {
  try {
    if (mode === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY)
    else window.localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
}

function systemPrefersDark() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.(DARK_QUERY).matches)
}

/** Put the theme on <html> without animating every colour transition. */
function applyTheme(resolved) {
  const root = document.documentElement
  root.classList.add('cv-theme-switching')
  root.classList.toggle('dark', resolved === 'dark')
  root.style.colorScheme = resolved
  // Two frames: the class swap paints first, then transitions come back.
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('cv-theme-switching')))
}

/**
 * Light/dark theme (spec §5.4). The inline script in index.html already put the
 * right class on <html> before first paint; this keeps it in sync afterwards and
 * follows the device live while the mode is 'system'.
 */
export function ThemeProvider({ children }) {
  const [mode, setModeState] = useState(readStoredMode)
  const [systemDark, setSystemDark] = useState(systemPrefersDark)

  useEffect(() => {
    const media = window.matchMedia?.(DARK_QUERY)
    if (!media) return undefined
    const onChange = (event) => setSystemDark(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  // Another tab changed the theme.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === THEME_STORAGE_KEY || event.key === null) setModeState(readStoredMode())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const resolved = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode

  useEffect(() => {
    applyTheme(resolved)
  }, [resolved])

  const setMode = useCallback((next) => {
    const value = next === 'light' || next === 'dark' ? next : 'system'
    writeStoredMode(value)
    setModeState(value)
  }, [])

  const toggle = useCallback(() => {
    setMode(resolved === 'dark' ? 'light' : 'dark')
  }, [resolved, setMode])

  const followSystem = useCallback(() => setMode('system'), [setMode])

  // `useSystem` is the spec name; `followSystem` is the same function under a
  // name the rules-of-hooks lint won't mistake for a hook when destructured.
  const value = useMemo(
    () => ({ resolved, mode, toggle, setMode, useSystem: followSystem, followSystem }),
    [resolved, mode, toggle, setMode, followSystem],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
