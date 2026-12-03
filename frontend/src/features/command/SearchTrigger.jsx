import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'
import { IconButton } from '@/app/controls/IconButton.jsx'
import { cn } from '@/lib/utils'
import { shortcutLabel, useCommandPalette } from './command-context.js'

/**
 * Opens the ⌘K palette. `compact` renders an icon button (phones); otherwise a
 * search-field-looking button with the shortcut hint.
 */
export function SearchTrigger({ compact = false, className }) {
  const { t } = useTranslation('common')
  const { openPalette } = useCommandPalette()
  const shortcut = shortcutLabel()

  if (compact) {
    return (
      <IconButton label={t('search.open')} tooltip={`${t('search.open')} · ${shortcut}`} onClick={openPalette} className={className}>
        <Search className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
      </IconButton>
    )
  }

  return (
    <button
      type="button"
      onClick={openPalette}
      aria-keyshortcuts="Meta+K Control+K /"
      className={cn(
        'inline-flex h-9 w-full max-w-64 items-center gap-2 rounded-lg border bg-card px-3 text-sm text-muted-foreground shadow-card transition-colors hover:border-primary/40 hover:text-foreground',
        className,
      )}
    >
      <Search className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className="flex-1 truncate text-left">{t('search.label')}</span>
      <kbd className="hidden rounded-md border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
        {shortcut}
      </kbd>
    </button>
  )
}
