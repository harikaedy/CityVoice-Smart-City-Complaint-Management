import { createContext, useContext } from 'react'

/**
 * Command palette context value:
 * { open: boolean, setOpen(open: boolean): void, openPalette(): void }
 */
export const CommandPaletteContext = createContext(null)

export function useCommandPalette() {
  const ctx = useContext(CommandPaletteContext)
  if (!ctx) throw new Error('useCommandPalette must be used inside <CommandPaletteProvider>')
  return ctx
}

/** "⌘K" on Apple devices, "Ctrl K" elsewhere. */
export function shortcutLabel() {
  if (typeof navigator === 'undefined') return 'Ctrl K'
  const platform = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || ''
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl K'
}
