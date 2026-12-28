import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { Lock, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { z } from 'zod'

import { Badge } from '@/components/ui/Badge'
import { Button, buttonClass } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { applyApiErrors, errorMessage } from '@/lib/forms'
import type { Role } from '@/lib/types'

import { adminKeys, useRoles } from './queries'

const KIND_LABELS = { CLIENT: 'Client', ENGINEER: 'Ingénieur', ADMIN: 'Administrateur' } as const
const KIND_OPTIONS = Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))

const roleSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(
      z
        .string()
        .regex(
          /^[A-Z][A-Z0-9_]{1,39}$/,
          'Majuscules, chiffres et _ ; commence par une lettre (2 à 40 caractères).',
        ),
    ),
  name: z.string().trim().min(2, '2 caractères minimum.').max(80, '80 caractères maximum.'),
  description: z.string().trim().max(500, '500 caractères maximum.'),
  kind: z.enum(['CLIENT', 'ENGINEER', 'ADMIN']),
  mfa_required: z.boolean(),
})
type RoleValues = z.input<typeof roleSchema>

function RoleDialog({ role, open, onClose }: { role: Role | null; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const editing = role !== null
  const { register, handleSubmit, reset, setError, formState } = useForm<RoleValues>({
    resolver: zodResolver(roleSchema),
    values: role
      ? {
          code: role.code,
          name: role.name,
          description: role.description,
          kind: role.kind,
          mfa_required: role.mfa_required,
        }
      : { code: '', name: '', description: '', kind: 'ENGINEER', mfa_required: true },
  })
  const close = () => {
    reset()
    setGeneral(null)
    onClose()
  }
  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    const v = roleSchema.parse(values)
    try {
      if (editing) {
        await api<Role>(`/admin/roles/${role.id}`, {
          method: 'PATCH',
          body: { name: v.name, description: v.description, mfa_required: v.mfa_required },
        })
      } else {
        await api<Role>('/admin/roles', { method: 'POST', body: v })
      }
      notify(editing ? 'Rôle modifié.' : 'Rôle créé. Attribuez-lui maintenant des permissions.')
      await queryClient.invalidateQueries({ queryKey: adminKeys.roles })
      close()
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['code', 'name', 'description', 'kind', 'mfa_required']))
    }
  })
  return (
    <Dialog
      open={open}
      onClose={close}
      title={editing ? `Modifier « ${role.name} »` : 'Nouveau rôle'}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Annuler
          </Button>
          <Button type="submit" form="role-form" loading={formState.isSubmitting}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-4">
        {general ? <Alert>{general}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Code"
            required
            disabled={editing}
            className="font-mono"
            hint="Ex. : CONDUCTEUR_TRAVAUX"
            error={formState.errors.code?.message}
            {...register('code')}
          />
          <Select
            label="Famille"
            options={KIND_OPTIONS}
            disabled={editing}
            hint="Détermine l’espace et le profil."
            error={formState.errors.kind?.message}
            {...register('kind')}
          />
        </div>
        <Input label="Nom" required error={formState.errors.name?.message} {...register('name')} />
        <Textarea
          label="Description"
          rows={3}
          error={formState.errors.description?.message}
          {...register('description')}
        />
        <Checkbox
          label="Double authentification obligatoire"
          description="Les membres devront l’activer à leur prochaine connexion."
          {...register('mfa_required')}
        />
      </form>
    </Dialog>
  )
}

export function RolesPage() {
  const roles = useRoles()
  const { can } = useAuth()
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const [editing, setEditing] = useState<Role | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<Role | null>(null)
  const manage = can('roles.manage')

  if (roles.isPending) return <PageSkeleton />
  if (roles.isError) return <ErrorState error={roles.error} onRetry={() => void roles.refetch()} />

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Rôles"
        description="Chaque utilisateur possède un rôle ; chaque rôle regroupe des permissions."
        actions={
          manage ? (
            <Button
              variant="emphasis"
              icon={<Plus className="size-4.5" aria-hidden="true" />}
              onClick={() => setCreating(true)}
            >
              Nouveau rôle
            </Button>
          ) : null
        }
      />
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {roles.data.map((role) => (
          <li
            key={role.id}
            className="rounded-card border-separator bg-surface shadow-card flex flex-col gap-3 border p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-headline truncate font-semibold">{role.name}</h2>
                <p className="text-caption text-label-3 font-mono">{role.code}</p>
              </div>
              {role.is_system ? (
                <Badge>
                  <Lock className="size-3" aria-hidden="true" /> Système
                </Badge>
              ) : null}
            </div>
            <p className="text-body text-label-2 line-clamp-3 flex-1">
              {role.description || 'Aucune description.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Badge tone="accent">{KIND_LABELS[role.kind]}</Badge>
              <Badge>{role.user_count} membre(s)</Badge>
              <Badge>{role.permissions.length} permission(s)</Badge>
              {role.mfa_required ? (
                <Badge tone="success">
                  <ShieldCheck className="size-3" aria-hidden="true" /> MFA
                </Badge>
              ) : null}
            </div>
            <div className="border-separator flex flex-wrap gap-1 border-t pt-3">
              <Link
                to={`/admin/permissions?role=${role.id}`}
                aria-label={`Permissions du rôle ${role.name}`}
                className={buttonClass('plain', 'sm')}
              >
                Permissions
              </Link>
              {manage ? (
                <Button
                  variant="plain"
                  size="sm"
                  icon={<Pencil className="size-3.5" aria-hidden="true" />}
                  aria-label={`Modifier le rôle ${role.name}`}
                  onClick={() => setEditing(role)}
                >
                  Modifier
                </Button>
              ) : null}
              {manage && !role.is_system ? (
                <Button
                  variant="destructive-plain"
                  size="sm"
                  icon={<Trash2 className="size-3.5" aria-hidden="true" />}
                  disabled={role.user_count > 0}
                  title={role.user_count > 0 ? 'Réattribuez d’abord les membres de ce rôle.' : undefined}
                  aria-label={`Supprimer le rôle ${role.name}`}
                  onClick={() => setDeleting(role)}
                >
                  Supprimer
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <RoleDialog
        role={editing}
        open={creating || editing !== null}
        onClose={() => (setCreating(false), setEditing(null))}
      />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        destructive
        title="Supprimer ce rôle ?"
        description={`Le rôle « ${deleting?.name ?? ''} » sera supprimé définitivement.`}
        confirmLabel="Supprimer"
        onConfirm={async () => {
          if (!deleting) return
          try {
            await api(`/admin/roles/${deleting.id}`, { method: 'DELETE' })
            notify('Rôle supprimé.')
            await queryClient.invalidateQueries({ queryKey: adminKeys.roles })
          } catch (e) {
            notify(errorMessage(e), 'error')
          }
          setDeleting(null)
        }}
      />
    </div>
  )
}
