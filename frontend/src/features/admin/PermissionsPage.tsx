import { useQueryClient } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'

import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'
import type { Permission, Role } from '@/lib/types'

import { adminKeys, usePermissions, useRoles } from './queries'

/** Permissions verrouillées sur le rôle ADMIN système (miroir de LOCKED_ADMIN_PERMISSIONS). */
const LOCKED_ADMIN = new Set([
  'users.read',
  'users.activate',
  'roles.read',
  'roles.manage',
  'permissions.manage',
])

function isLocked(role: Role, code: string) {
  return role.is_system && role.code === 'ADMIN' && LOCKED_ADMIN.has(code)
}

export function PermissionsPage() {
  const roles = useRoles()
  const permissions = usePermissions()
  const { can, user } = useAuth()
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const [params, setParams] = useSearchParams()
  const editable = can('permissions.manage')
  const selectedId = params.get('role') ?? roles.data?.[0]?.id ?? ''
  const role = roles.data?.find((r) => r.id === selectedId)
  // Brouillon par rôle : absent = permissions enregistrées.
  const [drafts, setDrafts] = useState<Record<string, Set<string>>>({})
  const [saving, setSaving] = useState(false)

  const grouped = useMemo(() => {
    const map = new Map<string, Permission[]>()
    for (const p of permissions.data ?? []) map.set(p.category, [...(map.get(p.category) ?? []), p])
    return [...map.entries()]
  }, [permissions.data])

  if (roles.isPending || permissions.isPending) return <PageSkeleton />
  if (roles.isError) return <ErrorState error={roles.error} />
  if (permissions.isError) return <ErrorState error={permissions.error} />
  if (!role) return <ErrorState error={new Error('Rôle introuvable.')} />

  const draft = drafts[role.id] ?? new Set(role.permissions)
  const setDraft = (next: Set<string> | ((current: Set<string>) => Set<string>)) =>
    setDrafts((all) => {
      const current = all[role.id] ?? new Set(role.permissions)
      return { ...all, [role.id]: typeof next === 'function' ? next(current) : next }
    })
  const discard = () =>
    setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== role.id)))
  const dirty = draft.size !== role.permissions.length || role.permissions.some((p) => !draft.has(p))
  const ownRole = user?.role_code === role.code
  const toggle = (code: string) =>
    setDraft((current) => {
      const next = new Set(current)
      if (next.has(code)) next.delete(code)
      else next.add(code)
      return next
    })

  const save = async () => {
    setSaving(true)
    try {
      await api<Role>(`/admin/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: { permission_codes: [...draft].sort() },
      })
      await queryClient.invalidateQueries({ queryKey: adminKeys.roles })
      discard()
      notify('Permissions enregistrées. Elles s’appliquent dès la prochaine requête des membres.')
    } catch (e) {
      notify(errorMessage(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Matrice des permissions"
        description="Cochez les actions autorisées pour le rôle sélectionné."
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <Select
          label="Rôle"
          className="sm:w-72"
          options={roles.data.map((r) => ({ value: r.id, label: `${r.name} (${r.permissions.length})` }))}
          value={role.id}
          onChange={(e) => setParams({ role: e.target.value }, { replace: true })}
        />
        {editable ? (
          <div className="flex gap-2">
            <Button variant="secondary" disabled={!dirty || saving} onClick={discard}>
              Annuler
            </Button>
            <Button disabled={!dirty} loading={saving} onClick={() => void save()}>
              Enregistrer
            </Button>
          </div>
        ) : null}
      </div>
      {ownRole && editable ? (
        <Alert tone="warning">
          Vous modifiez votre propre rôle : vous ne pouvez accorder ou retirer que les permissions
          d’administration que vous détenez.
        </Alert>
      ) : null}
      {!editable ? (
        <Alert tone="info">
          Lecture seule : la modification nécessite la permission « permissions.manage ».
        </Alert>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        {grouped.map(([category, perms]) => (
          <fieldset
            key={category}
            className="rounded-card border-separator bg-surface shadow-card border p-5"
          >
            <legend className="sr-only">{category}</legend>
            <h2 aria-hidden="true" className="text-headline mb-3 font-semibold">
              {category}
            </h2>
            <ul className="flex flex-col gap-1">
              {perms.map((p) => {
                const locked = isLocked(role, p.code)
                return (
                  <li key={p.code}>
                    <label className="rounded-control hover:bg-fill/60 flex cursor-pointer items-start gap-3 px-2 py-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-5 shrink-0 accent-[var(--c-accent)]"
                        checked={draft.has(p.code)}
                        disabled={!editable || locked}
                        onChange={() => toggle(p.code)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="text-body block">{p.description}</span>
                        <span className="text-caption text-label-3 block font-mono">{p.code}</span>
                      </span>
                      {locked ? (
                        <Lock className="text-label-3 mt-1 size-4" aria-label="Permission verrouillée" />
                      ) : null}
                    </label>
                  </li>
                )
              })}
            </ul>
          </fieldset>
        ))}
      </div>
    </div>
  )
}
