import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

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
          <h1 id="accueil-titre">
            Construisez votre maison. <span>Maîtrisez chaque étape.</span>
          </h1>
          <p className="atelier-intro">
            Estimez le coût de votre maison à Madagascar et suivez les travaux avec votre ingénieur.
          </p>
          <div className="atelier-actions">
            <Cta to="/simulation">Simuler mon projet</Cta>
            <Link
              to="/#modeles"
              className="text-accent-hover inline-flex min-h-12 items-center gap-1 font-medium hover:underline"
            >
              Voir les maisons <ChevronRight size={16} aria-hidden />
            </Link>
          </div>
          <p className="text-footnote text-label-2 mt-3">Simulation sans inscription.</p>
        </div>
        <figure className="min-w-0">
          <RecordHouse
            card
            interactive
            className="atelier-view"
            record={{ ...preset(plan, 'Analamanga'), house_model: plan.name }}
          />
          <figcaption>
            <div className="min-w-0" aria-live="polite" aria-atomic="true">
              <p className="font-semibold">{plan.name}</p>
              <p className="text-label-2 text-footnote mt-1">
                {plan.style} <span className="whitespace-nowrap">· {plan.surface} m²</span>
              </p>
            </div>
            <div className="flex gap-1">
              <button type="button" aria-label="Maison précédente" onClick={() => step(-1)}>
                <ChevronLeft size={18} aria-hidden />
              </button>
              <button type="button" aria-label="Maison suivante" onClick={() => step(1)}>
                <ChevronRight size={18} aria-hidden />
              </button>
            </div>
          </figcaption>
          <div className="text-footnote flex flex-wrap items-center justify-between gap-x-4">
            <Link
              className="text-accent-hover inline-flex min-h-11 items-center gap-1 font-medium hover:underline"
              to={`/simulation?modele=${plan.name}`}
            >
              Adapter cette maison <ArrowUpRight size={15} aria-hidden />
            </Link>
            <span className="text-label-2 text-caption">
              Illustration indicative · Plan architectural non validé.
            </span>
          </div>
        </figure>
      </div>
    </section>
  )
}
