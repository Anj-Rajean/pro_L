import { useAuth } from '@/lib/auth'

import { MODELS } from '../data/house'
import { HouseOutline } from './House'
import { order } from './styles'
import { Cta, Play } from './ui'

/** Vert de la marque dans les deux thèmes : l'accent clair du thème sombre serait illisible en aplat. */
export function FinalCTA() {
  const { user } = useAuth()
  return (
    <section data-spy="" aria-labelledby="commencer-titre" className="bg-[#0a7c6e] text-white">
      <Play className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-5 py-20 sm:px-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:py-28">
        <div>
          <h2
            id="commencer-titre"
            className="a-rise text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.05] font-bold tracking-tight text-balance"
          >
            Votre future maison commence aujourd’hui.
          </h2>
          <p className="a-rise mt-6 max-w-xl text-[1.0625rem] leading-relaxed" style={order(1)}>
            Transformez votre idée en un projet structuré. Découvrez une nouvelle manière d’estimer, de
            planifier et de suivre votre construction.
          </p>
          <div className="a-rise mt-9 flex flex-wrap gap-3" style={order(2)}>
            <Cta to="/simulation" variant="onGreen" arrow>
              Simuler mon projet
            </Cta>
            {user ? null : (
              <Cta to="/inscription" variant="outlineOnGreen">
                Créer un compte
              </Cta>
            )}
          </div>
        </div>
        <HouseOutline model={MODELS.etages} className="mx-auto max-w-sm fill-[#0a7c6e]" />
      </Play>
    </section>
  )
}
