import { formatAr } from '../../business/labels'
import { DEMO_BARS, DEMO_PROJECT } from '../data/demo'
import { MODELS } from '../data/house'
import { useInView, useSequence } from '../hooks/useInView'
import { House } from './House'
import { order } from './styles'
import { Cta, Example } from './ui'

/** Plan, fondations, murs, toiture, finitions, puis indicateurs (ms). */
const BUILD = [50, 400, 900, 1400, 1800, 2200] as const

const card =
  'glass glass-strong absolute rounded-2xl p-3.5 transition-[opacity,translate] duration-500 sm:p-4 data-[off]:translate-y-3 data-[off]:opacity-0'

export function HeroSection() {
  const [figure, visible] = useInView<HTMLElement>('0px', 0.2)
  const step = useSequence(visible, BUILD)
  const off = step < BUILD.length ? '' : undefined
  return (
    <section
      id="accueil"
      data-spy=""
      aria-labelledby="accueil-titre"
      className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-5 pt-28 pb-16 sm:px-10 lg:min-h-[min(100svh,58rem)] lg:grid-cols-[minmax(0,7fr)_minmax(0,6fr)] lg:pt-32"
    >
      <div className="play" data-in="">
        <p className="a-rise border-separator-strong text-footnote text-label-2 inline-flex rounded-full border px-3.5 py-1.5 font-medium">
          La construction, autrement.
        </p>
        <h1
          id="accueil-titre"
          className="font-display mt-6 text-[clamp(2.5rem,5.6vw,5rem)] leading-[1.02] font-bold tracking-[-0.03em]"
        >
          <span className="a-rise block" style={order(1)}>
            Construisez votre maison.
          </span>{' '}
          <span className="a-rise text-accent block" style={order(2)}>
            Maîtrisez chaque étape.
          </span>
        </h1>
        <p className="a-rise text-label-2 mt-7 max-w-xl text-[1.0625rem] leading-relaxed" style={order(3)}>
          IOLTY vous accompagne de la première estimation jusqu’à la réception de votre maison. Simulez votre
          projet, anticipez vos dépenses, planifiez vos travaux et suivez leur évolution depuis une plateforme
          unique.
        </p>
        <div className="a-rise mt-9 flex flex-wrap gap-3" style={order(4)}>
          <Cta to="/simulation" arrow>
            Simuler mon projet
          </Cta>
          <Cta to="/#a-propos" variant="secondary">
            Découvrir IOLTY
          </Cta>
        </div>
        <p className="a-rise text-footnote text-label-2 mt-4" style={order(5)}>
          Simulation accessible sans création de compte.
        </p>
      </div>

      <figure ref={figure} aria-label="Aperçu illustratif d’un projet suivi dans IOLTY" className="relative">
        <div aria-hidden="true" className="relative pt-10 pb-24 sm:pb-20">
          <House model={MODELS.villa} stage={step} />
          <div data-off={off} className={`${card} top-0 left-0`}>
            <p className="text-caption text-label-2">Budget estimé</p>
            <p className="text-headline font-semibold tabular-nums">{formatAr(DEMO_PROJECT.budget)}</p>
          </div>
          <div data-off={off} className={`${card} top-16 right-0 w-36 delay-100 sm:w-40`}>
            <p className="text-caption text-label-2 flex justify-between">
              Avancement
              <span className="text-label font-semibold tabular-nums">{DEMO_PROJECT.progress} %</span>
            </p>
            <div className="bg-fill mt-2 h-1.5 overflow-hidden rounded-full">
              <div className="bg-accent h-full rounded-full" style={{ width: `${DEMO_PROJECT.progress}%` }} />
            </div>
          </div>
          <div
            data-off={off}
            className={`${card} bottom-0 left-[8%] flex w-[84%] flex-col gap-1.5 delay-200 sm:left-[20%] sm:w-[68%]`}
          >
            {DEMO_BARS.slice(0, 5).map((bar, i) => (
              <div key={bar.name} className="text-caption grid grid-cols-[6rem_1fr] items-center">
                <span className="text-label-2">{bar.name}</span>
                <span className="relative h-2">
                  <span
                    className={`absolute inset-y-0 rounded-full ${i === 2 ? 'bg-amber' : 'bg-accent'}`}
                    style={{ left: `${bar.start}%`, width: `${bar.length}%` }}
                  />
                </span>
              </div>
            ))}
          </div>
        </div>
        <figcaption className="mt-3 text-center">
          <Example />
        </figcaption>
      </figure>
    </section>
  )
}
