import i18n from '@/i18n/index.js'
import { errorMessage } from './errors.js'

/**
 * Toast helper over sonner (spec §7.5). sonner and the themed <Toaster/> load
 * lazily (first toast or browser idle) to keep the citizen first load small;
 * calls made before that are queued, never dropped.
 *
 *   notify.success(t('toast.copied'))
 *   notify.error(err)                       // api error → translated message
 *   notify.error(err, { action: { label: t('actions.retry'), onClick: retry } })
 *   const pending = notify.undo(t('toast.statusUpdated', { status }), {
 *     duration: 5000,
 *     onUndo: () => revertLocally(),        // user clicked Undo
 *     onCommit: () => sendPatch(),          // countdown ended / toast closed
 *   })
 *   pending.commitNow()                     // flush early (drawer close, route change…)
 *
 * success/info/warning/error return a Promise of the toast id.
 */

let sonnerPromise = null
const loadSonner = () => {
  sonnerPromise ??= import('sonner')
  return sonnerPromise
}

// <ToasterHost/> (AppProviders) mounts the Toaster when asked and resolves this.
let resolveReady
const toasterReady = new Promise((resolve) => {
  resolveReady = resolve
})
const hostListeners = new Set()
let hostRequested = false

/** @internal used by <ToasterHost/> */
export function onToasterRequested(listener) {
  if (hostRequested) listener()
  hostListeners.add(listener)
  return () => hostListeners.delete(listener)
}

/** @internal used by <ToasterHost/> once sonner's Toaster has subscribed. */
export function markToasterReady() {
  resolveReady()
}

/** Start loading sonner + the Toaster (also called on idle). */
export function preloadToaster() {
  if (!hostRequested) {
    hostRequested = true
    hostListeners.forEach((listener) => listener())
  }
  return loadSonner()
}

async function getToast() {
  const { toast } = await preloadToaster()
  await toasterReady
  return toast
}

const show = (variant) => async (message, options) => {
  const toast = await getToast()
  return variant ? toast[variant](message, options) : toast(message, options)
}

export const notify = {
  success: show('success'),
  info: show(null),
  warning: show('warning'),

  /** `errOrMessage` is an api error (translated via errorMessage) or a string. */
  error: (errOrMessage, options) =>
    show('error')(typeof errOrMessage === 'string' ? errOrMessage : errorMessage(errOrMessage), options),

  /**
   * "Delayed commit" undo toast (spec §7.5). Exactly one of onUndo / onCommit
   * runs. onCommit runs when the countdown ends or the toast is closed. The
   * returned handle is synchronous: `commitNow()` flushes early, `cancel()` undoes.
   */
  undo(message, { duration = 5000, onUndo, onCommit, undoLabel } = {}) {
    let settled = false
    const settle = (fn) => {
      if (settled) return
      settled = true
      fn?.()
    }
    const idPromise = getToast().then((toast) =>
      settled
        ? null
        : toast(message, {
            duration,
            action: {
              label: undoLabel ?? i18n.t('toast.undo', { ns: 'common' }),
              onClick: () => settle(onUndo),
            },
            onAutoClose: () => settle(onCommit),
            onDismiss: () => settle(onCommit),
          }),
    )
    const dismiss = () => {
      idPromise.then((id) => {
        if (id !== null && id !== undefined) notify.dismiss(id)
      })
    }
    return {
      id: idPromise,
      commitNow() {
        settle(onCommit)
        dismiss()
      },
      cancel() {
        settle(onUndo)
        dismiss()
      },
    }
  },

  dismiss: (id) => {
    loadSonner().then(({ toast }) => toast.dismiss(id))
  },

  promise: async (promise, messages) => (await getToast()).promise(promise, messages),
}
