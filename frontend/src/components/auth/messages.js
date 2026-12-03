import i18n from '@/i18n/index.js'

/** Friendly, translated copy for auth request failures (err comes from api/client.js). */
export function authErrorMessage(err, kind = 'google') {
  const t = (key) => i18n.t(`auth.errors.${key}`, { ns: 'common' })
  if (typeof err?.status !== 'number') return t('network')
  if (err.status === 503) return t('notConfigured')
  if (kind === 'google' && err.status === 401) return t('googleRejected')
  if (kind === 'dev' && err.status === 404) return t('demoOff')
  if (kind === 'dev' && err.status === 422) return t('invalidEmail')
  return t('generic')
}
