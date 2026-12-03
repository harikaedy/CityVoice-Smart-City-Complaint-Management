/** Friendly copy for auth request failures (err comes from api/client.js). */
export function authErrorMessage(err, kind = 'google') {
  if (typeof err?.status !== 'number') {
    return 'We could not reach CityVoice. Please check your connection and try again.'
  }
  if (err.status === 503) {
    return 'Google sign-in is not configured on the server yet. Please try again later.'
  }
  if (kind === 'google' && err.status === 401) {
    return 'Google could not confirm that sign-in. Please try again.'
  }
  if (kind === 'dev' && err.status === 404) {
    return 'Demo sign-in is turned off on the server.'
  }
  if (kind === 'dev' && err.status === 422) {
    return 'Please enter a valid email address.'
  }
  return 'Sign-in failed. Please try again in a moment.'
}
