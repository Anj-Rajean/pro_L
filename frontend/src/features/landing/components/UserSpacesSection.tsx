import { Link } from 'react-router'

import { useAuth } from '@/lib/auth'

import { Section } from './ui'

export function UserSpacesSection() {
  const { user } = useAuth()
  return (
    <Section id="a-propos" spy="a-propos" title="Qui fait quoi" aside>
      <div className="grid gap-10 sm:grid-cols-2">
        <div>
          <h3 className="text-title3 font-semibold">Vous</h3>
          <p className="text-label-2 mt-2 text-[1.0625rem] leading-relaxed">
            Vous envoyez la demande, acceptez ou refusez le devis, suivez les travaux en photos et validez la
            réception de la maison.
          </p>
          {user ? null : (
            <Link
              to="/inscription"
              className="text-accent mt-3 inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
            >
              Créer mon compte
            </Link>
          )}
        </div>
        <div>
          <h3 className="text-title3 font-semibold">Votre ingénieur</h3>
          <p className="text-label-2 mt-2 text-[1.0625rem] leading-relaxed">
            Il visite le terrain, écrit le devis, prépare le planning et note l’avancement. Les comptes
            ingénieur sont créés sur invitation de l’administrateur.
          </p>
        </div>
      </div>
    </Section>
  )
}
