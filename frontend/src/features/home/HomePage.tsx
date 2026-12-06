import { Calculator, ClipboardCheck, HardHat, LineChart } from 'lucide-react'
import { Link } from 'react-router'

import { Brand } from '@/components/layout/Brand'
import { buttonClass } from '@/components/ui/Button'
import { homePathFor, useAuth } from '@/lib/auth'

const FEATURES = [
  {
    icon: Calculator,
    title: 'Simulez votre maison',
    text: 'Estimez le coût de votre projet selon la surface, la région et les finitions.',
  },
  {
    icon: ClipboardCheck,
    title: 'Recevez un devis',
    text: 'Un ingénieur étudie votre demande et vous propose un devis détaillé.',
  },
  {
    icon: HardHat,
    title: 'Suivez le chantier',
    text: 'Étapes, tâches et avancement : tout est visible en un coup d’œil.',
  },
  {
    icon: LineChart,
    title: 'Maîtrisez le budget',
    text: 'Des estimations assistées par l’IA, validées par des professionnels.',
  },
]

export function HomePage() {
  const { user } = useAuth()
  return (
    <div className="min-h-dvh">
      <header className="border-separator bg-surface/85 sticky top-0 z-30 border-b backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Brand />
          <nav aria-label="Compte" className="flex items-center gap-2">
            {user ? (
              <Link to={homePathFor(user)} className={buttonClass('primary', 'sm')}>
                Mon espace
              </Link>
            ) : (
              <>
                <Link to="/connexion" className={buttonClass('plain', 'sm')}>
                  Connexion
                </Link>
                <Link to="/inscription" className={buttonClass('primary', 'sm')}>
                  Créer un compte
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="contenu">
        <section className="mx-auto max-w-4xl px-4 pt-16 pb-12 text-center sm:px-6 sm:pt-24">
          <h1 className="text-large font-bold tracking-tight sm:text-[3.25rem] sm:leading-[1.05]">
            Construisez votre maison,
            <br />
            <span className="text-accent">en toute sérénité.</span>
          </h1>
          <p className="text-headline text-label-2 mx-auto mt-5 max-w-2xl">
            IOLTY accompagne les particuliers de Madagascar de la première estimation jusqu’à la réception des
            travaux.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/simulation" className={buttonClass('primary', 'lg')}>
              Simuler mon projet
            </Link>
            <Link to={user ? homePathFor(user) : '/inscription'} className={buttonClass('secondary', 'lg')}>
              {user ? 'Mon espace' : 'Créer un compte'}
            </Link>
          </div>
        </section>
        <section aria-labelledby="fonctionnalites" className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
          <h2 id="fonctionnalites" className="sr-only">
            Fonctionnalités
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="rounded-card border-separator bg-surface shadow-card border p-6">
                <div className="bg-accent-soft text-accent mb-4 flex size-11 items-center justify-center rounded-[0.8rem]">
                  <Icon className="size-5.5" aria-hidden="true" />
                </div>
                <h3 className="text-headline font-semibold">{title}</h3>
                <p className="text-body text-label-2 mt-1">{text}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="border-separator text-footnote text-label-3 border-t py-8 text-center">
        © {new Date().getFullYear()} IOLTY ·{' '}
        <Link to="/conditions" className="hover:underline">
          Conditions d’utilisation
        </Link>
      </footer>
    </div>
  )
}
