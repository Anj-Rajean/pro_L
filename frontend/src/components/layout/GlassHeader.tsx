import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'

import { cn } from '@/lib/cn'
import { gsap, onReducedMotion, prefersReducedMotion } from '@/lib/motion'

function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return scrolled
}

/** Capsule de navigation en verre, flottante et centrée : le même menu sur toutes les pages. */
export function GlassHeader({
  children,
  wide,
  strong,
  inert,
  onLeave,
  ref,
}: {
  children: ReactNode
  /** Application connectée : plus d'entrées, capsule alignée sur le contenu. */
  wide?: boolean
  /** Verre plus opaque au défilement : pages aux fonds très contrastés. */
  strong?: boolean
  inert?: boolean
  onLeave?: () => void
  ref?: Ref<HTMLElement>
}) {
  const scrolled = useScrolled()
  return (
    <header
      ref={ref}
      inert={inert}
      className="pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center px-3 sm:top-5 print:hidden"
    >
      <div
        className={cn(
          'pointer-events-auto relative isolate flex w-full items-center gap-2 rounded-full pr-1.5 pl-3 transition-[padding] duration-300',
          strong && scrolled ? 'py-1' : 'py-1.5',
          wide ? 'max-w-5xl' : 'max-w-3xl',
        )}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') onLeave?.()
        }}
      >
        {/* Le flou est sur un calque séparé : posé sur la capsule, il annulerait celui des menus qu'elle contient. */}
        <div
          aria-hidden="true"
          className={cn(
            'glass absolute inset-0 -z-10 rounded-full transition-[backdrop-filter,background-color] duration-300',
            strong && scrolled && 'glass-strong',
          )}
          style={
            scrolled
              ? {
                  backdropFilter: 'var(--glass-filter-scrolled)',
                  WebkitBackdropFilter: 'var(--glass-filter-scrolled)',
                }
              : undefined
          }
        />
        {children}
      </div>
    </header>
  )
}

/** Pastille claire qui glisse sous l'entrée active (élément `data-nav` de la liste qui la contient). */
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
    <span
      ref={ref}
      aria-hidden="true"
      className="bg-fill invisible absolute inset-y-0 left-0 rounded-full shadow-sm"
    />
  )
}
