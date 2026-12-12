import { Catalogue } from '../architecture/Catalogue'
import { useEffect } from 'react'
import { useLocation } from 'react-router'

import { Footer } from '@/components/layout/Footer'
import { PublicHeader } from '@/components/layout/PublicHeader'

import { AISection } from './components/AISection'
import { ConstructionJourney } from './components/ConstructionJourney'
import { FAQSection } from './components/FAQSection'
import { FinalCTA } from './components/FinalCTA'
import { HeroSection } from './components/HeroSection'
import { InteractiveDemo } from './components/InteractiveDemo'
import { ProductOverview } from './components/ProductOverview'
import { SimulationPreview } from './components/SimulationPreview'
import { TrackingSection } from './components/TrackingSection'
import { UserSpacesSection } from './components/UserSpacesSection'
import { useActiveSection } from './hooks/useActiveSection'

const SITE_URL = import.meta.env.VITE_SITE_URL as string | undefined

/** Page d'accueil publique. */
export function LandingPage() {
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
        <ProductOverview />
        <ConstructionJourney />
        <SimulationPreview />
        <AISection />
        <InteractiveDemo />
        <TrackingSection />
        <UserSpacesSection />
        <FAQSection />
        <FinalCTA />
      </main>
      <Footer note="Photo : TUBS, Wikimedia Commons, domaine public" />
    </div>
  )
}
