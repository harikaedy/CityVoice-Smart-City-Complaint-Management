import { Suspense, useEffect, useState } from 'react'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { markToasterReady, onToasterRequested, preloadToaster } from '@/lib/notify.js'

const Toaster = lazyWithRetry(() => import('@/components/ui/sonner.jsx').then((m) => ({ default: m.Toaster })))

/** Signals readiness after sonner's <Toaster/> (a child) has subscribed in its own effect. */
function ReadySignal() {
  useEffect(() => {
    markToasterReady()
  }, [])
  return null
}

/**
 * Mounts the themed sonner <Toaster/> once: on the first notify() call or when
 * the browser is idle, whichever comes first.
 */
export function ToasterHost() {
  const [mounted, setMounted] = useState(false)

  useEffect(() => onToasterRequested(() => setMounted(true)), [])

  useEffect(() => {
    const warm = () => preloadToaster()
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(warm, { timeout: 3000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(warm, 2000)
    return () => window.clearTimeout(id)
  }, [])

  if (!mounted) return null
  return (
    <Suspense fallback={null}>
      <Toaster />
      <ReadySignal />
    </Suspense>
  )
}
