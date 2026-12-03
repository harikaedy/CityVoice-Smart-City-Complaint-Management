import { lazy } from 'react'

// Messages browsers use when a dynamic import() can't fetch its chunk, which
// usually means a redeploy replaced the hashed file this tab was built against.
const CHUNK_ERROR_PATTERNS = [
  /Failed to fetch dynamically imported module/i, // Chromium
  /Importing a module script failed/i, // Safari
  /error loading dynamically imported module/i, // Firefox
]

/** True when `error` is a failed lazy-chunk load (stale build after a redeploy). */
export function isChunkLoadError(error) {
  if (!error) return false
  if (error.name === 'ChunkLoadError') return true
  const message = typeof error.message === 'string' ? error.message : ''
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message))
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * `React.lazy` with a retry: if the dynamic import fails, wait `delayMs` and
 * try again, up to `retries` more times, then rethrow the last error so the
 * nearest ErrorBoundary can offer a reload.
 */
export function lazyWithRetry(importer, { retries = 1, delayMs = 1000 } = {}) {
  return lazy(async () => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await importer()
      } catch (error) {
        if (attempt >= retries) throw error
        await wait(delayMs)
      }
    }
  })
}
