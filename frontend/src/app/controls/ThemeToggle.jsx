import { useTranslation } from 'react-i18next'
import { Moon, Sun } from 'lucide-react'
import { useTheme } from '@/app/theme/theme-context.js'
import { IconButton } from './IconButton.jsx'

/** ☀/☾ toggle (spec §5.4). Flips the theme and remembers the choice. */
export function ThemeToggle({ className }) {
  const { t } = useTranslation('common')
  const { resolved, toggle } = useTheme()
  const isDark = resolved === 'dark'
  const label = isDark ? t('theme.switchToLight') : t('theme.switchToDark')

  return (
    <IconButton label={label} onClick={toggle} className={className}>
      {isDark ? (
        <Sun className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Moon className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
      )}
    </IconButton>
  )
}
