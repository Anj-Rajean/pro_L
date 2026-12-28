import { zodResolver } from '@hookform/resolvers/zod'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MailPlus, MoreHorizontal, RotateCw, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useSearchParams } from 'react-router'
import { z } from 'zod'

import { Badge, type BadgeTone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { Dropdown } from '@/components/ui/Dropdown'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { PageHeader } from '@/components/ui/Settings'
import { Alert, EmptyState, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { applyApiErrors, errorMessage } from '@/lib/forms'
import { formatDateTime } from '@/lib/format'
import type { Invitation, InvitationStatus, Page } from '@/lib/types'
import { emailSchema, nameSchema } from '@/lib/validation'

import { adminKeys, useRoles } from './queries'

const PAGE_SIZE = 20
const STATUS: Record<InvitationStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: 'En attente', tone: 'warning' },
  accepted: { label: 'Acceptée', tone: 'success' },
  revoked: { label: 'Révoquée', tone: 'neutral' },
  expired: { label: 'Expirée', tone: 'danger' },
}

const schema = z.object({
  email: emailSchema,
  first_name: nameSchema,
  last_name: nameSchema,
  role_id: z.string().min(1, 'Choisissez un rôle.'),
})
type Values = z.input<typeof schema>

function InviteDialog({
  open,
  onClose,
  roleCode,
}: {
  open: boolean
  onClose: () => void
  /** Rôle présélectionné (code), par exemple ENGINEER depuis « Inviter un ingénieur ». */
  roleCode?: string
}) {
  const roles = useRoles()
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  // Les comptes clients s'inscrivent eux-mêmes : on invite ingénieurs et administrateurs.
  const options = (roles.data ?? [])
    .filter((r) => r.kind !== 'CLIENT')
    .map((r) => ({ value: r.id, label: r.name }))
  const { register, handleSubmit, reset, setError, formState, setValue, getValues } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { role_id: '' },
  })
  const preselected = roles.data?.find((r) => r.code === roleCode && r.kind !== 'CLIENT')?.id
  useEffect(() => {
    if (open && preselected && !getValues('role_id')) setValue('role_id', preselected)
  }, [open, preselected, getValues, setValue])
  const close = () => {
    reset()
    setGeneral(null)
    onClose()
  }
  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      const body = schema.parse(values)
      await api<Invitation>('/admin/invitations', { method: 'POST', body })
      notify(`Invitation envoyée à ${body.email}.`)
      await queryClient.invalidateQueries({ queryKey: adminKeys.invitationsAll })
      close()
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['email', 'first_name', 'last_name', 'role_id']))
    }
  })
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Inviter un membre"
      description="La personne recevra un lien valable 72 heures pour créer son compte."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Annuler
          </Button>
          <Button type="submit" form="invite" loading={formState.isSubmitting}>
            Envoyer l’invitation
          </Button>
        </>
      }
    >
      <form id="invite" onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-4">
        {general ? <Alert>{general}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Prénom"
            required
            error={formState.errors.first_name?.message}
            {...register('first_name')}
          />
          <Input
            label="Nom"
            required
            error={formState.errors.last_name?.message}
            {...register('last_name')}
          />
        </div>
        <Input
          label="Adresse email"
          type="email"
          required
          error={formState.errors.email?.message}
          {...register('email')}
        />
        <Select
          label="Rôle"
          required
          placeholder="Choisir…"
          options={options}
          error={formState.errors.role_id?.message}
          {...register('role_id')}
        />
      </form>
    </Dialog>
  )
}

