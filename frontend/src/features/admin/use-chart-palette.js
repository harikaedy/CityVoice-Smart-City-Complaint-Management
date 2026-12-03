import { useEffect, useState } from 'react'
import { useTheme } from '@/app/theme/theme-context.js'

/**
 * Chart colours read from the Indigo Night CSS variables at render time
 * (spec §5.4: no hard-coded colours). They are re-read whenever the theme
 * changes: the ThemeProvider flips the `.dark` class in an effect that runs
 * after ours, so a MutationObserver on <html class> catches the real switch.
 */
const VARS = {
  chart1: '--chart-1',
  chart2: '--chart-2',
  chart3: '--chart-3',
  chart4: '--chart-4',
  chart5: '--chart-5',
  primary: '--primary',
  critical: '--critical',
  warning: '--warning',
  success: '--success',
  foreground: '--foreground',
  muted: '--muted-foreground',
  border: '--border',
  card: '--card',
  accent: '--accent',
}

function readPalette() {
  if (typeof window === 'undefined') return {}
  const styles = window.getComputedStyle(document.documentElement)
  const palette = {}
  for (const [name, cssVar] of Object.entries(VARS)) {
    palette[name] = styles.getPropertyValue(cssVar).trim()
  }
  return palette
}

const samePalette = (a, b) => Object.keys(VARS).every((key) => a[key] === b[key])

export function useChartPalette() {
  const { resolved } = useTheme()
  const [palette, setPalette] = useState(readPalette)

  useEffect(() => {
    const update = () => {
      const next = readPalette()
      setPalette((prev) => (samePalette(prev, next) ? prev : next))
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [resolved])

  return palette
}

/** Status / urgency → palette colour (spec §5.1 tones). */
export const STATUS_COLOR = { New: 'primary', 'In Progress': 'warning', Resolved: 'success' }
export const URGENCY_COLOR = { Critical: 'critical', High: 'warning', Low: 'success' }
