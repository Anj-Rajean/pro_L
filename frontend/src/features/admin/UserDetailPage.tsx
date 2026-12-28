import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Eraser,
  Ban,
  KeyRound,
  LogOut,
  MoreHorizontal,
  Pencil,
  PlayCircle,
  ShieldOff,
  UserCog,
  UserX,
} from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams, useSearchParams } from 'react-router'
import { z } from 'zod'

import { Avatar } from '@/components/ui/Avatar'
import { Badge, statusTone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown'
import { Input, Textarea } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Select } from '@/components/ui/Select'
import { Card } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { applyApiErrors, errorMessage } from '@/lib/forms'
import { AVAILABILITY_LABELS, formatDate, formatDateTime, formatRelative, STATUS_LABELS } from '@/lib/format'
import type { UserDetail } from '@/lib/types'
import { nameSchema, normalizePhone, PASSWORD_MAX, phoneSchema } from '@/lib/validation'

import { adminKeys, useRoles } from './queries'

type Action = null | 'edit' | 'suspend' | 'deactivate' | 'activate' | 'role' | 'revoke' | 'mfa' | 'anonymize'

const reason = z
  .string()
  .trim()
  .min(3, 'Précisez le motif (3 caractères minimum).')
  .max(500, '500 caractères maximum.')
const password = z.string().min(1, 'Votre mot de passe est obligatoire.').max(PASSWORD_MAX)

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-separator flex flex-col gap-0.5 border-b py-3 last:border-0 sm:flex-row sm:gap-4">
      <dt className="text-footnote text-label-3 w-48 shrink-0">{label}</dt>
      <dd className="text-body min-w-0 break-words">{children}</dd>
    </div>
  )
}

/** Formulaire générique dans une boîte de dialogue, avec erreurs serveur reportées. */
function ActionForm<S extends z.ZodType<Record<string, unknown>, Record<string, unknown>>>({
  id,
  schema,
  defaults,
  onSubmit,
  children,
}: {
  id: string
  schema: S
  defaults: z.input<S>
  onSubmit: (values: z.output<S>) => Promise<void>
  children: (form: ReturnType<typeof useForm<z.input<S>, unknown, z.output<S>>>) => React.ReactNode
}) {
  const [general, setGeneral] = useState<string | null>(null)
  const form = useForm<z.input<S>, unknown, z.output<S>>({
    resolver: zodResolver(schema),
    defaultValues: defaults as never,
  })
  const submit = form.handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await onSubmit(values)
    } catch (error) {
      setGeneral(applyApiErrors(error, form.setError, Object.keys(defaults as object)))
    }
  })
  return (
    <form id={id} onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
      {general ? <Alert>{general}</Alert> : null}
      {children(form)}
    </form>
  )
}

