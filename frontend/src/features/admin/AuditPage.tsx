import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { DataTable, type Column } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { PageHeader } from '@/components/ui/Settings'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { api } from '@/lib/api'
import { AUDIT_LABELS, formatDateTime } from '@/lib/format'
import type { AuditLog, Page } from '@/lib/types'

import { adminKeys } from './queries'

const PAGE_SIZE = 25
const ACTION_OPTIONS = Object.entries(AUDIT_LABELS)
  .map(([value, label]) => ({ value, label }))
  .sort((a, b) => a.label.localeCompare(b.label, 'fr'))

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : '')
const dayEnd = (d: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : '')

export function AuditPage() {
  const [params, setParams] = useSearchParams()
  const [detail, setDetail] = useState<AuditLog | null>(null)
  const since = params.get('du') ?? ''
  const until = params.get('au') ?? ''
  const target = params.get('cible') ?? ''
  const filters = {
    action: params.get('action') ?? '',
    target_id: UUID.test(target) ? target : '',
    since: dayStart(since),
    until: dayEnd(until),
    page: Math.max(1, Number(params.get('page')) || 1),
    page_size: PAGE_SIZE,
  }
  const logs = useQuery({
    queryKey: adminKeys.audit(filters),
    queryFn: () => api<Page<AuditLog>>('/admin/audit-logs', { query: filters }),
    placeholderData: keepPreviousData,
  })
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key !== 'page') next.delete('page')
    setParams(next, { replace: true })
  }

  const columns: Column<AuditLog>[] = [
    {
      key: 'date',
      header: 'Date',
      cell: (l) => <span className="whitespace-nowrap tabular-nums">{formatDateTime(l.created_at)}</span>,
    },
    {
      key: 'action',
      header: 'Action',
      cell: (l) => (
        <button
          type="button"
          className="text-accent text-left font-medium hover:underline"
          onClick={() => setDetail(l)}
        >
          {AUDIT_LABELS[l.action] ?? l.action}
        </button>
      ),
    },
    {
      key: 'actor',
      header: 'Auteur',
      hideBelow: 'md',
      cell: (l) => l.actor_email ?? <span className="text-label-3">Système</span>,
    },
    {
      key: 'target',
      header: 'Cible',
      hideBelow: 'lg',
      cell: (l) =>
        l.target_type === 'user' && l.target_id ? (
          <Link
            to={`/admin/utilisateurs/${l.target_id}`}
            className="text-footnote text-accent font-mono hover:underline"
          >
            {l.target_id.slice(0, 8)}…
          </Link>
        ) : (
          <span className="text-footnote text-label-3">{l.target_type ?? '—'}</span>
        ),
    },
    {
      key: 'ip',
      header: 'IP',
      hideBelow: 'lg',
      cell: (l) => <span className="text-footnote font-mono">{l.ip_address ?? '—'}</span>,
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Journal d’audit"
        description="Actions sensibles enregistrées, conservées 1 an. Aucun secret n’y figure."
      />
      <search className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select
          label="Action"
          placeholder="Toutes"
          options={ACTION_OPTIONS}
          value={filters.action}
          onChange={(e) => set('action', e.target.value)}
        />
        <Input
          label="Du"
          type="date"
          value={since}
          max={until || undefined}
          onChange={(e) => set('du', e.target.value)}
        />
        <Input
          label="Au"
          type="date"
          value={until}
          min={since || undefined}
          onChange={(e) => set('au', e.target.value)}
        />
        <Input
          label="Identifiant de la cible"
          placeholder="UUID"
          value={target}
          maxLength={36}
          error={target && !UUID.test(target) ? 'Identifiant invalide.' : undefined}
          onChange={(e) => set('cible', e.target.value.trim())}
        />
      </search>
      {logs.isError ? (
        <ErrorState error={logs.error} onRetry={() => void logs.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Journal d’audit"
            columns={columns}
            rows={logs.data?.items}
            rowKey={(l) => l.id}
            loading={logs.isPending}
            empty={<EmptyState title="Aucun événement" />}
          />
          {logs.data ? (
            <Pagination
              page={filters.page}
              pageSize={PAGE_SIZE}
              total={logs.data.total}
              onPageChange={(p) => set('page', String(p))}
            />
          ) : null}
        </>
      )}
      <Dialog
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail ? (AUDIT_LABELS[detail.action] ?? detail.action) : ''}
        size="lg"
      >
        {detail ? (
          <dl className="text-body grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 pb-4">
            <dt className="text-label-3">Date</dt>
            <dd>{formatDateTime(detail.created_at)}</dd>
            <dt className="text-label-3">Code</dt>
            <dd className="text-footnote font-mono">{detail.action}</dd>
            <dt className="text-label-3">Auteur</dt>
            <dd>{detail.actor_email ?? 'Système'}</dd>
            <dt className="text-label-3">Cible</dt>
            <dd className="text-footnote font-mono break-all">
              {detail.target_type ?? '—'} {detail.target_id ?? ''}
            </dd>
            <dt className="text-label-3">IP</dt>
            <dd className="text-footnote font-mono">{detail.ip_address ?? '—'}</dd>
            <dt className="text-label-3">Détails</dt>
            <dd>
              <pre className="rounded-control bg-fill/70 text-footnote overflow-x-auto p-3 font-mono">
                {JSON.stringify(detail.details, null, 2)}
              </pre>
            </dd>
          </dl>
        ) : null}
      </Dialog>
    </div>
  )
}
