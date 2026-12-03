import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ImageIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/format.js'
import { PHOTO_ACCEPT, photoErrorMessage } from './photo-utils.js'

/**
 * Optional photo picker for the report box (spec §1.1).
 * The parent owns the state (usePhotoAttachment); this only renders it.
 */
export function PhotoField({ id, photo, signedIn, disabled, restored }) {
  const { t, i18n } = useTranslation('citizen')
  const inputRef = useRef(null)
  const labelId = `${id}-label`
  const errorId = `${id}-error`
  const hasPhoto = Boolean(photo.file)
  const uploading = photo.status === 'uploading'
  const failed = photo.status === 'failed'
  const percent = Math.round(photo.progress * 100)

  let errorText = null
  if (photo.pickCode) errorText = photoErrorMessage({ code: photo.pickCode }, t)
  else if (failed) errorText = photoErrorMessage(photo.failure ?? {}, t)

  const canRetry = failed && photo.failure?.status !== 401

  function onPick(event) {
    const next = event.target.files?.[0]
    event.target.value = '' // so picking the same file again still fires change
    if (next) photo.pick(next, { uploadNow: signedIn })
  }

  const openPicker = () => inputRef.current?.click()

  let statusLine = null
  if (photo.status === 'ready') {
    statusLine = (
      <span className="inline-flex items-center gap-1.5 text-success-text">
        <Check className="size-4" strokeWidth={2} aria-hidden="true" />
        {t('report.photo.attached')}
      </span>
    )
  } else if (uploading) {
    statusLine = (
      <span className="text-muted-foreground">
        {t('report.photo.uploading', { percent: formatNumber(percent, i18n.language) })}
      </span>
    )
  } else if (!failed && !signedIn) {
    statusLine = <span className="text-muted-foreground">{t('report.photo.uploadOnSubmit')}</span>
  }

  return (
    <div role="group" aria-labelledby={labelId} className="grid gap-2">
      <span id={labelId} className="text-sm font-medium">
        {t('report.photo.label')}{' '}
        <span className="font-normal text-muted-foreground">({t('actions.optional', { ns: 'common' })})</span>
      </span>

      <input
        ref={inputRef}
        type="file"
        accept={PHOTO_ACCEPT}
        tabIndex={-1}
        aria-label={t('report.photo.add')}
        className="sr-only"
        onChange={onPick}
        disabled={disabled}
      />

      {hasPhoto ? (
        <div className="flex flex-col gap-3 rounded-xl border bg-background p-3 sm:flex-row sm:items-start">
          <img
            src={photo.previewUrl}
            alt={t('report.photo.previewAlt')}
            width={80}
            height={80}
            className="size-20 shrink-0 rounded-lg border object-cover"
          />
          <div className="grid min-w-0 flex-1 content-start gap-2">
            <div aria-live="polite" className="text-sm">
              {statusLine}
            </div>

            {uploading ? (
              <progress
                value={percent}
                max={100}
                aria-label={t('report.photo.uploadingLabel')}
                className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary"
              />
            ) : null}

            {errorText ? (
              <p id={errorId} className="text-xs font-medium text-critical-text">
                {errorText}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {uploading ? (
                <Button type="button" variant="ghost" onClick={photo.cancel}>
                  {t('actions.cancel', { ns: 'common' })}
                </Button>
              ) : null}
              {canRetry ? (
                <Button type="button" variant="soft" onClick={photo.retry} disabled={disabled}>
                  {t('actions.retry', { ns: 'common' })}
                </Button>
              ) : null}
              <Button type="button" variant="ghost" onClick={openPicker} disabled={disabled || uploading}>
                {t('report.photo.change')}
              </Button>
              <Button type="button" variant="ghost" onClick={photo.remove} disabled={disabled}>
                {t('report.photo.remove')}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button type="button" variant="outline" onClick={openPicker} disabled={disabled}>
              <ImageIcon aria-hidden="true" />
              {t('report.photo.add')}
            </Button>
            <span className="text-xs text-muted-foreground">{t('report.photo.hint')}</span>
          </div>
          {errorText ? (
            <p id={errorId} className="text-xs font-medium text-critical-text">
              {errorText}
            </p>
          ) : null}
          {restored ? <p className="text-xs text-muted-foreground">{t('report.photo.restoredHint')}</p> : null}
        </div>
      )}
    </div>
  )
}
