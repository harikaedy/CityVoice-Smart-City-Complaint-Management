import { useCallback, useEffect, useRef, useState } from 'react'
import { uploadComplaintPhoto } from '@/api/client.js'
import { checkPhotoFile } from './photo-utils.js'

/**
 * Photo state for the report box (spec §1.1).
 *
 * - Signed in: `pick(file, { uploadNow: true })` uploads at once (progress, cancel).
 * - Signed out: the File is kept; `ensure()` uploads it as the first step of submit.
 * - `ensure()` is attach-once: after one successful upload it returns the same
 *   publicId, so a retry after a network error reuses it.
 *
 * The File never leaves memory: drafts store text only (see useSubmitDraft).
 * The thumbnail is an object URL that is revoked when the photo changes or the box unmounts.
 */

const EMPTY = Object.freeze({
  file: null,
  previewUrl: null,
  status: 'idle', // idle | uploading | ready | failed
  progress: 0, // 0..1 while uploading
  publicId: null,
  pickCode: null, // client-side rejection of the last pick ('PHOTO_TOO_LARGE' | 'PHOTO_UNSUPPORTED_TYPE')
  failure: null, // the Error from the last failed upload (has status/code/retryAfter)
})

const noop = () => {}

export function usePhotoAttachment() {
  const [view, setView] = useState(EMPTY)
  const fileRef = useRef(null)
  const publicIdRef = useRef(null)
  const urlRef = useRef(null)
  const inflightRef = useRef(null) // { file, controller, promise }

  const releaseUrl = useCallback(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }
  }, [])

  // Abort an upload and free the thumbnail when the report box unmounts.
  useEffect(
    () => () => {
      inflightRef.current?.controller.abort()
      inflightRef.current = null
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    },
    [],
  )

  const startUpload = useCallback((target) => {
    const controller = new AbortController()
    setView((prev) => (prev.file === target ? { ...prev, status: 'uploading', progress: 0, failure: null } : prev))

    const promise = uploadComplaintPhoto(target, {
      signal: controller.signal,
      onProgress: (fraction) => {
        if (fileRef.current === target) setView((prev) => ({ ...prev, progress: fraction }))
      },
    }).then(
      (photo) => {
        if (inflightRef.current?.controller === controller) inflightRef.current = null
        if (fileRef.current !== target) return null // replaced or removed meanwhile
        publicIdRef.current = photo.publicId
        setView((prev) => ({ ...prev, status: 'ready', progress: 1, publicId: photo.publicId, failure: null }))
        return photo.publicId
      },
      (err) => {
        if (inflightRef.current?.controller === controller) inflightRef.current = null
        if (fileRef.current === target) {
          setView((prev) => ({ ...prev, status: 'failed', progress: 0, failure: err }))
        }
        throw err
      },
    )
    // Callers that do not await (the pick-time upload) must not raise unhandled rejections.
    promise.catch(noop)
    inflightRef.current = { file: target, controller, promise }
    return promise
  }, [])

  /**
   * Choose a photo. A bad file is refused and the current photo is kept.
   * @param {File} next @param {{uploadNow: boolean}} opts
   */
  const pick = useCallback(
    (next, { uploadNow }) => {
      const code = checkPhotoFile(next)
      if (code) {
        setView((prev) => ({ ...prev, pickCode: code }))
        return
      }
      inflightRef.current?.controller.abort()
      inflightRef.current = null
      releaseUrl()
      urlRef.current = URL.createObjectURL(next)
      fileRef.current = next
      publicIdRef.current = null
      setView({ ...EMPTY, file: next, previewUrl: urlRef.current })
      if (uploadNow) startUpload(next).catch(noop)
    },
    [releaseUrl, startUpload],
  )

  /**
   * The publicId for the current photo, uploading it first if needed.
   * Resolves null when there is no photo. Rejects with the upload error.
   * @returns {Promise<string | null>}
   */
  const ensure = useCallback(() => {
    if (publicIdRef.current) return Promise.resolve(publicIdRef.current)
    const target = fileRef.current
    if (!target) return Promise.resolve(null)
    if (inflightRef.current?.file === target) return inflightRef.current.promise
    return startUpload(target)
  }, [startUpload])

  const retry = useCallback(() => {
    if (fileRef.current) ensure().catch(noop)
  }, [ensure])

  const cancel = useCallback(() => {
    inflightRef.current?.controller.abort()
  }, [])

  /** Forget the photo (remove, clear draft, successful submit, or a stale ticket). */
  const remove = useCallback(() => {
    inflightRef.current?.controller.abort()
    inflightRef.current = null
    fileRef.current = null
    publicIdRef.current = null
    releaseUrl()
    setView(EMPTY)
  }, [releaseUrl])

  return {
    file: view.file,
    previewUrl: view.previewUrl,
    status: view.status,
    progress: view.progress,
    publicId: view.publicId,
    pickCode: view.pickCode,
    failure: view.failure,
    pick,
    ensure,
    retry,
    cancel,
    remove,
  }
}
