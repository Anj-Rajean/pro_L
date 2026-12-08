import { Link } from 'react-router'

import { CONTACT } from '@/features/legal/labels'
import { homePathFor, useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'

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
      title: 'Produit',
      links: [
        { to: '/#fonctionnalites', label: 'Fonctionnalités' },
        { to: '/simulation', label: 'Simulation' },
        { to: '/#intelligence', label: 'Intelligence artificielle' },
        { to: '/#suivi', label: 'Suivi de chantier' },
      ],
    },
    {
      title: 'Ressources',
      links: [
        { to: '/#parcours', label: 'Comment ça marche' },
        { to: '/#questions', label: 'Questions fréquentes' },
        ...(user
          ? [
              { to: homePathFor(user), label: 'Mon espace' },
              { to: '/compte', label: 'Paramètres' },
            ]
          : [
              { to: '/connexion', label: 'Connexion' },
              { to: '/inscription', label: 'Créer un compte' },
            ]),
      ],
    },
    {
      title: 'Informations légales',
      links: [
        ...LEGAL.filter((link) => link.to !== '/contact'),
        { to: '/legal/licenses', label: 'Licences tierces' },
        // Choix liés au compte : la page n'existe que pour une personne connectée.
        ...(user ? [{ to: '/compte/informations-legales', label: 'Préférences de confidentialité' }] : []),
      ],
    },
  ]
  return (
    <footer className="border-separator bg-surface text-footnote text-label-2 border-t">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 pt-12 pb-8 sm:px-10 md:grid-cols-[1.4fr_2fr]">
        <div>
          <Brand />
          <address className="mt-5 flex flex-col items-start not-italic">
            <a href={`mailto:${CONTACT.email}`} className={linkClass}>
              {CONTACT.email}
            </a>
            <a href={`tel:${CONTACT.phone.replace(/\s/g, '')}`} className={linkClass}>
              {CONTACT.phone}
            </a>
            <span className="py-1.5">{CONTACT.country}</span>
            <Link to="/contact" className={linkClass}>
              Contact et assistance
            </Link>
          </address>
        </div>
        <nav aria-label="Pied de page" className="grid grid-cols-2 gap-8 sm:grid-cols-3">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="text-footnote text-label mb-2 font-semibold">{group.title}</p>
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
export function SlimFooter({ inert, width = 'max-w-6xl' }: { inert?: boolean; width?: string }) {
  return (
    <footer inert={inert} className="border-separator text-footnote text-label-2 w-full border-t">
      <div
        className={cn(
          'mx-auto flex flex-wrap items-center justify-between gap-x-6 px-4 py-3 sm:px-6 lg:px-10',
          width,
        )}
      >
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
