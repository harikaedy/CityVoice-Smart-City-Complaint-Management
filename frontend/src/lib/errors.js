import i18n from '@/i18n/index.js'

/**
 * Turn an error thrown by api/client.js ({status, code, retryAfter}) into a
 * translated, user-facing sentence. Backend `code`s map to `errors.codes.*`;
 * anything unknown falls back by HTTP status.
 *
 *   catch (err) { setError(errorMessage(err)) }
 */
export function errorMessage(err, t = i18n.t.bind(i18n)) {
  if (!err || typeof err.status !== 'number') return t('errors.network', { ns: 'common' })

  const { status, code, retryAfter } = err
  if (status === 429) {
    return retryAfter
      ? t('errors.rateLimited', { ns: 'common', seconds: retryAfter })
      : t('errors.rateLimitedNoTime', { ns: 'common' })
  }
  if (code && i18n.exists(`errors.codes.${code}`, { ns: 'common' })) {
    return t(`errors.codes.${code}`, { ns: 'common' })
  }
  if (status === 401) return t('errors.unauthorized', { ns: 'common' })
  if (status === 403) return t('errors.forbidden', { ns: 'common' })
  if (status === 404) return t('errors.notFound', { ns: 'common' })
  if (status === 409) return t('errors.conflict', { ns: 'common' })
  if (status === 422) return t('errors.validation', { ns: 'common' })
  if (status >= 500) return t('errors.server', { ns: 'common' })
  return t('errors.generic', { ns: 'common' })
}

/** True for 401s: the session is gone and the user should sign in again. */
export const isUnauthorized = (err) => err?.status === 401
