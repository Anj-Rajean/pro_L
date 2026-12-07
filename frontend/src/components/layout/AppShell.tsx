import { Menu } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router'

import { TermsGate } from '@/features/legal/TermsGate'
import { NotificationBell } from '@/features/notifications/NotificationBell'
import { homePathFor, useAuth } from '@/lib/auth'
import { useEnter } from '@/lib/motion'

import { Brand } from './Brand'
import { SlimFooter } from './Footer'
import { GlassHeader } from './GlassHeader'
import { MobileMenu } from './MobileMenu'
import { ProfileMenu } from './ProfileMenu'
import { TopNav } from './TopNav'

const MOBILE = 'mobile'

/** Coque de l'application : capsule en verre flottante, panneaux déroulants et menu mobile. */
export function AppShell() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const headerRef = useRef<HTMLElement>(null)
  const mainRef = useEnter<HTMLElement>(pathname)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  // Le menu ouvert est lié à la page où il a été ouvert : il se ferme dès que l'on navigue.
  const [menu, setMenu] = useState<{ name: string; at: string } | null>(null)
  const name = menu?.at === pathname ? menu.name : null
  const setOpen = (next: string | null) => setMenu(next ? { name: next, at: pathname } : null)
  const mobileOpen = name === MOBILE
  const flyout = mobileOpen ? null : name

  useEffect(() => {
    if (!mobileOpen) return
    const button = menuButtonRef.current
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
      button?.focus()
    }
  }, [mobileOpen])

  // Échap referme le menu ouvert ; un panneau se referme aussi quand le focus quitte l'en-tête.
  useEffect(() => {
    if (!name) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      headerRef.current?.querySelector<HTMLElement>(`[data-flyout="${name}"]`)?.focus()
      setMenu(null)
    }
    const onFocusIn = (event: FocusEvent) => {
      if (name !== MOBILE && !headerRef.current?.contains(event.target as Node)) setMenu(null)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', onFocusIn)
    }
  }, [name])

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#contenu"
        className="focus:bg-surface sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:p-2"
      >
        Aller au contenu
      </a>
      <GlassHeader
        ref={headerRef}
        inert={mobileOpen}
        wide
        onLeave={() => {
          if (flyout) setOpen(null)
        }}
      >
        <Brand to={user ? homePathFor(user) : '/'} className="shrink-0" compact />
        <TopNav open={flyout} onOpenChange={setOpen} />
        <div className="ml-auto flex items-center gap-1 lg:ml-0">
          <NotificationBell />
          <ProfileMenu />
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setOpen(MOBILE)}
            className="hover:bg-fill flex size-11 items-center justify-center rounded-full lg:hidden"
            aria-label="Ouvrir le menu"
            aria-expanded={mobileOpen}
            aria-controls={mobileOpen ? 'menu-mobile' : undefined}
          >
            <Menu className="size-5" aria-hidden="true" />
          </button>
        </div>
      </GlassHeader>
      {flyout ? (
        <div
          aria-hidden="true"
          onPointerDown={() => setOpen(null)}
          className="fixed inset-0 z-30 hidden lg:block"
        />
      ) : null}
      {mobileOpen ? <MobileMenu onClose={() => setOpen(null)} /> : null}
      <main
        ref={mainRef}
        id="contenu"
        inert={mobileOpen}
        className="mx-auto w-full max-w-6xl flex-1 scroll-mt-24 px-4 pt-24 pb-6 sm:px-6 sm:pt-28 lg:px-10 lg:pt-32 lg:pb-10 print:pt-0"
      >
        <TermsGate />
        <Outlet />
      </main>
      <SlimFooter inert={mobileOpen} />
    </div>
  )
}
