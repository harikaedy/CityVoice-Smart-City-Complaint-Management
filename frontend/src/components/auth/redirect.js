/**
 * Only same-site paths are allowed as a post-login destination. "//evil.com" and
 * "/\evil.com" are protocol-relative URLs to the browser, so both are rejected.
 * Pointing back at /login would loop, so that is rejected too.
 */
export function isSafeNext(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return false
  if (value.startsWith('//') || value.startsWith('/\\')) return false
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login/')) return false
  return true
}

/** Where to send a user right after sign-in. */
export function postLoginPath(user, next) {
  if (isSafeNext(next)) return next
  return user?.role === 'admin' ? '/admin' : '/submit'
}

export function loginPathFor(pathname, search = '') {
  return `/login?next=${encodeURIComponent(pathname + search)}`
}
