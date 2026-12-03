import { useCallback, useEffect, useRef, useState } from 'react'
import { previewTriage } from '@/api/client.js'

/**
 * Live AI preview for the report box (spec §7.1.3, §10, decisions 15 & 26).
 *
 * Rules, exactly:
 * - fires after a 1.2 s pause in typing, or when the box loses focus;
 * - only with >= 20 characters (trimmed — the server hashes the stripped text);
 * - only when the text changed materially since the last preview request
 *   (>= 20 characters or >= 15 % different);
 * - at most 3 network previews per draft (the count lives in the draft);
 * - results are cached by a hash of the description, so editing back to an
 *   earlier text shows its preview again without calling the AI;
 * - on 429 or any error the card is hidden; submitting is never blocked.
 */

export const PREVIEW_MIN_CHARS = 20
export const PREVIEW_PAUSE_MS = 1200
export const PREVIEW_MAX_PER_DRAFT = 3
const MATERIAL_CHARS = 20
const MATERIAL_RATIO = 0.15

// Module-level so the cache survives Home <-> Report navigation in this tab.
const cache = new Map()

/** FNV-1a 32-bit — cheap, stable, good enough as a cache key. */
export function hashText(text) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${text.length}:${(h >>> 0).toString(36)}`
}

/**
 * Size of the edit between two texts, approximated by stripping the common
 * prefix and suffix (O(n), no Levenshtein on 2000-character inputs).
 */
function changedChars(a, b) {
  const max = Math.max(a.length, b.length)
  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++
  }
  return max - prefix - suffix
}

export function isMaterialChange(previous, next) {
  if (previous === null || previous === undefined) return true
  const changed = changedChars(previous, next)
  const base = Math.max(previous.length, next.length, 1)
  return changed >= MATERIAL_CHARS || changed / base >= MATERIAL_RATIO
}

/**
 * @param {{description: string, initialCount: number, onCountChange(n): void}} opts
 * @returns {{
 *   preview: object | null,   // the preview to show (matches the current text or a close earlier one)
 *   loading: boolean,
 *   previewId: string | null, // latest preview id (the server re-checks the hash on submit)
 *   flush(): void,            // run now (on blur)
 *   reset(): void,            // new draft
 * }}
 */
export function useTriagePreview({ description, initialCount = 0, onCountChange }) {
  const [state, setState] = useState({ preview: null, loading: false })
  const countRef = useRef(initialCount)
  const lastRequestedRef = useRef(null) // text of the last network request
  const seqRef = useRef(0)
  const cooldownUntilRef = useRef(0)
  const timerRef = useRef(null)
  const textRef = useRef(description)
  const onCountRef = useRef(onCountChange)

  useEffect(() => {
    onCountRef.current = onCountChange
  }, [onCountChange])

  const run = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const text = textRef.current.trim()
    if (text.length < PREVIEW_MIN_CHARS) return

    const cached = cache.get(hashText(text))
    if (cached) {
      seqRef.current++ // any in-flight request is now stale
      lastRequestedRef.current = text
      setState({ preview: cached, loading: false })
      return
    }

    if (!isMaterialChange(lastRequestedRef.current, text)) return
    if (countRef.current >= PREVIEW_MAX_PER_DRAFT) return
    if (Date.now() < cooldownUntilRef.current) return

    const seq = ++seqRef.current
    lastRequestedRef.current = text
    countRef.current += 1
    onCountRef.current?.(countRef.current)
    setState((prev) => ({ preview: prev.preview, loading: true }))

    previewTriage(text)
      .then((result) => {
        if (!result || typeof result !== 'object') throw new Error('Empty preview')
        cache.set(hashText(text), result)
        if (seq !== seqRef.current) return
        setState({ preview: result, loading: false })
      })
      .catch((err) => {
        if (err?.status === 429) {
          const seconds = Number.isFinite(err.retryAfter) && err.retryAfter > 0 ? err.retryAfter : 60
          cooldownUntilRef.current = Date.now() + seconds * 1000
        }
        if (seq !== seqRef.current) return
        // Hide the card; the server triages on submit as usual.
        setState({ preview: null, loading: false })
      })
  }, [])

  // Debounce: a 1.2 s pause in typing.
  useEffect(() => {
    textRef.current = description
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    if (description.trim().length < PREVIEW_MIN_CHARS) {
      timerRef.current = null
      return undefined
    }
    timerRef.current = setTimeout(run, PREVIEW_PAUSE_MS)
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [description, run])

  const reset = useCallback(() => {
    seqRef.current++
    countRef.current = 0
    lastRequestedRef.current = null
    setState({ preview: null, loading: false })
  }, [])

  // Too short now: the card no longer applies.
  const tooShort = description.trim().length < PREVIEW_MIN_CHARS

  return {
    preview: tooShort ? null : state.preview,
    loading: tooShort ? false : state.loading,
    previewId: tooShort ? null : (state.preview?.previewId ?? null),
    flush: run,
    reset,
  }
}
