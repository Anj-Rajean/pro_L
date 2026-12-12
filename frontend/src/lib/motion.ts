import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { useRef, type RefObject } from 'react'

gsap.registerPlugin(useGSAP)

const query = '(prefers-reduced-motion: reduce)'

/** Termine une animation en cours si le réglage système change. */
export function onReducedMotion(finish: () => void) {
  if (typeof window.matchMedia !== 'function') return
  const media = window.matchMedia(query)
  const changed = () => {
    if (media.matches) finish()
  }
  media.addEventListener('change', changed)
  return () => media.removeEventListener('change', changed)
}

/** Vrai si l'utilisateur a demandé moins d'animations : l'état final s'affiche directement. */
export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia !== 'function' || window.matchMedia(query).matches
}

/**
 * Entrée d'un élément : fondu et léger déplacement. `key` la rejoue (changement de page).
 * Les styles sont retirés à la fin : un `transform` restant fausserait les éléments fixes.
 */
export function useEnter<T extends HTMLElement>(
  key?: unknown,
  vars: gsap.TweenVars = {},
): RefObject<T | null> {
  const ref = useRef<T>(null)
  useGSAP(
    () => {
      if (!ref.current || prefersReducedMotion()) return
      const tween = gsap.from(ref.current, {
        autoAlpha: 0,
        y: 8,
        duration: 0.22,
        ease: 'power2.out',
        clearProps: 'opacity,visibility,transform',
        ...vars,
      })
      return onReducedMotion(() => {
        tween.progress(1)
      })
    },
    { dependencies: [key], revertOnUpdate: true },
  )
  return ref
}

export { gsap, useGSAP }
