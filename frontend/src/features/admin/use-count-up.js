import { useEffect, useRef, useState } from 'react'

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

/**
 * Animate a number from its previous value to `target` (spec §5.3 "KPI numbers
 * count up"). Ease-out, ~0.9 s; instant with prefers-reduced-motion.
 */
export function useCountUp(target, duration = 900) {
  const [value, setValue] = useState(0)
  const fromRef = useRef(0)

  useEffect(() => {
    if (typeof target !== 'number' || Number.isNaN(target)) return undefined
    const from = fromRef.current
    if (from === target || prefersReducedMotion()) {
      fromRef.current = target
      setValue(target)
      return undefined
    }
    let frame = 0
    const start = performance.now()
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration)
      const eased = 1 - (1 - progress) ** 3
      const current = from + (target - from) * eased
      fromRef.current = current
      setValue(current)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    // If interrupted, the next target animates on from wherever this one got to.
    return () => cancelAnimationFrame(frame)
  }, [target, duration])

  return value
}
