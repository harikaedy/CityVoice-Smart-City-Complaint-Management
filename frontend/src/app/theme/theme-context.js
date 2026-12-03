import { createContext, useContext } from 'react'

/** localStorage key; mirrored by the inline script in index.html. */
export const THEME_STORAGE_KEY = 'cv-theme'

/**
 * Theme context value:
 * {
 *   resolved: 'light' | 'dark',          // what is on screen now
 *   mode: 'system' | 'light' | 'dark',   // 'system' = follow the device live
 *   toggle(): void,                      // flip light <-> dark and remember it
 *   setMode(mode): void,                 // explicit choice ('system' clears the stored one)
 *   useSystem(): void,                   // "Use device theme" (call as theme.useSystem())
 *   followSystem(): void,                // same; safe to destructure (not hook-named)
 * }
 */
export const ThemeContext = createContext(null)

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>')
  return ctx
}
