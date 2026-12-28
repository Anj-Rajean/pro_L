import { useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'

import { cn } from '@/lib/cn'
import { gsap, onReducedMotion, prefersReducedMotion } from '@/lib/motion'

/** Barre de navigation : pleine largeur, posée en haut, la même sur toutes les pages. */
export function GlassHeader({
  children,
  wide,
  inert,
  onLeave,
  ref,
}: {
  children: ReactNode
  /** Application connectée et pages publiques : la barre s'aligne sur un contenu large. */
  wide?: boolean
  inert?: boolean
  onLeave?: () => void
  ref?: Ref<HTMLElement>
}) {
  return (
    <header
      ref={ref}
      inert={inert}
      className="bg-background border-separator fixed inset-x-0 top-0 z-40 border-b print:hidden"
    >
      <div
        className={cn(
          'relative mx-auto flex h-14 w-full items-center gap-2 px-3 sm:px-8',
          wide ? 'max-w-[92rem]' : 'max-w-3xl',
        )}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') onLeave?.()
        }}
      >
        {children}
      </div>
    </header>
  )
}

/** Trait qui glisse sous l'entrée active (élément `data-nav` de la liste qui la contient). */
export function NavPill({ active }: { active: string | null }) {
  const ref = useRef<HTMLSpanElement>(null)
  const placed = useRef(false)
  useLayoutEffect(() => {
    const pill = ref.current
    const root = pill?.parentElement
    if (!pill || !root) return
    const place = (animate: boolean) => {
      gsap.killTweensOf(pill)
      const target = [...root.querySelectorAll<HTMLElement>('[data-nav]')].find(
        (el) => el.dataset.nav === active,
      )
      if (!target) {
        placed.current = false
        gsap.set(pill, { autoAlpha: 0 })
        return
      }
      let left = 0
      for (let el: HTMLElement | null = target; el && el !== root; el = el.offsetParent as HTMLElement | null)
        left += el.offsetLeft
      const to = { x: left, width: target.offsetWidth, autoAlpha: 1 }
      if (animate && placed.current && !prefersReducedMotion())
        gsap.to(pill, { ...to, duration: 0.24, ease: 'power3.out', overwrite: true })
      else gsap.set(pill, to)
      placed.current = true
    }
    place(true)
    const unsubscribe = onReducedMotion(() => place(false))
    // Polices chargées après coup ou fenêtre redimensionnée : la pastille suit sans glisser.
    let width = root.offsetWidth
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (root.offsetWidth === width) return
            width = root.offsetWidth
            place(false)
          })
    observer?.observe(root)
    return () => {
      observer?.disconnect()
      unsubscribe?.()
      gsap.killTweensOf(pill)
    }
  }, [active])
  return (
    <span ref={ref} aria-hidden="true" className="pointer-events-none invisible absolute inset-y-0 left-0">
      <span className="nav-mark absolute bottom-0 left-1/2 -translate-x-1/2" />
    </span>
  )
}
