import { Calculator, CalendarDays, HardHat } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { Footer } from '@/components/layout/Footer'
import { PublicHeader } from '@/components/layout/PublicHeader'
import { useAuth } from '@/lib/auth'
import { gsap, prefersReducedMotion, useGSAP, useReveal } from '@/lib/motion'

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

/** Carte de suivi posée sur la photo : données d'exemple, annoncées comme telles. */
function TrackingCard() {
  const progress = 65
  return (
    <figure
      className="glass glass-strong absolute right-6 bottom-6 w-[min(17rem,calc(100%-3rem))] rounded-[1.5rem] p-4 sm:p-5"
      data-hero="carte"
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
        <p className="font-tech text-title2 text-accent font-bold">{progress} %</p>
      </div>
      <div
        role="progressbar"
        aria-label="Avancement du gros œuvre"
        aria-valuenow={progress}
        aria-valuemin={0}
        aria-valuemax={100}
        className="bg-fill mt-3 h-2 overflow-hidden rounded-full"
      >
        <div data-hero="barre" className="bg-accent h-full rounded-full" style={{ width: `${progress}%` }} />
      </div>
    </figure>
  )
}

export function HomePage() {
  const { user } = useAuth()
  const section = useActiveSection()
  const { hash, key } = useLocation()
  const heroRef = useRef<HTMLElement>(null)
  const featuresRef = useReveal<HTMLElement>('[data-reveal]')

  // Le menu mène aux sections depuis n'importe quelle page.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash, key])

  useGSAP(
    () => {
      if (prefersReducedMotion()) return
      gsap
        .timeline({ defaults: { ease: 'power3.out', duration: 0.7, clearProps: 'all' } })
        .from('[data-hero="texte"] > *', { opacity: 0, y: 24, stagger: 0.1 })
        .from('[data-hero="photo"]', { scale: 1.05, duration: 1.2 }, 0)
        .from('[data-hero="carte"]', { opacity: 0, y: 24 }, 0.45)
        .from('[data-hero="barre"]', { scaleX: 0, transformOrigin: 'left', duration: 0.9 }, 0.7)
    },
    { scope: heroRef },
  )

  return (
    <div className="bg-background min-h-dvh overflow-x-clip">
      <a
        href="#contenu"
        className="focus:bg-surface sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:p-2"
      >
        Aller au contenu
      </a>
      <PublicHeader section={section} />
      <main id="contenu">
        <section
          ref={heroRef}
          id="accueil"
          aria-labelledby="titre-accueil"
          className="grid min-h-[100svh] scroll-mt-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
        >
          <div
            data-hero="texte"
            className="flex flex-col justify-center px-6 pt-28 pb-10 sm:px-10 lg:py-24 lg:pr-4 lg:pl-[max(2.5rem,calc((100vw-80rem)/2+2.5rem))]"
          >
            <h1
              id="titre-accueil"
              className="font-tech text-label text-[clamp(1.875rem,3.6vw,3.75rem)] leading-[1.15] font-extrabold text-balance"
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
          <div className="relative min-h-[26rem] overflow-hidden px-3 pb-3 lg:min-h-0 lg:p-0">
            <picture>
              <source media="(min-width: 64rem)" srcSet="/images/accueil-1920.webp" />
              <img
                src="/images/accueil-960.webp"
                alt="Maison malgache en briques avec balcons en bois, en plein jour"
                className="absolute inset-x-3 top-0 bottom-3 h-[calc(100%-0.75rem)] w-[calc(100%-1.5rem)] rounded-[1.75rem] object-cover lg:inset-0 lg:size-full lg:rounded-none"
                data-hero="photo"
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
          ref={featuresRef}
          id="fonctionnalites"
          aria-labelledby="titre-fonctionnalites"
          className="mx-auto max-w-6xl scroll-mt-24 px-6 py-20 sm:px-10 lg:py-28"
        >
          <h2
            data-reveal
            id="titre-fonctionnalites"
            className="font-display text-title1 font-bold sm:text-[2.5rem] sm:leading-tight"
          >
            Fonctionnalités
          </h2>
          <ul className="divide-separator mt-10 grid divide-y md:grid-cols-3 md:divide-x md:divide-y-0">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} data-reveal className="py-8 md:px-8 md:py-2 md:first:pl-0 md:last:pr-0">
                <Icon className="text-accent size-7" strokeWidth={1.6} aria-hidden="true" />
                <h3 className="text-title3 mt-5 font-semibold">{title}</h3>
                <p className="text-body text-label-2 mt-2 max-w-xs">{text}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <Footer note="Photo : Wikimedia Commons, domaine public (CC0)" />
    </div>
  )
}
