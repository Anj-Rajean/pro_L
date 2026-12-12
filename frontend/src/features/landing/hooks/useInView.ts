import { useEffect, useRef, useState, type RefObject } from 'react'

import { onReducedMotion, prefersReducedMotion } from '@/lib/motion'

const supported = () => typeof IntersectionObserver !== 'undefined'

/** Vrai dès que l'élément a été visible une fois. `margin` : distance d'anticipation (chargement différé). */
export function useInView<T extends Element>(
  margin = '0px 0px -15% 0px',
  threshold = 0,
): [ref: RefObject<T | null>, seen: boolean] {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(() => !supported())
  useEffect(() => {
    if (seen || !ref.current) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting && e.intersectionRatio >= threshold)) setSeen(true)
      },
      {
        rootMargin: margin,
        threshold,
      },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [seen, margin, threshold])
  return [ref, seen]
}

/**
 * Avance de 0 à `last` quand `active` devient vrai, une seule fois, selon les délais donnés (ms).
 * Va directement à la fin si l'utilisateur a demandé moins d'animations.
 */
export function useSequence(active: boolean, delays: readonly number[]): number {
  const last = delays.length
  const [step, setStep] = useState(() => (prefersReducedMotion() ? last : 0))
  const done = step === last
  useEffect(() => {
    if (done) return
    const timers = active ? delays.map((delay, i) => setTimeout(() => setStep(i + 1), delay)) : []
    const stop = () => timers.forEach(clearTimeout)
    const unsubscribe = onReducedMotion(() => {
      stop()
      setStep(last)
    })
    return () => {
      stop()
      unsubscribe?.()
    }
  }, [active, delays, done, last])
  return step
}
