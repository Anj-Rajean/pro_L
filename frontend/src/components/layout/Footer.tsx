import { Link } from 'react-router'

import { homePathFor, useAuth } from '@/lib/auth'

import { Brand } from './Brand'

const linkClass =
  'hover:text-label inline-flex min-h-8 items-center transition-colors hover:underline max-sm:min-h-11'

const copyright = () => `© ${new Date().getFullYear()} IOLTY — Tous droits réservés.`

const LEGAL = [
  { to: '/legal/terms', label: 'Conditions d’utilisation' },
  { to: '/legal/privacy', label: 'Confidentialité' },
  { to: '/legal/notice', label: 'Mentions légales' },
  { to: '/contact', label: 'Contact' },
]

/** Pied de page des pages publiques. `note` : mention propre à la page (crédit photo…). */
export function Footer({ note }: { note?: string }) {
  const { user } = useAuth()
  const groups = [
    {
      title: 'Découvrir',
      links: [
        { to: '/', label: 'Accueil' },
        { to: '/simulation', label: 'Estimer mon projet' },
      ],
    },
    {
      title: 'Compte',
      links: user
        ? [
            { to: homePathFor(user), label: 'Mon espace' },
            { to: '/compte', label: 'Paramètres' },
          ]
        : [
            { to: '/connexion', label: 'Connexion' },
            { to: '/inscription', label: 'Créer un compte' },
          ],
    },
    { title: 'Informations', links: LEGAL },
  ]
  return (
    <footer className="border-separator bg-surface text-footnote text-label-2 border-t">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 pt-12 pb-8 sm:px-10 md:grid-cols-[1.4fr_2fr]">
        <div>
          <Brand />
          <p className="mt-3 max-w-xs">Estimez votre budget et suivez votre chantier à Madagascar.</p>
        </div>
        <nav aria-label="Pied de page" className="grid grid-cols-2 gap-8 sm:grid-cols-3">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="font-tech text-caption text-label mb-2 font-semibold">{group.title}</p>
              <ul>
                {group.links.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to} className={linkClass}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <div className="mx-auto max-w-6xl px-6 sm:px-10">
        <div className="border-separator flex flex-wrap justify-between gap-x-6 gap-y-1 border-t py-5">
          <p>{copyright()}</p>
          {note ? <p>{note}</p> : null}
        </div>
      </div>
    </footer>
  )
}

/** Pied de page discret : application connectée et écrans de connexion. */
export function SlimFooter({ inert }: { inert?: boolean }) {
  return (
    <footer inert={inert} className="border-separator text-footnote text-label-2 w-full border-t">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 px-4 py-3 sm:px-6 lg:px-10">
        <p>{copyright()}</p>
        <nav aria-label="Informations légales" className="flex flex-wrap gap-x-5">
          {LEGAL.map((link) => (
            <Link key={link.to} to={link.to} className={linkClass}>
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  )
}
