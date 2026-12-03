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

/**
 * Where to send a user right after signing in on /login (spec §7.4):
 * a safe `next` wins; otherwise admins go to /admin and citizens home.
 */
export function postLoginPath(user, next) {
  if (isSafeNext(next)) return next
  return user?.role === 'admin' ? '/admin' : '/'
}

export function loginPathFor(pathname, search = '') {
  return `/login?next=${encodeURIComponent(pathname + search)}`
}
