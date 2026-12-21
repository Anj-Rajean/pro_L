import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ADMIN_PERMS, renderAdmin } from '@/test/admin'
import { clientUser, renderAs } from '@/test/business'

import { AppShell } from './AppShell'

const PERMS = [...ADMIN_PERMS, 'stats.read', 'projects.read_all', 'audit.read']
const mainNav = () => screen.findByRole('navigation', { name: 'Navigation principale' })

describe('Menu supérieur', () => {
  it('client : accès aux devis', async () => {
    renderAs(clientUser(), '/espace', '/espace', <AppShell />)
    const nav = await mainNav()
    expect(within(nav).getByRole('link', { name: 'Mon espace' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Devis' })).toHaveAttribute('href', '/devis')
    expect(within(nav).queryByRole('link', { name: 'Vérification interne' })).not.toBeInTheDocument()
  })

  it('administrateur : le panneau s’ouvre au clavier et se ferme avec Échap', async () => {
    const { user } = renderAdmin('/admin/roles', '/admin/roles', <AppShell />, PERMS)
    const nav = await mainNav()
    const trigger = within(nav).getByRole('button', { name: 'Comptes' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(within(nav).queryByRole('link', { name: 'Utilisateurs' })).not.toBeInTheDocument()
    trigger.focus()
    await user.keyboard('{Enter}')
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(within(nav).getByRole('link', { name: 'Utilisateurs' })).toHaveAttribute(
      'href',
      '/admin/utilisateurs',
    )
    await user.tab()
    await user.keyboard('{Escape}')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()
  })

  it('souris : un clic après le survol ne referme pas le panneau, en sortir le referme', async () => {
    const { user } = renderAdmin('/admin/roles', '/admin/roles', <AppShell />, PERMS)
    const trigger = within(await mainNav()).getByRole('button', { name: 'Comptes' })
    await user.hover(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await user.hover(screen.getByRole('main'))
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('une rubrique réduite à une seule entrée autorisée devient un lien direct', async () => {
    renderAdmin('/admin/audit', '/admin/audit', <AppShell />, ['audit.read'])
    const nav = await mainNav()
    expect(within(nav).getByRole('link', { name: 'Journal d’audit' })).toBeInTheDocument()
    expect(within(nav).queryByRole('button')).not.toBeInTheDocument()
  })

  it('la pastille est placée sous la page active dès l’affichage', async () => {
    renderAs(clientUser(), '/espace', '/espace', <AppShell />)
    const pill = (await mainNav()).querySelector<HTMLElement>('span[aria-hidden]')
    expect(pill?.style.visibility).toBe('inherit')
  })

  it('mobile : Échap ferme le menu et rend le focus au bouton', async () => {
    const { user } = renderAs(clientUser(), '/espace', '/espace', <AppShell />)
    const trigger = await screen.findByRole('button', { name: 'Ouvrir le menu' })
    await user.click(trigger)
    expect(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', { name: 'Fermer le menu' }),
    ).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
})
