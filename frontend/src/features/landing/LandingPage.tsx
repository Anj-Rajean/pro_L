import { Catalogue } from '../architecture/Catalogue'
import { useEffect } from 'react'
import { useLocation } from 'react-router'

import { Footer } from '@/components/layout/Footer'
import { PublicHeader } from '@/components/layout/PublicHeader'

import { AISection } from './components/AISection'
import { ConstructionJourney } from './components/ConstructionJourney'
import { FAQSection } from './components/FAQSection'
import { HeroSection } from './components/HeroSection'
import { InteractiveDemo } from './components/InteractiveDemo'
import { SimulationPreview } from './components/SimulationPreview'
import { TrackingSection } from './components/TrackingSection'
import { UserSpacesSection } from './components/UserSpacesSection'
import { useActiveSection } from './hooks/useActiveSection'

const SITE_URL = import.meta.env.VITE_SITE_URL as string | undefined

/** Le code de l'application arrive dès que l'on vise un lien, avant le clic. */
function usePreload() {
  useEffect(() => {
    const events = ['pointerover', 'focusin', 'touchstart'] as const
    const stop = () => {
      for (const name of events) document.removeEventListener(name, load)
    }
    function load(event: Event) {
      if (!(event.target instanceof Element) || !event.target.closest('a[href^="/"]:not([href*="#"])')) return
      stop()
      // Un échec réseau ici est sans effet : la page se charge normalement au clic.
      import('@/routes/pages').catch(() => undefined)
    }
    for (const name of events) document.addEventListener(name, load, { passive: true })
    return stop
  }, [])
}

/** Page d'accueil publique. */
export function LandingPage() {
  usePreload()
  const section = useActiveSection()
  const { hash, key } = useLocation()

  // Le menu et le pied de page mènent aux sections depuis n'importe quelle page.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash, key])

  return (
    <div className="bg-background min-h-dvh overflow-x-clip">
      {SITE_URL ? <link rel="canonical" href={`${SITE_URL}/`} /> : null}
      <a
        href="#contenu"
        className="focus:bg-surface sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:p-2"
      >
        Aller au contenu
      </a>
      <PublicHeader section={section} />
      <main className="atelier-landing" id="contenu">
        <HeroSection />
        <Catalogue />
        <SimulationPreview />
        <ConstructionJourney />
        <InteractiveDemo />
        <TrackingSection />
        <AISection />
        <UserSpacesSection />
        <FAQSection />
      </main>
      <Footer />
    </div>
  )
}
