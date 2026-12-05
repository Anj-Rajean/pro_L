import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search, ShieldCheck, UserPlus } from 'lucide-react'
import { useSearchParams, useNavigate, Link } from 'react-router'

import { Avatar } from '@/components/ui/Avatar'
import { Badge, statusTone } from '@/components/ui/Badge'
import { buttonClass } from '@/components/ui/Button'
import { DataTable, type Column, type SortState } from '@/components/ui/DataTable'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { PageHeader } from '@/components/ui/Settings'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatRelative, STATUS_LABELS } from '@/lib/format'
import type { Page, UserListItem } from '@/lib/types'
import { useDebounced } from '@/lib/useDebounced'

import { adminKeys, useRoles } from './queries'

const PAGE_SIZE = 20
const STATUS_OPTIONS = Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))
const SORTS = ['created_at', 'last_login_at', 'email', 'last_name', 'status']

export function UsersPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const roles = useRoles()
  const q = params.get('q') ?? ''
  const debouncedQ = useDebounced(q)
  const filters = {
    q: debouncedQ.trim().slice(0, 100),
    role_id: params.get('role') ?? '',
    status: params.get('status') ?? '',
    sort: SORTS.includes(params.get('sort') ?? '') ? (params.get('sort') as string) : 'created_at',
    order: params.get('order') === 'asc' ? 'asc' : 'desc',
    page: Math.max(1, Number(params.get('page')) || 1),
    page_size: PAGE_SIZE,
  }
  const users = useQuery({
    queryKey: adminKeys.users(filters),
    queryFn: () => api<Page<UserListItem>>('/admin/users', { query: filters }),
    placeholderData: keepPreviousData,
  })

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    if (!('page' in patch)) next.delete('page')
    setParams(next, { replace: true })
  }

  const columns: Column<UserListItem>[] = [
    {
      key: 'last_name',
      header: 'Utilisateur',
      sortable: true,
      // max-w-0 + w-full : la colonne prend la place restante et tronque au lieu de déborder.
      className: 'max-w-0 w-full',
      cell: (u) => (
        <div className="flex items-center gap-3">
          <Avatar firstName={u.first_name} lastName={u.last_name} src={u.avatar_url} size="sm" />
          <div className="min-w-0">
            <Link
              to={`/admin/utilisateurs/${u.id}`}
              className="block truncate font-semibold hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {u.first_name} {u.last_name}
            </Link>
            <p className="text-footnote text-label-3 truncate">{u.email}</p>
          </div>
        </div>
      ),
    },
    { key: 'role', header: 'Rôle', hideBelow: 'md', cell: (u) => u.role.name },
    {
      key: 'status',
      header: 'Statut',
      sortable: true,
      cell: (u) => <Badge tone={statusTone(u.status)}>{STATUS_LABELS[u.status]}</Badge>,
    },
    {
      key: 'mfa',
      header: 'MFA',
      hideBelow: 'lg',
      cell: (u) =>
        u.mfa_enabled ? (
          <ShieldCheck className="text-success size-5" aria-label="Activée" />
        ) : (
          <span className="text-label-3">Non</span>
        ),
    },
    {
      key: 'last_login_at',
      header: 'Dernière connexion',
      sortable: true,
      hideBelow: 'lg',
      cell: (u) => formatRelative(u.last_login_at),
    },
    {
      key: 'created_at',
      header: 'Création',
      sortable: true,
      hideBelow: 'md',
      cell: (u) => formatDate(u.created_at),
    },
  ]

  const sort: SortState = { key: filters.sort, order: filters.order as 'asc' | 'desc' }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Utilisateurs"
        description={users.data ? `${users.data.total} compte(s)` : undefined}
        actions={
          can('users.create') ? (
            <Link to="/admin/invitations?nouvelle=1" className={buttonClass('primary')}>
              <UserPlus className="size-4.5" aria-hidden="true" />
              Inviter
            </Link>
          ) : null
        }
      />
      <search className="grid gap-3 sm:grid-cols-[1fr_12rem_12rem]">
        <div className="relative">
          <Input
            label="Rechercher"
            hideLabel
            type="search"
            placeholder="Nom ou adresse email"
            value={q}
            maxLength={100}
            onChange={(e) => update({ q: e.target.value })}
            className="[&_input]:pl-10"
          />
          <Search
            className="text-label-3 pointer-events-none absolute top-3.5 left-3.5 size-4"
            aria-hidden="true"
          />
        </div>
        <Select
          label="Rôle"
          hideLabel
          placeholder="Tous les rôles"
          options={(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
          value={filters.role_id}
          onChange={(e) => update({ role: e.target.value })}
        />
        <Select
          label="Statut"
          hideLabel
          placeholder="Tous les statuts"
          options={STATUS_OPTIONS}
          value={filters.status}
          onChange={(e) => update({ status: e.target.value })}
        />
      </search>
      {users.isError ? (
        <ErrorState error={users.error} onRetry={() => void users.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Liste des utilisateurs"
            columns={columns}
            rows={users.data?.items}
            rowKey={(u) => u.id}
            loading={users.isPending}
            sort={sort}
            onSortChange={(s) => update({ sort: s.key, order: s.order })}
            onRowClick={(u) => void navigate(`/admin/utilisateurs/${u.id}`)}
            empty={
              <EmptyState title="Aucun utilisateur" description="Modifiez la recherche ou les filtres." />
            }
          />
          {users.data ? (
            <Pagination
              page={filters.page}
              pageSize={PAGE_SIZE}
              total={users.data.total}
              onPageChange={(p) => update({ page: String(p) })}
            />
          ) : null}
        </>
      )}
    </div>
  )
}
