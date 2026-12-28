import { JOURNEY } from '../data/journey'
import { Section } from './ui'

/** Les huit étapes d'un dossier, dans l'ordre, telles qu'elles se passent dans l'application. */
export function ConstructionJourney() {
  return (
    <Section id="parcours" spy="parcours" title="Comment ça se passe" aside>
      <ol className="border-separator border-t">
        {JOURNEY.map(({ id, name, text }) => (
          <li
            key={id}
            className="border-separator grid gap-x-8 gap-y-1 border-b py-5 sm:grid-cols-[11rem_minmax(0,1fr)]"
          >
            <h3 className="text-[1.0625rem] font-semibold">{name}</h3>
            <p className="text-label-2 text-[1.0625rem] leading-relaxed">{text}</p>
          </li>
        ))}
      </ol>
    </Section>
  )
}
