import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/lib/api'

import { Dialog } from './Dialog'
import { Dropdown } from './Dropdown'
import { Pagination } from './Pagination'
import { EmptyState, ErrorState } from './States'
import { ToastProvider, useToast } from './Toast'

describe('Pagination', () => {
  it('annonce la plage et change de page', async () => {
    const user = userEvent.setup()
    function Harness() {
      const [page, setPage] = useState(1)
      return <Pagination page={page} pageSize={20} total={45} onPageChange={setPage} />
    }
    render(<Harness />)
    expect(screen.getByText('1–20 sur 45')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Page suivante' }))
    await user.click(screen.getByRole('button', { name: 'Page suivante' }))
    expect(screen.getByText('41–45 sur 45')).toBeInTheDocument()
    expect(screen.getByText('Page 3 / 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Page suivante' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Page précédente' }))
    expect(screen.getByText('21–40 sur 45')).toBeInTheDocument()
  })

  it('liste vide', () => {
    render(<Pagination page={1} pageSize={20} total={0} onPageChange={vi.fn()} />)
    expect(screen.getByText('Aucun résultat')).toBeInTheDocument()
    expect(screen.getByText('Page 1 / 1')).toBeInTheDocument()
  })
})

describe('Dialog', () => {
  it('se ferme sur Échap et clic sur le fond, sauf si non refermable', () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <Dialog open title="Titre" description="Détails" onClose={onClose}>
        contenu
      </Dialog>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Titre' })
    expect(dialog).toHaveAccessibleDescription('Détails')
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    fireEvent.click(dialog)
    expect(onClose).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByText('contenu'))
    expect(onClose).toHaveBeenCalledTimes(2)

    rerender(
      <Dialog open title="Titre" onClose={onClose} dismissible={false}>
        contenu
      </Dialog>,
    )
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    fireEvent.click(screen.getByRole('dialog'))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Fermer la fenêtre' })).not.toBeInTheDocument()

    rerender(
      <Dialog open={false} title="Titre" onClose={onClose}>
        contenu
      </Dialog>,
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('Dropdown', () => {
  it('boucle au clavier, ignore les entrées désactivées et se ferme avec Tab', async () => {
    const user = userEvent.setup()
    const first = vi.fn()
    render(
      <Dropdown
        trigger="Actions"
        label="Actions"
        items={[
          { label: 'Modifier', onSelect: first },
          { label: 'Archiver', onSelect: vi.fn(), disabled: true },
          { label: 'Supprimer', onSelect: vi.fn(), destructive: true },
        ]}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Actions' }))
    const menu = screen.getByRole('menu')
    const items = screen.getAllByRole('menuitem')
    items[0]?.focus()
    await user.keyboard('{ArrowUp}')
    expect(items[2]).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(items[0]).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(items[2]).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'Tab' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })
})

describe('États', () => {
  it('erreur API lisible, erreur inconnue générique, réessai', async () => {
    const user = userEvent.setup()
    const retry = vi.fn()
    const { rerender } = render(
      <ErrorState error={new ApiError(503, 'down', 'Service indisponible.')} onRetry={retry} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Service indisponible.')
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(retry).toHaveBeenCalledOnce()
    rerender(<ErrorState error={new Error('interne')} title="Liste indisponible" />)
    expect(screen.getByText('Une erreur inattendue est survenue.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument()
    rerender(
      <EmptyState
        title="Aucune invitation"
        description="Invitez un ingénieur."
        action={<button>Inviter</button>}
      />,
    )
    expect(screen.getByText('Invitez un ingénieur.')).toBeInTheDocument()
  })
})

describe('Toast', () => {
  it('annonce les messages puis les retire', () => {
    vi.useFakeTimers()
    function Trigger() {
      const { notify } = useToast()
      return (
        <>
          <button onClick={() => notify('Enregistré.')}>ok</button>
          <button onClick={() => notify('Échec.', 'error')}>ko</button>
        </>
      )
    }
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByText('ok'))
    fireEvent.click(screen.getByText('ko'))
    expect(screen.getByRole('status')).toHaveTextContent('Enregistré.')
    expect(screen.getByRole('alert')).toHaveTextContent('Échec.')
    act(() => {
      vi.advanceTimersByTime(4600)
    })
    expect(screen.queryByText('Enregistré.')).not.toBeInTheDocument()
    vi.useRealTimers()
  })

  it('exige le fournisseur', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    function Orphan() {
      useToast()
      return null
    }
    expect(() => render(<Orphan />)).toThrow('useToast doit être utilisé dans <ToastProvider>.')
    spy.mockRestore()
  })
})
