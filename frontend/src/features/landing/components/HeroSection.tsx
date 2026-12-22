import { Link } from 'react-router'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { plans, preset, selectedPlan } from '../../architecture/models'
import { RecordHouse } from '../../architecture/RecordHouse'
import { Cta } from './ui'

export function HeroSection() {
  const [plan, setPlan] = useState(() => selectedPlan('Imerina'))
  function step(delta: number) {
    const next = plans[(plans.indexOf(plan) + delta + plans.length) % plans.length]
    if (next) setPlan(next)
  }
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
        <figure className="min-w-0">
          <RecordHouse record={{ ...preset(plan, 'Analamanga'), house_model: plan.name }} />
          <figcaption>
            <Link to={`/simulation?modele=${plan.name}`}>
              Adapter cette maison <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                className="border-separator hover:bg-surface-2 grid size-11 place-items-center rounded-full border"
                aria-label="Maison précédente"
                onClick={() => step(-1)}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                className="border-separator hover:bg-surface-2 grid size-11 place-items-center rounded-full border"
                aria-label="Maison suivante"
                onClick={() => step(1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </figcaption>
        </figure>
      </div>
    </section>
  )
}