export function InvitationsPage() {
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const [revoking, setRevoking] = useState<Invitation | null>(null)
  const filters = {
    status: params.get('statut') ?? '',
    page: Math.max(1, Number(params.get('page')) || 1),
    page_size: PAGE_SIZE,
  }
  const list = useQuery({
    queryKey: adminKeys.invitations(filters),
    queryFn: () => api<Page<Invitation>>('/admin/invitations', { query: filters }),
    placeholderData: keepPreviousData,
  })
  const resend = useMutation({
    mutationFn: (inv: Invitation) =>
      api<Invitation>(`/admin/invitations/${inv.id}/resend`, { method: 'POST' }),
    onSuccess: (inv) => {
      notify(`Invitation renvoyée à ${inv.email}.`)
      return queryClient.invalidateQueries({ queryKey: adminKeys.invitationsAll })
    },
    onError: (e) => notify(errorMessage(e), 'error'),
  })
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key !== 'page') next.delete('page')
    setParams(next, { replace: true })
  }

  const columns: Column<Invitation>[] = [
    {
      key: 'name',
      header: 'Invité',
      className: 'max-w-0 w-full',
      cell: (i) => (
        <div className="min-w-0">
          <p className="truncate font-semibold">
            {i.first_name} {i.last_name}
          </p>
          <p className="text-footnote text-label-3 truncate">{i.email}</p>
        </div>
      ),
    },
    { key: 'role', header: 'Rôle', hideBelow: 'md', cell: (i) => i.role.name },
    {
      key: 'status',
      header: 'Statut',
      cell: (i) => <Badge tone={STATUS[i.status].tone}>{STATUS[i.status].label}</Badge>,
    },
    {
      key: 'expires',
      header: 'Expiration',
      hideBelow: 'lg',
      cell: (i) => (i.status === 'accepted' ? formatDateTime(i.accepted_at) : formatDateTime(i.expires_at)),
    },
    { key: 'by', header: 'Par', hideBelow: 'lg', cell: (i) => i.invited_by ?? '—' },
    {
      key: 'actions',
      header: 'Actions',
      className: 'w-16 text-right',
      cell: (i) =>
        i.status === 'pending' || i.status === 'expired' ? (
          <Dropdown
            label={`Actions pour l’invitation de ${i.email}`}
            trigger={<MoreHorizontal className="size-5" aria-hidden="true" />}
            items={[
              {
                label: 'Renvoyer',
                icon: <RotateCw className="size-4" aria-hidden="true" />,
                onSelect: () => resend.mutate(i),
              },
              ...(i.status === 'pending'
                ? [
                    {
                      label: 'Révoquer',
                      destructive: true,
                      icon: <XCircle className="size-4" aria-hidden="true" />,
                      onSelect: () => setRevoking(i),
                    },
                  ]
                : []),
            ]}
          />
        ) : null,
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Invitations"
        description="Ingénieurs et administrateurs rejoignent IOLTY sur invitation."
        actions={
          <Button
            variant="emphasis"
            icon={<MailPlus className="size-4.5" aria-hidden="true" />}
            onClick={() => setParam('nouvelle', '1')}
          >
            Inviter
          </Button>
        }
      />
      <div className="max-w-56">
        <Select
          label="Statut"
          hideLabel
          placeholder="Tous les statuts"
          options={Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))}
          value={filters.status}
          onChange={(e) => setParam('statut', e.target.value)}
        />
      </div>
      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Invitations"
            columns={columns}
            rows={list.data?.items}
            rowKey={(i) => i.id}
            loading={list.isPending}
            empty={<EmptyState title="Aucune invitation" />}
          />
          {list.data ? (
            <Pagination
              page={filters.page}
              pageSize={PAGE_SIZE}
              total={list.data.total}
              onPageChange={(p) => setParam('page', String(p))}
            />
          ) : null}
        </>
      )}
      <InviteDialog
        open={params.get('nouvelle') === '1'}
        roleCode={params.get('role') ?? undefined}
        onClose={() => {
          const next = new URLSearchParams(params)
          next.delete('nouvelle')
          next.delete('role')
          setParams(next, { replace: true })
        }}
      />
      <ConfirmDialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        destructive
        title="Révoquer l’invitation ?"
        description={`Le lien envoyé à ${revoking?.email ?? ''} ne fonctionnera plus.`}
        confirmLabel="Révoquer"
        onConfirm={async () => {
          if (!revoking) return
          try {
            await api(`/admin/invitations/${revoking.id}/revoke`, { method: 'POST' })
            notify('Invitation révoquée.')
            await queryClient.invalidateQueries({ queryKey: adminKeys.invitationsAll })
          } catch (e) {
            notify(errorMessage(e), 'error')
          }
          setRevoking(null)
        }}
      />
    </div>
  )
}
