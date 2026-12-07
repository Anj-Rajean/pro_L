import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { useRef, type RefObject } from 'react'

gsap.registerPlugin(useGSAP)

/** Vrai si l'utilisateur a demandé moins d'animations : l'état final s'affiche directement. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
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
      gsap.from(ref.current, {
        autoAlpha: 0,
        y: 10,
        duration: 0.35,
        ease: 'power2.out',
        clearProps: 'all',
        ...vars,
      })
    },
    { dependencies: [key], revertOnUpdate: true },
  )
  return ref
}

/** Entrée en cascade des éléments correspondant au sélecteur, quand leur conteneur devient visible. */
export function useReveal<T extends HTMLElement>(selector: string): RefObject<T | null> {
  const ref = useRef<T>(null)
  useGSAP(
    (_, contextSafe) => {
      const root = ref.current
      if (!root || !contextSafe || prefersReducedMotion() || typeof IntersectionObserver === 'undefined')
        return
      const targets = root.querySelectorAll(selector)
      if (targets.length === 0) return
      gsap.set(targets, { opacity: 0, y: 16 })
      const show = contextSafe(() => {
        gsap.to(targets, {
          opacity: 1,
          y: 0,
          duration: 0.5,
          ease: 'power2.out',
          stagger: 0.08,
          clearProps: 'all',
        })
      })
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return
          observer.disconnect()
          show()
        },
        { threshold: 0.1 },
      )
      observer.observe(root)
      return () => observer.disconnect()
    },
    { scope: ref },
  )
  return ref
}

export { gsap, useGSAP }
