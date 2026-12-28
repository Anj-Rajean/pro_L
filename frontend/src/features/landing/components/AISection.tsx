import { Section } from './ui'

/* Ce que l'application calcule réellement. À mettre à jour quand un modèle entre en service ou en sort. */
const ESTIMATES = [
  ['Prix et durée des travaux', 'Dès la simulation, pour tout le monde.'],
  ['Matériaux de la maison', 'Dès la simulation : ciment, fer, sable, briques, bois, toiture.'],
  ['Durée de chaque étape', 'L’ingénieur la compare à son planning.'],
  ['Ouvriers et matériaux d’une tâche', 'L’ingénieur les corrige, puis les valide ou non.'],
] as const

export function AISection() {
  return (
    <Section id="intelligence" title="D’où viennent les chiffres" aside>
      <p className="max-w-2xl text-[1.0625rem] leading-relaxed">
        Les estimations sont calculées par intelligence artificielle, à partir de données synthétiques, pas de
        chantiers réels. Elles donnent un ordre de grandeur. Le prix qui compte est celui du devis de
        l’ingénieur.
      </p>
      <dl className="border-separator mt-8 border-t">
        {ESTIMATES.map(([name, use]) => (
          <div key={name} className="border-separator grid gap-x-8 gap-y-1 border-b py-4 sm:grid-cols-2">
            <dt className="text-[1.0625rem] font-semibold">{name}</dt>
            <dd className="text-label-2 text-[1.0625rem]">{use}</dd>
          </div>
        ))}
      </dl>
      <p className="text-label-2 mt-6 max-w-2xl">
        Les estimations sont indicatives et ne remplacent pas l’expertise d’un professionnel.
      </p>
    </Section>
  )
}