export function UserDetailPage() {
  const { id = '' } = useParams()
  const { user: me, can } = useAuth()
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const roles = useRoles()
  const [params, setParams] = useSearchParams()
  // Lien direct depuis la liste (?action=role|suspend|activate) : ouvre la fenêtre correspondante.
  const requested = params.get('action')
  const [action, setActionState] = useState<Action>(
    requested === 'role' || requested === 'suspend' || requested === 'activate' ? requested : null,
  )
  const setAction = (next: Action) => {
    setActionState(next)
    if (next === null && params.has('action')) {
      const rest = new URLSearchParams(params)
      rest.delete('action')
      setParams(rest, { replace: true })
    }
  }
  const query = useQuery({
    queryKey: adminKeys.user(id),
    queryFn: () => api<UserDetail>(`/admin/users/${id}`),
  })

  const apply = (detail: UserDetail, message: string) => {
    queryClient.setQueryData(adminKeys.user(id), detail)
    void queryClient.invalidateQueries({ queryKey: adminKeys.usersAll })
    setAction(null)
    notify(message)
  }
  const revokeOne = useMutation({
    mutationFn: (sessionId: string) => api(`/admin/users/${id}/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      notify('Session révoquée.')
      return queryClient.invalidateQueries({ queryKey: adminKeys.user(id) })
    },
    onError: (e) => notify(errorMessage(e), 'error'),
  })

  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const u = query.data
  const self = me?.id === u.id
  const close = () => setAction(null)

  const anonymized = u.anonymized_at !== null
  const items: DropdownItem[] = anonymized
    ? []
    : ([
        can('users.update') && {
          label: 'Modifier',
          icon: <Pencil className="size-4" aria-hidden="true" />,
          onSelect: () => setAction('edit'),
        },
        can('users.change_role') &&
          !self && {
            label: 'Changer le rôle',
            icon: <UserCog className="size-4" aria-hidden="true" />,
            onSelect: () => setAction('role'),
          },
        can('sessions.revoke') && {
          label: 'Révoquer toutes les sessions',
          icon: <LogOut className="size-4" aria-hidden="true" />,
          onSelect: () => setAction('revoke'),
        },
        can('mfa.reset') &&
          u.mfa_enabled &&
          !self && {
            label: 'Réinitialiser la MFA',
            icon: <ShieldOff className="size-4" aria-hidden="true" />,
            onSelect: () => setAction('mfa'),
          },
        can('users.activate') &&
          u.status !== 'active' && {
            label: 'Activer le compte',
            icon: <PlayCircle className="size-4" aria-hidden="true" />,
            onSelect: () => setAction('activate'),
          },
        can('users.suspend') &&
          u.status === 'active' &&
          !self && {
            label: 'Suspendre',
            icon: <Ban className="size-4" aria-hidden="true" />,
            destructive: true,
            onSelect: () => setAction('suspend'),
          },
        can('users.suspend') &&
          u.status !== 'deactivated' &&
          !self && {
            label: 'Désactiver définitivement',
            icon: <UserX className="size-4" aria-hidden="true" />,
            destructive: true,
            onSelect: () => setAction('deactivate'),
          },
        can('users.suspend') &&
          u.status === 'deactivated' &&
          !self && {
            label: 'Effacer les données personnelles',
            icon: <Eraser className="size-4" aria-hidden="true" />,
            destructive: true,
            onSelect: () => setAction('anonymize'),
          },
      ].filter(Boolean) as DropdownItem[])

  const footer = (form: string, label: string, destructive = false) => (
    <>
      <Button variant="secondary" onClick={close}>
        Annuler
      </Button>
      <Button type="submit" form={form} variant={destructive ? 'destructive' : 'primary'}>
        {label}
      </Button>
    </>
  )

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <Link
        to="/admin/utilisateurs"
        className="text-body text-accent inline-flex items-center gap-1 self-start font-medium hover:underline max-md:min-h-11"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Utilisateurs
      </Link>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <Avatar firstName={u.first_name} lastName={u.last_name} src={u.avatar_url} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-title3 sm:text-title2 lg:text-title1 font-bold">
            {u.first_name} {u.last_name}
          </h1>
          <p className="text-body text-label-2">{u.email}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge tone={statusTone(u.status)}>{STATUS_LABELS[u.status]}</Badge>
            <Badge tone="accent">{u.role.name}</Badge>
            {anonymized ? (
              <Badge tone="danger">Données effacées le {formatDate(u.anonymized_at)}</Badge>
            ) : u.mfa_enabled ? (
              <Badge tone="success">MFA activée</Badge>
            ) : (
              <Badge>MFA désactivée</Badge>
            )}
          </div>
        </div>
        {items.length ? (
          <Dropdown
            label="Actions sur le compte"
            trigger={<MoreHorizontal className="size-5" aria-hidden="true" />}
            items={items}
          />
        ) : null}
      </header>

      <Card>
        <h2 className="text-headline mb-2 font-semibold">Compte</h2>
        <dl>
          <Row label="Téléphone">{u.phone ?? '—'}</Row>
          <Row label="Adresse vérifiée">{u.email_verified ? 'Oui' : 'Non'}</Row>
          <Row label="Créé le">{formatDate(u.created_at)}</Row>
          <Row label="Dernière connexion">{formatDateTime(u.last_login_at)}</Row>
          <Row label="MFA">
            {u.mfa_enabled
              ? `Activée le ${formatDate(u.mfa_enabled_at)} · ${u.recovery_codes_remaining} code(s) de récupération`
              : 'Non activée'}
          </Row>
        </dl>
      </Card>

      {u.client_profile ? (
        <Card>
          <h2 className="text-headline mb-2 font-semibold">Profil client</h2>
          <dl>
            <Row label="Adresse">{u.client_profile.address ?? '—'}</Row>
            <Row label="Ville">{u.client_profile.city ?? '—'}</Row>
            <Row label="Région">{u.client_profile.region ?? '—'}</Row>
            <Row label="Code postal">{u.client_profile.postal_code ?? '—'}</Row>
          </dl>
        </Card>
      ) : null}
      {u.engineer_profile ? (
        <Card>
          <h2 className="text-headline mb-2 font-semibold">Profil ingénieur</h2>
          {can('demands.assign') ? <ProfessionalVerification engineerId={u.id} /> : null}
          <dl>
            <Row label="Vérification professionnelle">
              {u.engineer_profile.verification_status ?? 'pending'}
            </Row>
            <Row label="Zone d’intervention">{u.engineer_profile.intervention_region ?? 'Non précisée'}</Row>
            <Row label="Capacité">{u.engineer_profile.capacity ?? 5} demandes et projets</Row>
            <Row label="Disponibilité">
              {AVAILABILITY_LABELS[u.engineer_profile.availability]}
              {u.engineer_profile.availability_note ? ` — ${u.engineer_profile.availability_note}` : ''}
            </Row>
            <Row label="Spécialité">{u.engineer_profile.specialization ?? '—'}</Row>
            <Row label="Qualification">{u.engineer_profile.qualification ?? '—'}</Row>
            <Row label="Expérience">{u.engineer_profile.years_experience} an(s)</Row>
            <Row label="Inscription à l’Ordre">{u.engineer_profile.registration_number ?? '—'}</Row>
          </dl>
        </Card>
      ) : null}

      <Card>
        <h2 className="text-headline mb-2 font-semibold">Sessions actives ({u.sessions.length})</h2>
        {u.sessions.length === 0 ? (
          <p className="text-body text-label-2">Aucune session active.</p>
        ) : (
          <ul className="divide-separator divide-y">
            {u.sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-body truncate font-medium">
                    {s.browser ?? 'Navigateur inconnu'} · {s.device ?? 'Appareil inconnu'}
                  </p>
                  <p className="text-footnote text-label-3 truncate">
                    {s.ip_address ?? 'IP inconnue'} · active {formatRelative(s.last_activity_at)}
                  </p>
                </div>
                {can('sessions.revoke') ? (
                  <Button
                    variant="destructive-plain"
                    size="sm"
                    loading={revokeOne.isPending && revokeOne.variables === s.id}
                    onClick={() => revokeOne.mutate(s.id)}
                  >
                    Révoquer
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-footnote text-label-3 px-1">
        Les mots de passe, secrets MFA et jetons ne sont jamais visibles, y compris par les administrateurs.
      </p>

      <Dialog
        open={action === 'edit'}
        onClose={close}
        title="Modifier le compte"
        footer={footer('a-edit', 'Enregistrer')}
      >
        <ActionForm
          id="a-edit"
          schema={z.object({ first_name: nameSchema, last_name: nameSchema, phone: phoneSchema })}
          defaults={{ first_name: u.first_name, last_name: u.last_name, phone: u.phone ?? '' }}
          onSubmit={async (v) =>
            apply(
              await api<UserDetail>(`/admin/users/${id}`, {
                method: 'PATCH',
                body: { ...v, phone: normalizePhone(v.phone) ?? '' },
              }),
              'Compte modifié.',
            )
          }
        >
          {({ register, formState: { errors } }) => (
            <>
              <Input label="Prénom" required error={errors.first_name?.message} {...register('first_name')} />
              <Input label="Nom" required error={errors.last_name?.message} {...register('last_name')} />
              <Input label="Téléphone" type="tel" error={errors.phone?.message} {...register('phone')} />
            </>
          )}
        </ActionForm>
      </Dialog>

      {(['suspend', 'deactivate'] as const).map((kind) => (
        <Dialog
          key={kind}
          open={action === kind}
          onClose={close}
          title={kind === 'suspend' ? 'Suspendre le compte' : 'Désactiver le compte'}
          description={
            kind === 'suspend'
              ? 'L’utilisateur sera déconnecté et ne pourra plus se connecter jusqu’à réactivation.'
              : 'Le compte sera désactivé et ses données personnelles conservées selon la politique de rétention. L’adresse email ne pourra plus être utilisée.'
          }
          footer={footer(`a-${kind}`, kind === 'suspend' ? 'Suspendre' : 'Désactiver', true)}
        >
          <ActionForm
            id={`a-${kind}`}
            schema={z.object({ reason })}
            defaults={{ reason: '' }}
            onSubmit={async (v) =>
              apply(
                await api<UserDetail>(`/admin/users/${id}/${kind}`, { method: 'POST', body: v }),
                kind === 'suspend' ? 'Compte suspendu.' : 'Compte désactivé.',
              )
            }
          >
            {({ register, formState: { errors } }) => (
              <Textarea
                label="Motif"
                required
                rows={3}
                hint="Consigné dans le journal d’audit."
                error={errors.reason?.message}
                {...register('reason')}
              />
            )}
          </ActionForm>
        </Dialog>
      ))}

      <Dialog
        open={action === 'activate'}
        onClose={close}
        title="Activer le compte ?"
        description="L’utilisateur pourra de nouveau se connecter."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Annuler
            </Button>
            <Button
              onClick={() => {
                api<UserDetail>(`/admin/users/${id}/activate`, { method: 'POST' }).then(
                  (d) => apply(d, 'Compte activé.'),
                  (e: unknown) => notify(errorMessage(e), 'error'),
                )
              }}
            >
              Activer
            </Button>
          </>
        }
      />

      <Dialog
        open={action === 'revoke'}
        onClose={close}
        title="Révoquer toutes les sessions ?"
        description="L’utilisateur sera déconnecté de tous ses appareils."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Annuler
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                api(`/admin/users/${id}/revoke-sessions`, { method: 'POST' }).then(
                  () => {
                    setAction(null)
                    notify('Sessions révoquées.')
                    void queryClient.invalidateQueries({ queryKey: adminKeys.user(id) })
                  },
                  (e: unknown) => notify(errorMessage(e), 'error'),
                )
              }}
            >
              Révoquer
            </Button>
          </>
        }
      />

      <Dialog
        open={action === 'role'}
        onClose={close}
        title="Changer le rôle"
        description="Les sessions de l’utilisateur seront fermées. Confirmez avec votre mot de passe."
        footer={footer('a-role', 'Changer le rôle')}
      >
        <ActionForm
          id="a-role"
          schema={z.object({ role_id: z.string().min(1, 'Choisissez un rôle.'), password })}
          defaults={{ role_id: u.role.id, password: '' }}
          onSubmit={async (v) =>
            apply(
              await api<UserDetail>(`/admin/users/${id}/role`, { method: 'PUT', body: v }),
              'Rôle modifié.',
            )
          }
        >
          {({ register, formState: { errors } }) => (
            <>
              <Select
                label="Nouveau rôle"
                options={(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))}
                error={errors.role_id?.message}
                {...register('role_id')}
              />
              <PasswordInput
                label="Votre mot de passe"
                autoComplete="current-password"
                required
                error={errors.password?.message}
                {...register('password')}
              />
            </>
          )}
        </ActionForm>
      </Dialog>

      <Dialog
        open={action === 'mfa'}
        onClose={close}
        title="Réinitialiser la double authentification"
        description={
          <span className="flex flex-col gap-2">
            <span>
              À n’utiliser qu’après avoir vérifié l’identité de la personne par un autre canal (appel,
              rencontre).
            </span>
            <span className="text-footnote flex items-center gap-1.5">
              <KeyRound className="size-4" aria-hidden="true" /> L’utilisateur sera déconnecté et devra
              configurer à nouveau la MFA.
            </span>
          </span>
        }
        footer={footer('a-mfa', 'Réinitialiser', true)}
      >
        <ActionForm
          id="a-mfa"
          schema={z.object({ reason, password })}
          defaults={{ reason: '', password: '' }}
          onSubmit={async (v) =>
            apply(
              await api<UserDetail>(`/admin/users/${id}/mfa-recovery`, { method: 'POST', body: v }),
              'Double authentification réinitialisée.',
            )
          }
        >
          {({ register, formState: { errors } }) => (
            <>
              <Textarea
                label="Motif et vérification effectuée"
                required
                rows={3}
                error={errors.reason?.message}
                {...register('reason')}
              />
              <PasswordInput
                label="Votre mot de passe"
                autoComplete="current-password"
                required
                error={errors.password?.message}
                {...register('password')}
              />
            </>
          )}
        </ActionForm>
      </Dialog>

      <Dialog
        open={action === 'anonymize'}
        onClose={close}
        title="Effacer les données personnelles"
        description={
          <span className="flex flex-col gap-2">
            <span>
              Irréversible : nom, adresse email, téléphone, photo, adresses, sessions, historique de connexion
              et simulations sont effacés. Le compte ne pourra plus jamais être réactivé.
            </span>
            <span>
              Les demandes, devis et projets restent, rattachés à un compte anonyme. Refusé tant qu’un dossier
              de cette personne est en cours.
            </span>
          </span>
        }
        footer={footer('a-anonymize', 'Effacer définitivement', true)}
      >
        <ActionForm
          id="a-anonymize"
          schema={z.object({ password })}
          defaults={{ password: '' }}
          onSubmit={async (v) =>
            apply(
              await api<UserDetail>(`/admin/users/${id}/anonymize`, { method: 'POST', body: v }),
              'Données personnelles effacées.',
            )
          }
        >
          {({ register, formState: { errors } }) => (
            <PasswordInput
              label="Votre mot de passe"
              autoComplete="current-password"
              required
              error={errors.password?.message}
              {...register('password')}
            />
          )}
        </ActionForm>
      </Dialog>
    </div>
  )
}

function ProfessionalVerification({ engineerId }: { engineerId: string }) {
  const client = useQueryClient()
  const [verificationReason, setVerificationReason] = useState('')
  const history = useQuery({
    queryKey: ['admin', 'engineer-verification', engineerId],
    queryFn: () =>
      api<{ status: string; reason: string | null; created_at: string }[]>(
        `/admin/matching/engineers/${engineerId}/verification/history`,
      ),
  })
  const action = useMutation({
    mutationFn: (status: string) =>
      api(`/admin/matching/engineers/${engineerId}/verification`, {
        method: 'PUT',
        body: { status, reason: verificationReason.trim() || null },
      }),
    onSuccess: async () => {
      setVerificationReason('')
      await client.invalidateQueries()
    },
  })
  return (
    <div className="flex flex-wrap gap-2">
      {action.error ? <Alert>{errorMessage(action.error)}</Alert> : null}
      <Textarea
        label="Motif de la décision"
        value={verificationReason}
        onChange={(event) => setVerificationReason(event.target.value)}
        hint="Obligatoire pour refuser ou suspendre."
        className="w-full"
      />
      <Button disabled={action.isPending} onClick={() => action.mutate('verified')}>
        Valider les qualifications
      </Button>
      <Button
        variant="secondary"
        disabled={action.isPending || verificationReason.trim().length < 3}
        onClick={() => action.mutate('rejected')}
      >
        Refuser la vérification
      </Button>
      <Button
        variant="secondary"
        disabled={action.isPending || verificationReason.trim().length < 3}
        onClick={() => action.mutate('suspended')}
      >
        Suspendre la vérification
      </Button>
      {history.data?.length ? (
        <div className="w-full">
          <h3 className="font-semibold">Historique des vérifications</h3>
          <ul>
            {history.data.map((entry) => (
              <li key={`${entry.created_at}-${entry.status}`}>
                {formatDateTime(entry.created_at)} · {entry.status}
                {entry.reason ? ` — ${entry.reason}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
