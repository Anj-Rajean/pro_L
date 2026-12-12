import { Link } from 'react-router'
import { ArrowUpRight } from 'lucide-react'
import { Highlands } from '@/components/house-illustration/Highlands'
import { useInView, useSequence } from '../hooks/useInView'
import { Cta } from './ui'

const BUILD = [0, 130, 300, 510, 690, 850] as const
export function HeroSection() {
  const [figure, visible] = useInView<HTMLElement>('0px', 0.2)
  const step = useSequence(visible, BUILD)
  return (
    <section id="accueil" data-spy="" aria-labelledby="accueil-titre" className="atelier-hero">
      <div className="atelier-spread">
        <div className="atelier-copy">
          <p className="atelier-index">Habitat · Madagascar</p>
          <h1 id="accueil-titre">
            Construisez votre maison. <em>Maîtrisez chaque étape.</em>
          </h1>
          <p className="atelier-intro">
            Explorez les modèles, estimez votre budget et suivez les travaux avec votre ingénieur, jusqu’à la
            remise des clés.
          </p>
          <div className="atelier-actions">
            <Cta to="/simulation" arrow>
              Simuler mon projet
            </Cta>
            <Cta to="/#modeles" variant="secondary">
              Voir les maisons
            </Cta>
          </div>
          <p className="text-footnote text-label-2 mt-4">Simulation accessible sans création de compte.</p>
        </div>
        <figure ref={figure}>
          <Highlands stage={step} />
          <figcaption>
            <span>Fig. 01</span>
            <Link to="/simulation?modele=Imerina">
              Imerina <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
            <span>Maison à galerie · Hautes Terres</span>
          </figcaption>
        </figure>
      </div>
    </section>
  )
}
