import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { clientUser, renderAs } from '@/test/business'
import { renderPage } from '@/test/render'

import { AppShell } from './AppShell'
import { AuthLayout } from './AuthLayout'
import { Footer } from './Footer'

const footer = () => screen.findByRole('contentinfo')

describe('Pied de page', () => {
  it('visiteur : produit, ressources, informations légales et contact', async () => {
    renderPage(<Footer />)
    const links = within(await footer())
    const logo = links.getByRole('link', { name: 'IOLTY Madagascar — accueil' })
    expect(logo.querySelector('img')).toHaveAttribute('src', '/brand/logo-clair.svg')
    expect(logo.querySelector('source')).toHaveAttribute('srcset', '/brand/logo-sombre.svg')
    for (const [name, href] of [
      ['Simulation', '/simulation'],
      ['Fonctionnalités', '/#fonctionnalites'],
      ['Questions fréquentes', '/#questions'],
      ['Licences tierces', '/legal/licenses'],
      ['Connexion', '/connexion'],
      ['Créer un compte', '/inscription'],
      ['Conditions d’utilisation', '/legal/terms'],
      ['Confidentialité', '/legal/privacy'],
      ['Mentions légales', '/legal/notice'],
      ['Contact et assistance', '/contact'],
      ['anjc3257@gmail.com', 'mailto:anjc3257@gmail.com'],
      ['+261 34 26 564 46', 'tel:+261342656446'],
    ] as const)
      expect(links.getByRole('link', { name })).toHaveAttribute('href', href)
    expect(links.getByText(`© ${new Date().getFullYear()} IOLTY — Tous droits réservés.`)).toBeInTheDocument()
  })

  it('personne connectée : son espace et ses paramètres, pas de connexion', async () => {
    renderAs(clientUser(), '/x', '/x', <Footer />)
    const links = within(await footer())
    expect(links.getByRole('link', { name: 'Mon espace' })).toHaveAttribute('href', '/espace')
    expect(links.getByRole('link', { name: 'Paramètres' })).toHaveAttribute('href', '/compte')
    expect(links.getByRole('link', { name: 'Préférences de confidentialité' })).toBeInTheDocument()
    expect(links.queryByRole('link', { name: 'Connexion' })).not.toBeInTheDocument()
  })

  it('présent dans l’application et sur les écrans de connexion', async () => {
    const { unmount } = renderAs(clientUser(), '/espace', '/espace', <AppShell />)
    expect(within(await footer()).getByRole('link', { name: 'Conditions d’utilisation' })).toBeInTheDocument()
    unmount()
    renderPage(<AuthLayout title="Connexion">…</AuthLayout>)
    expect(within(await footer()).getByRole('link', { name: 'Conditions d’utilisation' })).toBeInTheDocument()
  })
})

describe('Logo', () => {
  it('le menu affiche uniquement le symbole IOLTY dans les deux thèmes', async () => {
    renderAs(clientUser(), '/espace', '/espace', <AppShell />)
    const banner = await screen.findByRole('banner')
    const brand = within(banner).getByRole('link', { name: 'IOLTY — accueil' })
    expect(brand.querySelectorAll('img')).toHaveLength(1)
    expect(brand.querySelector('img')).toHaveAttribute('src', '/brand/icone-clair.svg')
    expect(brand.querySelector('source')).toHaveAttribute('srcset', '/brand/icone-sombre.svg')
  })
})
