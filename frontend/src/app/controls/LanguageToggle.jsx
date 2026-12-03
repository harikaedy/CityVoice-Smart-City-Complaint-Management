import { useTranslation } from 'react-i18next'
import { setLanguage } from '@/i18n/index.js'
import { cn } from '@/lib/utils'

/** EN / த switch (spec §9). Shows both; the active one is highlighted. */
export function LanguageToggle({ className }) {
  const { t, i18n } = useTranslation('common')
  const isTamil = i18n.language === 'ta'
  const label = isTamil ? t('language.switchToEnglish') : t('language.switchToTamil')

  const segment = (active) =>
    cn(
      'grid h-7 min-w-7 place-items-center rounded-[6px] px-1.5 text-xs font-semibold transition-colors',
      active ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground',
    )

  return (
    <button
      type="button"
      onClick={() => setLanguage(isTamil ? 'en' : 'ta')}
      aria-label={label}
      data-tip={label}
      className={cn('relative inline-flex h-11 items-center rounded-lg px-1 sm:h-9', className)}
    >
      <span className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5" aria-hidden="true">
        <span lang="en" className={segment(!isTamil)}>
          {t('language.shortEn')}
        </span>
        <span lang="ta" className={segment(isTamil)}>
          {t('language.shortTa')}
        </span>
      </span>
    </button>
  )
}
