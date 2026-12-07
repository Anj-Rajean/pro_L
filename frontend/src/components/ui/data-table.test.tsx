import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import { DataTable } from './DataTable'

it('un lien dans la ligne n’active pas aussi la ligne', async () => {
  const onRowClick = vi.fn()
  render(
    <DataTable
      caption="Demandes"
      columns={[
        { key: 'ref', header: 'Référence', cell: () => <a href="#d1">DEM-00001</a> },
        { key: 'title', header: 'Titre', cell: () => 'Villa' },
      ]}
      rows={[{ id: 'd1' }]}
      rowKey={(row) => row.id}
      onRowClick={onRowClick}
      empty={null}
    />,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('link', { name: 'DEM-00001' }))
  expect(onRowClick).not.toHaveBeenCalled()
  await user.click(screen.getByText('Villa'))
  expect(onRowClick).toHaveBeenCalledTimes(1)
})
