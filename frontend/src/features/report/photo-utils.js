import { errorMessage } from '@/lib/errors.js'

/**
 * Client-side photo rules for the report box (spec §1.2). These are friendly
 * first checks only: the server re-checks size, magic bytes and the image itself.
 */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024
export const PHOTO_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp'])
export const PHOTO_ACCEPT = 'image/*'

/** @returns {'PHOTO_TOO_LARGE' | 'PHOTO_UNSUPPORTED_TYPE' | null} */
export function checkPhotoFile(file) {
  if (file.size > PHOTO_MAX_BYTES) return 'PHOTO_TOO_LARGE'
  if (!PHOTO_TYPES.includes(file.type)) return 'PHOTO_UNSUPPORTED_TYPE'
  return null
}

/** True for errors that come from the photo endpoints or photo fields (not the complaint itself). */
export function isPhotoError(err) {
  const code = typeof err?.code === 'string' ? err.code : ''
  return code.startsWith('PHOTO_') || code === 'MEDIA_NOT_CONFIGURED'
}

/**
 * Only http(s) URLs from the API are rendered as images or links.
 * @returns {string | null}
 */
export function safePhotoUrl(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? value : null
  } catch {
    return null
  }
}

/**
 * A friendly sentence for an error raised while adding or uploading a photo.
 * Codes come from api/client.js (err.status / err.code / err.retryAfter).
 */
export function photoErrorMessage(err, t) {
  const code = typeof err?.code === 'string' ? err.code : ''
  const status = err?.status

  if (code === 'ABORTED') return t('report.photo.errors.cancelled')
  if (status === 401) return t('report.photo.errors.signedOut')
  if (status === 429) {
    return err.retryAfter
      ? t('report.photo.errors.rateLimited', { seconds: err.retryAfter })
      : t('report.photo.errors.rateLimitedNoTime')
  }
  if (status === 413 || code === 'PHOTO_TOO_LARGE') return t('report.photo.errors.tooLarge')
  if (status === 415 || code === 'PHOTO_UNSUPPORTED_TYPE') return t('report.photo.errors.unsupported')
  if (code === 'PHOTO_NOT_FOUND') return t('report.photo.errors.notFound')
  if (status === 422 || code === 'PHOTO_INVALID') return t('report.photo.errors.invalid')
  if (status === 503 || code === 'MEDIA_NOT_CONFIGURED') return t('report.photo.errors.unavailable')
  if (code === 'NETWORK_ERROR') return t('report.photo.errors.network')
  return errorMessage(err, t)
}
