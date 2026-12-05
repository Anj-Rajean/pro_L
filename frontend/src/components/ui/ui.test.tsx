import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { ConfirmDialog } from './ConfirmDialog'
import { DataTable } from './DataTable'
import { Dropdown } from './Dropdown'
import { Input } from './Input'
import { OTPInput } from './OTPInput'
import { Pagination } from './Pagination'
import { PasswordInput } from './PasswordInput'
import { Switch } from './Switch'

describe('Field / Input', () => {
  it('associe libellé, aide et erreur au champ', () => {
    render(<Input label="Ville" hint="Facultatif" error="Trop long." required />)
    const input = screen.getByLabelText('Ville')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAttribute('aria-required', 'true')
    expect(input).toHaveAccessibleDescription('Trop long. Facultatif')
    expect(screen.getByRole('alert')).toHaveTextContent('Trop long.')
  })
})

describe('PasswordInput', () => {
  it('affiche et masque le mot de passe', async () => {
    const user = userEvent.setup()
    render(<PasswordInput label="Mot de passe" />)
    const input = screen.getByLabelText('Mot de passe')
    expect(input).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: 'Afficher le mot de passe' }))
    expect(input).toHaveAttribute('type', 'text')
    await user.click(screen.getByRole('button', { name: 'Masquer le mot de passe' }))
    expect(input).toHaveAttribute('type', 'password')
  })
  it('annonce la robustesse', () => {
    render(<PasswordInput label="Nouveau" showStrength strengthValue="Construire-Maison-2026!" />)
    expect(screen.getByText(/Robustesse : Excellent/)).toBeInTheDocument()
  })
})

function OtpHarness({ onComplete }: { onComplete: (v: string) => void }) {
  const [value, setValue] = useState('')
  return <OTPInput value={value} onChange={setValue} onComplete={onComplete} />
}

describe('OTPInput', () => {
  it('ne garde que 6 chiffres et signale la saisie complète (collage)', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    render(<OtpHarness onComplete={onComplete} />)
    const input = screen.getByLabelText('Code à 6 chiffres')
    expect(input).toHaveAttribute('autocomplete', 'one-time-code')
    await user.click(input)
    await user.paste('12 34-56789')
    expect(input).toHaveValue('123456')
    expect(onComplete).toHaveBeenCalledWith('123456')
  })
})

describe('Switch', () => {
  it('expose role=switch et bascule', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Switch label="Devis" checked={false} onChange={onChange} />)
    const sw = screen.getByRole('switch', { name: 'Devis' })
    expect(sw).toHaveAttribute('aria-checked', 'false')
    await user.click(sw)
    expect(onChange).toHaveBeenCalledWith(true)
  })
})

describe('ConfirmDialog', () => {
  it('confirme puis attend la fin de l’action', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn(() => Promise.resolve())
    render(
      <ConfirmDialog
        open
        title="Supprimer ?"
        description="Irréversible."
        confirmLabel="Supprimer"
        destructive
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByRole('dialog', { name: 'Supprimer ?' })).toHaveAccessibleDescription('Irréversible.')
    await user.click(screen.getByRole('button', { name: 'Supprimer' }))
    expect(onConfirm).toHaveBeenCalledOnce()
  })
})

describe('Dropdown', () => {
  it('s’ouvre, se parcourt au clavier et se ferme avec Échap', async () => {
    const user = userEvent.setup()
    const onA = vi.fn()
    render(
      <Dropdown
        label="Actions"
        trigger="…"
        items={[
          { label: 'A', onSelect: onA },
          { label: 'B', onSelect: vi.fn() },
        ]}
      />,
    )
    const button = screen.getByRole('button', { name: 'Actions' })
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menuitem', { name: 'A' })).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'B' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(button).toHaveFocus()
    await user.click(button)
    await user.click(screen.getByRole('menuitem', { name: 'A' }))
    expect(onA).toHaveBeenCalledOnce()
  })
})

describe('DataTable et Pagination', () => {
  it('trie via les en-têtes et annonce l’ordre', async () => {
    const user = userEvent.setup()
    const onSort = vi.fn()
    render(
      <DataTable
        caption="Liste"
        columns={[{ key: 'name', header: 'Nom', sortable: true, cell: (r: { name: string }) => r.name }]}
        rows={[{ name: 'Hery' }]}
        rowKey={(r) => r.name}
        sort={{ key: 'name', order: 'asc' }}
        onSortChange={onSort}
      />,
    )
    expect(screen.getByRole('columnheader', { name: /Nom/ })).toHaveAttribute('aria-sort', 'ascending')
    await user.click(screen.getByRole('button', { name: /Nom/ }))
    expect(onSort).toHaveBeenCalledWith({ key: 'name', order: 'desc' })
  })
  it('désactive les bornes de pagination', () => {
    render(<Pagination page={1} pageSize={20} total={45} onPageChange={vi.fn()} />)
    expect(screen.getByText('1–20 sur 45')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Page précédente' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Page suivante' })).toBeEnabled()
  })
})
