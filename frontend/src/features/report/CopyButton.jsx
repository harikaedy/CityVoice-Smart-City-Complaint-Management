import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { notify } from '@/lib/notify.js'
import { copyText } from './clipboard.js'

/** Icon button that copies `text`, flips to a check for a moment and toasts. */
export function CopyButton({ text, label, toast, className }) {
  const { t } = useTranslation('citizen')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(() => setCopied(false), 1800)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={className}
      aria-label={label}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true)
          notify.success(toast ?? t('toast.copied', { ns: 'common' }))
        } else {
          notify.error(t('toast.copyFailed', { ns: 'common' }))
        }
      }}
    >
      {copied ? <Check className="text-success-text" aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </Button>
  )
}
