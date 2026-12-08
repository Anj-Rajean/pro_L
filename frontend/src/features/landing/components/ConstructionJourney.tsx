import { useEffect, useRef, useState } from 'react'

import { cn } from '@/lib/cn'

import { MODELS } from '../data/house'
import { JOURNEY } from '../data/journey'
import { House } from './House'
import { JourneyPreview } from './JourneyPreview'
import { panelClass } from './styles'
import { Example, Section } from './ui'

const isWide = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 64rem)').matches

/**
 * Parcours en huit étapes. Grand écran : les textes défilent, l'aperçu reste visible et suit l'étape
 * atteinte. Petit écran : un sélecteur montre une étape à la fois. Le défilement n'est jamais bloqué.
 */
export function ConstructionJourney() {
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLOListElement>(null)
  const step = JOURNEY[index] ?? JOURNEY[0]

  useEffect(() => {
    if (!list.current || typeof IntersectionObserver === 'undefined') return
    const items = [...list.current.children]
    const observer = new IntersectionObserver(
      (entries) => {
        // Défilement rapide : plusieurs passages arrivent ensemble, le dernier compte.
        const entry = entries.filter((e) => e.isIntersecting).at(-1)
        if (entry && isWide()) setIndex(items.indexOf(entry.target))
      },
      { rootMargin: '-45% 0px -50% 0px' },
    )
    items.forEach((item) => observer.observe(item))
    return () => observer.disconnect()
  }, [])

  const select = (i: number) => {
    setIndex(i)
    if (isWide()) list.current?.children[i]?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }

  return (
    <Section
      id="parcours"
      spy="parcours"
      title="De votre première idée à votre nouvelle maison."
      text="Découvrez comment IOLTY vous accompagne à chaque étape de votre projet de construction."
      className="bg-surface border-separator border-y"
    >
      <div className="mt-10 grid grid-cols-1 gap-8 lg:mt-0 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
        <ol ref={list} className="max-lg:order-last lg:pb-32">
          {JOURNEY.map(({ id, name, title, text }, i) => (
            <li
              key={id}
              className={cn(
                'flex flex-col justify-center lg:min-h-[64vh]',
                i === index ? '' : 'max-lg:hidden',
              )}
            >
              <p
                className={cn(
                  'text-footnote font-semibold tabular-nums transition-colors duration-[400ms]',
                  i === index ? 'text-accent' : 'text-label-2',
                )}
              >
                0{i + 1} — {name}
              </p>
              <h3
                className={cn(
                  'mt-3 text-[clamp(1.5rem,2.6vw,2rem)] leading-tight font-semibold text-balance transition-colors duration-[400ms]',
                  i !== index && 'text-label-2',
                )}
              >
                {title}
              </h3>
              <p className="text-label-2 mt-3 max-w-md text-[1.0625rem] leading-relaxed">{text}</p>
            </li>
          ))}
        </ol>
        <div className="lg:sticky lg:top-24 lg:flex lg:h-[calc(100vh-7rem)] lg:max-h-[46rem] lg:flex-col lg:justify-center">
          <div role="group" aria-label="Étapes du parcours" className="grid grid-cols-4 gap-1 sm:grid-cols-8">
            {JOURNEY.map(({ id, name }, i) => (
              <button
                key={id}
                type="button"
                aria-label={`Étape 0${i + 1} : ${name}`}
                aria-current={i === index ? 'step' : undefined}
                onClick={() => select(i)}
                className={cn(
                  'text-footnote min-h-11 rounded-xl font-semibold tabular-nums transition-colors',
                  i === index ? 'bg-accent text-on-accent' : 'text-label-2 hover:bg-fill hover:text-label',
                )}
              >
                0{i + 1}
              </button>
            ))}
          </div>
          <div aria-hidden="true" className="bg-fill mt-3 h-1 overflow-hidden rounded-full">
            <div
              className="bg-accent h-full origin-left rounded-full transition-transform duration-[400ms]"
              style={{ transform: `scaleX(${(index + 1) / JOURNEY.length})` }}
            />
          </div>
          <div
            aria-hidden="true"
            data-testid="apercu-etape"
            className="bg-background border-separator mt-4 rounded-[1.75rem] border p-4 sm:p-6"
          >
            <House model={MODELS.terrasses} stage={step.house} className="mx-auto h-44 sm:h-56" />
            <div className={cn(panelClass, '-mt-2 min-h-[16.5rem] p-4 sm:mx-6 sm:p-5')}>
              <div key={step.id}>
                <JourneyPreview id={step.id} />
              </div>
            </div>
          </div>
          <div className="mt-2 text-center">
            <Example />
          </div>
        </div>
      </div>
    </Section>
  )
}
