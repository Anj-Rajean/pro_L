import { Calculator, CalendarDays, HardHat, Menu, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { Brand } from '@/components/layout/Brand'
import { homePathFor, useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'

const FEATURES = [
  {
    icon: Calculator,
    title: 'Estimation',
    text: 'Obtenez une première estimation de votre budget de construction.',
  },
  { icon: CalendarDays, title: 'Planning', text: 'Planifiez les étapes de votre projet.' },
  { icon: HardHat, title: 'Suivi du chantier', text: 'Consultez l’avancement des travaux.' },
]

type Section = 'accueil' | 'fonctionnalites'

/** Section visible à l'écran, pour placer la pastille active du menu. */
function useActiveSection(): Section {
  const [active, setActive] = useState<Section>('accueil')
  useEffect(() => {
    const target = document.getElementById('fonctionnalites')
    if (!target || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => setActive(entry?.isIntersecting ? 'fonctionnalites' : 'accueil'),
      { rootMargin: '-45% 0px -45% 0px' },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  return active
}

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

/** Capsule de navigation en verre, centrée au-dessus du héros. */
function GlassNav() {
  const { user } = useAuth()
  const active = useActiveSection()
  const scrolled = useScrolled()
  const [menuOpen, setMenuOpen] = useState(false)
  const linksRef = useRef<HTMLUListElement>(null)
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null)

  const account = user
    ? { to: homePathFor(user), label: 'Mon espace' }
    : { to: '/connexion', label: 'Connexion' }
  const links = [
    { href: '#accueil', id: 'accueil', label: 'Accueil' },
    { href: '#fonctionnalites', id: 'fonctionnalites', label: 'Fonctionnalités' },
  ] as const

  useLayoutEffect(() => {
    const measure = () => {
      const el = linksRef.current?.querySelector<HTMLElement>(`[data-section="${active}"]`)
      if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [active])

  return (
    <header className="fixed inset-x-0 top-3 z-40 flex justify-center px-3 sm:top-5">
      <nav
        aria-label="Navigation principale"
        className="glass flex w-full max-w-3xl items-center gap-2 rounded-full py-1.5 pr-1.5 pl-3 transition-[backdrop-filter,background-color] duration-300"
        style={
          scrolled
            ? {
                backdropFilter: 'var(--glass-filter-scrolled)',
                WebkitBackdropFilter: 'var(--glass-filter-scrolled)',
              }
            : undefined
        }
      >
        <Brand className="shrink-0" />
        <ul ref={linksRef} className="relative mx-auto hidden items-center md:flex">
          {pill ? (
            <span
              aria-hidden="true"
              className="bg-surface/80 absolute inset-y-0 rounded-full shadow-sm transition-all duration-[240ms] ease-out"
              style={{ left: pill.left, width: pill.width }}
            />
          ) : null}
          {links.map((link) => (
            <li key={link.id} className="relative">
              <a
                href={link.href}
                data-section={link.id}
                aria-current={active === link.id ? 'location' : undefined}
                className={cn(
                  'text-footnote block rounded-full px-4 py-2 font-medium transition-colors',
                  active === link.id ? 'text-label' : 'text-label-2 hover:text-label',
                )}
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
        <Link
          to={account.to}
          className="bg-accent text-on-accent hover:bg-accent-hover text-footnote ml-auto rounded-full px-4 py-2 font-semibold transition-colors md:ml-0"
        >
          {account.label}
        </Link>
        <button
          type="button"
          className="text-label hover:bg-fill rounded-full p-2 md:hidden"
          aria-label={menuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
          aria-expanded={menuOpen}
          aria-controls="menu-accueil"
          onClick={() => setMenuOpen((v) => !v)}
        >
          {menuOpen ? (
            <X className="size-5" aria-hidden="true" />
          ) : (
            <Menu className="size-5" aria-hidden="true" />
          )}
        </button>
      </nav>
      {menuOpen ? (
        <ul
          id="menu-accueil"
          className="glass glass-strong animate-sheet-in absolute top-full mt-2 w-[calc(100%-1.5rem)] max-w-3xl rounded-[1.5rem] p-2 md:hidden"
        >
          {links.map((link) => (
            <li key={link.id}>
              <a
                href={link.href}
                onClick={() => setMenuOpen(false)}
                aria-current={active === link.id ? 'location' : undefined}
                className="text-body hover:bg-fill block rounded-2xl px-4 py-3 font-medium"
              >
                {link.label}
              </a>
            </li>
          ))}
          {user ? null : (
            <li>
              <Link
                to="/inscription"
                className="text-body hover:bg-fill block rounded-2xl px-4 py-3 font-medium"
              >
                Créer un compte
              </Link>
            </li>
          )}
        </ul>
      ) : null}
    </header>
  )
}

/** Carte de suivi posée sur la photo : données d'exemple, annoncées comme telles. */
function TrackingCard() {
  const progress = 65
  return (
    <figure
      className="glass glass-strong animate-rise-in absolute right-6 bottom-6 w-[min(17rem,calc(100%-3rem))] rounded-[1.5rem] p-4 sm:p-5"
      aria-label="Exemple de suivi de chantier"
    >
      <figcaption className="flex items-center justify-between gap-3">
        <span className="text-footnote font-semibold">Suivi du chantier</span>
        <span className="text-caption text-label-2">Exemple</span>
      </figcaption>
      <div className="mt-3 flex items-end justify-between">
        <div>
          <p className="text-caption text-label-2">Étape en cours</p>
          <p className="text-body font-semibold">Gros œuvre</p>
        </div>
        <p className="font-display text-title2 text-accent font-bold">{progress} %</p>
      </div>
      <div
        role="progressbar"
        aria-label="Avancement du gros œuvre"
        aria-valuenow={progress}
        aria-valuemin={0}
        aria-valuemax={100}
        className="bg-fill mt-3 h-2 overflow-hidden rounded-full"
      >
        <div className="bg-accent h-full rounded-full" style={{ width: `${progress}%` }} />
      </div>
    </figure>
  )
}

export function HomePage() {
  const { user } = useAuth()
  return (
    <div className="bg-background min-h-dvh overflow-x-clip">
      <a
        href="#contenu"
        className="focus:bg-surface sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:p-2"
      >
        Aller au contenu
      </a>
      <GlassNav />
      <main id="contenu">
        <section
          id="accueil"
          aria-labelledby="titre-accueil"
          className="grid min-h-[100svh] scroll-mt-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
        >
          <div className="flex flex-col justify-center px-6 pt-28 pb-10 sm:px-10 lg:py-24 lg:pr-4 lg:pl-[max(2.5rem,calc((100vw-80rem)/2+2.5rem))]">
            <h1
              id="titre-accueil"
              className="font-display text-label max-w-[12ch] text-[clamp(2.5rem,5.5vw,5rem)] leading-[1.02] font-extrabold tracking-tight"
            >
              Votre maison, étape par étape.
            </h1>
            <p className="text-headline text-label-2 mt-6 max-w-md">
              Estimez votre budget et suivez votre chantier avec IOLTY.
            </p>
            <div className="mt-9">
              <Link
                to="/simulation"
                className="bg-accent text-on-accent hover:bg-accent-hover text-headline inline-flex items-center rounded-full px-7 py-3.5 font-semibold shadow-[0_10px_30px_rgba(10,124,110,0.25)] transition-colors"
              >
                Estimer mon projet
              </Link>
              {user ? null : (
                <p className="text-footnote text-label-2 mt-5">
                  Pas encore de compte ?{' '}
                  <Link to="/inscription" className="text-accent font-semibold hover:underline">
                    Créer un compte
                  </Link>
                </p>
              )}
            </div>
          </div>
          <div className="relative min-h-[26rem] px-3 pb-3 lg:min-h-0 lg:p-0">
            <picture>
              <source media="(min-width: 64rem)" srcSet="/images/accueil-1920.jpg" />
              <img
                src="/images/accueil-960.jpg"
                alt="Maison malgache en briques avec balcons en bois, en plein jour"
                className="absolute inset-x-3 top-0 bottom-3 h-[calc(100%-0.75rem)] w-[calc(100%-1.5rem)] rounded-[1.75rem] object-cover lg:inset-0 lg:size-full lg:rounded-none"
                fetchPriority="high"
              />
            </picture>
            {/* Séparation courbe entre le texte et la photo (grand écran). */}
            <svg
              aria-hidden="true"
              viewBox="0 0 100 1000"
              preserveAspectRatio="none"
              className="text-background absolute inset-y-0 -left-px hidden h-full w-24 lg:block"
            >
              <path d="M0 0 H70 C10 250 10 750 70 1000 H0 Z" fill="currentColor" />
            </svg>
            <TrackingCard />
          </div>
        </section>

        <section
          id="fonctionnalites"
          aria-labelledby="titre-fonctionnalites"
          className="mx-auto max-w-6xl scroll-mt-24 px-6 py-20 sm:px-10 lg:py-28"
        >
          <h2
            id="titre-fonctionnalites"
            className="font-display text-title1 font-bold sm:text-[2.5rem] sm:leading-tight"
          >
            Fonctionnalités
          </h2>
          <ul className="divide-separator mt-10 grid divide-y md:grid-cols-3 md:divide-x md:divide-y-0">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="py-8 md:px-8 md:py-2 md:first:pl-0 md:last:pr-0">
                <Icon className="text-accent size-7" strokeWidth={1.6} aria-hidden="true" />
                <h3 className="text-title3 mt-5 font-semibold">{title}</h3>
                <p className="text-body text-label-2 mt-2 max-w-xs">{text}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="border-separator text-footnote text-label-2 border-t px-6 py-8 text-center">
        © {new Date().getFullYear()} IOLTY ·{' '}
        <Link to="/conditions" className="hover:underline">
          Conditions d’utilisation
        </Link>{' '}
        · Photo : Wikimedia Commons, domaine public (CC0)
      </footer>
    </div>
  )
}
