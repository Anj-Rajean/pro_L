import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'

import { PageSkeleton } from '@/components/ui/Skeleton'
import { homePathFor, useAuth } from '@/lib/auth'

function FullPageLoader() {
  return (
    <div className="mx-auto max-w-3xl p-10">
      <PageSkeleton />
    </div>
  )
}

/** Exige une session. Les contrôles côté interface n'adaptent que l'affichage : l'API fait foi. */
export function RequireAuth() {
  const { status, expired } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <FullPageLoader />
  if (status === 'anonymous') {
    return (
      <Navigate
        to={expired ? '/session-expiree' : '/connexion'}
        replace
        state={{ from: location.pathname }}
      />
    )
  }
  return <Outlet />
}

export function RequirePermission({
  permission,
  children,
  fallback,
}: {
  permission: string | string[]
  children?: ReactNode
  fallback?: ReactNode
}) {
  const { can } = useAuth()
  const needed = Array.isArray(permission) ? permission : [permission]
  if (!needed.every(can)) return fallback ?? <Navigate to="/acces-refuse" replace />
  return children ? <>{children}</> : <Outlet />
}

/** Exige au moins une des permissions (ex. client, ingénieur ou supervision). */
export function RequireAnyPermission({
  permissions,
  children,
}: {
  permissions: string[]
  children: ReactNode
}) {
  const { can } = useAuth()
  if (!permissions.some(can)) return <Navigate to="/acces-refuse" replace />
  return <>{children}</>
}

export function RequireKind({ kinds }: { kinds: string[] }) {
  const { user } = useAuth()
  if (!user || !kinds.includes(user.role_kind)) return <Navigate to="/acces-refuse" replace />
  return <Outlet />
}

/** Pages réservées aux visiteurs (connexion, inscription…). */
export function GuestOnly() {
  const { status, user, landing } = useAuth()
  if (status === 'loading') return <FullPageLoader />
  // Seule source de redirection après connexion : la page demandée, sinon l'espace du rôle.
  if (status === 'authenticated' && user) return <Navigate to={landing ?? homePathFor(user)} replace />
  return <Outlet />
}
