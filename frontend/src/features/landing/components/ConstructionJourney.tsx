import { useEffect, useRef, useState } from 'react'

import { cn } from '@/lib/cn'

import { JOURNEY } from '../data/journey'
import { JourneyScene } from './JourneyScene'
import { JourneyPreview } from './JourneyPreview'
import { Example, Section } from './ui'

const isWide = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 64rem)').matches

/**
 * Parcours en huit étapes. Grand écran : les textes défilent, l'aperçu reste visible et suit l'étape
 * atteinte. Petit écran : un sélecteur montre une étape à la fois. Le défilement n'est jamais bloqué.
 */
export function ConstructionJourney() {
  const [index, setIndex] = useState(0)
  const active = JOURNEY[index] ?? JOURNEY[0]
  const list = useRef<HTMLOListElement>(null)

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
      text="Huit étapes pour concevoir votre maison avec un ingénieur et suivre le chantier jusqu’à la remise des clés."
      className="bg-background border-separator border-y lg:py-20 [&_h2]:font-serif [&_h2]:text-[clamp(2.3rem,5vw,4.5rem)] [&_h2]:font-normal"
    >
      <div className="mt-6 grid grid-cols-1 gap-0 lg:mt-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
        <ol ref={list} className="max-lg:order-last lg:pb-32">
          {JOURNEY.map(({ id, name, title, text }, i) => (
            <li
              key={id}
              className={cn(
                'flex flex-col justify-center lg:min-h-[78vh] lg:py-6',
                i === index ? '' : 'max-lg:hidden',
              )}
            >
              <p
                className={cn(
                  'text-xs font-semibold tracking-[.2em] uppercase tabular-nums transition-colors duration-[400ms] max-lg:hidden',
                  i === index ? 'text-accent' : 'text-label-2',
                )}
              >
                0{i + 1} — {name}
              </p>
              <h3
                className={cn(
                  'mt-3 font-serif text-[clamp(1.5rem,3vw,2.6rem)] leading-tight text-balance transition-colors duration-[400ms] max-lg:hidden',
                  i !== index && 'text-label-2',
                )}
              >
                {title}
              </h3>
              <p className="text-label-2 mt-3 max-w-md text-[1.0625rem] leading-relaxed">{text}</p>
              <div aria-hidden="true" className="border-separator mt-6 border-t pt-5">
                <JourneyPreview id={id} />
                <div className="mt-3">
                  <Example />
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="lg:sticky lg:top-24 lg:w-full lg:max-w-[min(100%,calc(120vh-14rem))] lg:self-start lg:justify-self-center">
          <div role="group" aria-label="Étapes du parcours" className="grid grid-cols-8 gap-1">
            {JOURNEY.map(({ id, name }, i) => (
              <button
                key={id}
                type="button"
                aria-label={`Étape 0${i + 1} : ${name}`}
                aria-current={i === index ? 'step' : undefined}
                onClick={() => select(i)}
                className={cn(
                  'text-footnote min-h-11 rounded-full font-semibold tabular-nums transition-colors',
                  i === index ? 'bg-[#173e38] text-[#ffebc7]' : 'text-label-2 hover:bg-fill hover:text-label',
                )}
              >
                0{i + 1}
              </button>
            ))}
          </div>
          <div aria-hidden="true" className="bg-fill mt-3 h-px overflow-hidden rounded-full">
            <div
              className="h-full origin-left rounded-full bg-[#b48848] transition-transform duration-[400ms]"
              style={{ transform: `scaleX(${(index + 1) / JOURNEY.length})` }}
            />
          </div>
          <div aria-live="polite" aria-atomic="true" className="mt-5 lg:hidden">
            <p className="text-accent text-xs font-semibold tracking-widest uppercase">
              0{index + 1} — {active.name}
            </p>
            <h3 className="mt-2 font-serif text-2xl leading-tight text-balance">{active.title}</h3>
          </div>
          <div aria-hidden="true" data-testid="apercu-etape" className="mt-4 max-lg:mx-auto max-lg:max-w-md">
            <JourneyScene index={index} />
          </div>
        </div>
      </div>
    </Section>
  )
}
