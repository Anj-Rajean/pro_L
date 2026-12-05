import { Navigate } from 'react-router'

import { DashboardPage } from '@/features/admin/DashboardPage'

import { RequirePermission } from './guards'

/** /admin : tableau de bord si autorisé, sinon la liste des utilisateurs. */
export function AdminIndex() {
  return (
    <RequirePermission permission="stats.read" fallback={<Navigate to="/admin/utilisateurs" replace />}>
      <DashboardPage />
    </RequirePermission>
  )
}
