import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { PlanningToolbar } from './PlanningToolbar'

const open = async (query: string) => {
  const onChange = vi.fn()
  render(
    <PlanningToolbar
      stages={[]}
      params={new URLSearchParams(query)}
      shown={2}
      total={2}
      onChange={onChange}
      onReset={vi.fn()}
    />,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /^Filtres/ }))
  return { user, onChange }
}

describe('Filtres du planning', () => {
  it('montre trois filtres et range les autres', async () => {
    const { user, onChange } = await open('')
    expect(screen.getByRole('combobox', { name: 'Étape' })).toBeVisible()
    expect(screen.getByRole('combobox', { name: 'Statut' })).toBeVisible()
    expect(screen.getByRole('checkbox', { name: 'Échéances dépassées uniquement' })).toBeVisible()
    expect(screen.queryByRole('combobox', { name: 'Priorité' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Plus de filtres' }))
    await user.click(screen.getByRole('checkbox', { name: 'Critiques uniquement' }))
    expect(onChange).toHaveBeenCalledWith('critiques', '1')
  })

  it('un filtre actif n’est jamais caché', async () => {
    await open('finies=0')
    expect(screen.getByRole('button', { name: 'Filtres (1)' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Masquer les tâches terminées' })).toBeChecked()
  })
})
