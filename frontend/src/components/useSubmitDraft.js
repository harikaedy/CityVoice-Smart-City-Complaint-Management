import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Draft preservation (F15) + idempotency key bookkeeping (F8) for the Submit form.
 *
 * Stored in sessionStorage under `cv:submit-draft` as:
 *   { v: 1, values: {description, location, photoUrl},
 *     attempt: {key, fingerprint} | null, savedAt }
 *
 * `attempt` is the idempotency key of the last submission that did not get a
 * definite answer, plus a fingerprint of the exact body it was sent with. Retrying
 * the same body reuses the key (the server then replays the original complaint
 * instead of creating a duplicate); a different body gets a fresh key. Because it
 * lives in the draft, a retry after a reload or a re-sign-in still reuses it.
 *
 * sessionStorage can be missing or throw (private mode, storage disabled, quota),
 * so every access is wrapped and the form keeps working without it.
 */

export const DRAFT_STORAGE_KEY = 'cv:submit-draft'
const SAVE_DELAY_MS = 400
const EMPTY_VALUES = { description: '', location: '', photoUrl: '' }

function getStorage() {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null // accessing the property itself can throw when storage is blocked
  }
}

function asString(value) {
  return typeof value === 'string' ? value : ''
}

function readDraft() {
  const storage = getStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(DRAFT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const values = {
      description: asString(parsed.values?.description),
      location: asString(parsed.values?.location),
      photoUrl: asString(parsed.values?.photoUrl),
    }
    const attempt =
      typeof parsed.attempt?.key === 'string' && typeof parsed.attempt?.fingerprint === 'string'
        ? { key: parsed.attempt.key, fingerprint: parsed.attempt.fingerprint }
        : null
    return { values, attempt }
  } catch {
    return null // corrupt JSON or a storage error: start fresh
  }
}

function hasContent(values) {
  return Boolean(values.description.trim() || values.location.trim() || values.photoUrl.trim())
}

function writeDraft(draft) {
  const storage = getStorage()
  if (!storage) return
  try {
    if (!hasContent(draft.values) && !draft.attempt) {
      storage.removeItem(DRAFT_STORAGE_KEY)
      return
    }
    storage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ v: 1, values: draft.values, attempt: draft.attempt, savedAt: new Date().toISOString() }),
    )
  } catch {
    // Quota exceeded or storage disabled: the draft just isn't preserved.
  }
}

function removeDraft() {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.removeItem(DRAFT_STORAGE_KEY)
  } catch {
    // ignore
  }
}

/** crypto.randomUUID is only available in secure contexts (https / localhost). */
function newIdempotencyKey() {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  const bytes = new Uint8Array(16)
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40 // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // RFC 4122 variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Stable identity of a request body: same fields, same values -> same fingerprint. */
function fingerprintOf(body) {
  return JSON.stringify([body.description ?? '', body.location ?? '', body.photoUrl ?? ''])
}

/**
 * @returns {{
 *   initialValues: {description: string, location: string, photoUrl: string},
 *   restored: boolean,           // a non-empty draft was found on mount
 *   save(values): void,          // debounced (~400 ms) auto-save
 *   keyFor(body): string,        // idempotency key for this exact body (persisted immediately)
 *   discardKey(): void,          // forget the key (e.g. after 409 IDEMPOTENCY_KEY_REUSED)
 *   clear(): void,               // remove the draft (successful submit / "Clear draft")
 * }}
 */
export function useSubmitDraft() {
  // Read once, synchronously, so the form's first render already has the draft.
  const [initial] = useState(() => {
    const draft = readDraft()
    return {
      values: draft?.values ?? EMPTY_VALUES,
      attempt: draft?.attempt ?? null,
      restored: Boolean(draft && hasContent(draft.values)),
    }
  })

  const draftRef = useRef({ values: initial.values, attempt: initial.attempt })
  const timerRef = useRef(null)
  const dirtyRef = useRef(false)

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (!dirtyRef.current) return
    dirtyRef.current = false
    writeDraft(draftRef.current)
  }, [])

  const save = useCallback(
    (values) => {
      draftRef.current = {
        ...draftRef.current,
        values: {
          description: asString(values.description),
          location: asString(values.location),
          photoUrl: asString(values.photoUrl),
        },
      }
      dirtyRef.current = true
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(flush, SAVE_DELAY_MS)
    },
    [flush],
  )

  const keyFor = useCallback(
    (body) => {
      const fingerprint = fingerprintOf(body)
      const current = draftRef.current.attempt
      const attempt = current && current.fingerprint === fingerprint ? current : { key: newIdempotencyKey(), fingerprint }
      draftRef.current = { ...draftRef.current, attempt }
      // Persist right away (not debounced): the request may outlive this page.
      dirtyRef.current = true
      flush()
      return attempt.key
    },
    [flush],
  )

  const discardKey = useCallback(() => {
    draftRef.current = { ...draftRef.current, attempt: null }
    dirtyRef.current = true
    flush()
  }, [flush])

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    dirtyRef.current = false
    draftRef.current = { values: EMPTY_VALUES, attempt: null }
    removeDraft()
  }, [])

  // Don't lose the last ~400 ms of typing on navigation, reload or tab close.
  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  return { initialValues: initial.values, restored: initial.restored, save, keyFor, discardKey, clear }
}
