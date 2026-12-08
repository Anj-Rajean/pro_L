import { useEffect, useRef, useState, type RefObject } from 'react'

import { prefersReducedMotion } from '@/lib/motion'

const supported = () => typeof IntersectionObserver !== 'undefined'

/** Vrai dès que l'élément a été visible une fois. `margin` : distance d'anticipation (chargement différé). */
export function useInView<T extends Element>(
  margin = '0px 0px -15% 0px',
): [ref: RefObject<T | null>, seen: boolean] {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(() => !supported())
  useEffect(() => {
    if (seen || !ref.current) return
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setSeen(true), {
      rootMargin: margin,
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [seen, margin])
  return [ref, seen]
}

/**
 * Avance de 0 à `last` quand `active` devient vrai, une seule fois, selon les délais donnés (ms).
 * Va directement à la fin si l'utilisateur a demandé moins d'animations.
 */
export function useSequence(active: boolean, delays: readonly number[]): number {
  const last = delays.length
  const [still] = useState(prefersReducedMotion)
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (!active || still) return
    const timers = delays.map((delay, i) => setTimeout(() => setStep(i + 1), delay))
    return () => timers.forEach(clearTimeout)
  }, [active, still, delays])
  return still ? last : step
}
