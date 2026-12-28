import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Ban, Eye, MoreHorizontal, PlayCircle, ScrollText, Search, UserCog, UserPlus } from 'lucide-react'
import { useSearchParams, useNavigate, Link } from 'react-router'

import { Avatar } from '@/components/ui/Avatar'
import { Badge, statusTone } from '@/components/ui/Badge'
import { buttonClass } from '@/components/ui/Button'
import { DataTable, type Column, type SortState } from '@/components/ui/DataTable'
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { PageHeader } from '@/components/ui/Settings'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { STATUS_LABELS } from '@/lib/format'
import type { Page, UserListItem } from '@/lib/types'
import { useDebounced } from '@/lib/useDebounced'

import { adminKeys, useRoles } from './queries'

const PAGE_SIZE = 20
const STATUS_OPTIONS = Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))
const SORTS = ['created_at', 'last_login_at', 'email', 'last_name', 'status']

export function UsersPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { can, user: me } = useAuth()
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

  const actionsFor = (u: UserListItem): DropdownItem[] => {
    const detail = `/admin/utilisateurs/${u.id}`
    const items: (DropdownItem | false)[] = [
      {
        label: 'Voir la fiche',
        icon: <Eye className="size-4" aria-hidden="true" />,
        onSelect: () => void navigate(detail),
      },
      can('users.change_role') &&
        u.id !== me?.id && {
          label: 'Changer le rôle',
          icon: <UserCog className="size-4" aria-hidden="true" />,
          onSelect: () => void navigate(`${detail}?action=role`),
        },
      can('users.suspend') &&
        u.status === 'active' &&
        u.id !== me?.id && {
          label: 'Suspendre',
          icon: <Ban className="size-4" aria-hidden="true" />,
          destructive: true,
          onSelect: () => void navigate(`${detail}?action=suspend`),
        },
      can('users.activate') &&
        u.status === 'suspended' && {
          label: 'Réactiver',
          icon: <PlayCircle className="size-4" aria-hidden="true" />,
          onSelect: () => void navigate(`${detail}?action=activate`),
        },
      can('audit.read') && {
        label: 'Historique d’audit',
        icon: <ScrollText className="size-4" aria-hidden="true" />,
        onSelect: () => void navigate(`/admin/audit?cible=${u.id}`),
      },
    ]
    return items.filter((item): item is DropdownItem => item !== false)
  }

  const columns: Column<UserListItem>[] = [
    {
      key: 'last_name',
      header: 'Nom',
      sortable: true,
      cell: (u) => (
        <div className="flex items-center gap-3">
          <Avatar
            firstName={u.first_name}
            lastName={u.last_name}
            src={u.avatar_url}
            size="sm"
            className="max-sm:hidden"
          />
          <Link
            to={`/admin/utilisateurs/${u.id}`}
            className="min-w-0 font-semibold hover:underline md:whitespace-nowrap"
            onClick={(e) => e.stopPropagation()}
          >
            {u.first_name} {u.last_name}
          </Link>
        </div>
      ),
    },
    {
      key: 'email',
      header: 'E-mail',
      sortable: true,
      hideBelow: 'md',
      // max-w-0 + w-full : la colonne prend la place restante et tronque au lieu de déborder.
      className: 'max-w-0 w-full',
      cell: (u) => <span className="text-label-2 block truncate">{u.email}</span>,
    },
    { key: 'role', header: 'Rôle', hideBelow: 'md', cell: (u) => u.role.name },
    {
      key: 'status',
      header: 'Statut',
      sortable: true,
      cell: (u) => <Badge tone={statusTone(u.status)}>{STATUS_LABELS[u.status]}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (u) => (
        // La ligne entière ouvre la fiche : le menu d'actions ne doit pas déclencher ce clic.
        <div
          role="presentation"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="flex justify-end"
        >
          <Dropdown
            label={`Actions pour ${u.first_name} ${u.last_name}`}
            trigger={<MoreHorizontal className="size-5" aria-hidden="true" />}
            items={actionsFor(u)}
          />
        </div>
      ),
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
            <Link to="/admin/invitations?nouvelle=1&role=ENGINEER" className={buttonClass('emphasis')}>
              <UserPlus className="size-4.5" aria-hidden="true" />
              Inviter un ingénieur
            </Link>
          ) : null
        }
      />
      {can('demands.assign') ? (
        <Link to="/admin/verifications-ingenieurs" className="text-accent font-semibold hover:underline">
          Voir les vérifications professionnelles
        </Link>
      ) : null}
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
