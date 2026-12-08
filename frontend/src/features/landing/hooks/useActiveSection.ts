import { useEffect, useState } from 'react'

/** Entrée du menu correspondant à la section visible (attribut `data-spy`), ou null. */
export function useActiveSection(): string | null {
  const [active, setActive] = useState<string | null>(null)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.find((e) => e.isIntersecting)
        if (entry) setActive((entry.target as HTMLElement).dataset.spy || null)
      },
      { rootMargin: '-45% 0px -50% 0px' },
    )
    document.querySelectorAll('[data-spy]').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [])
  return active
}
