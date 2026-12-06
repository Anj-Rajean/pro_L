import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, KeyRound, Link2, ShieldCheck, ShieldOff, XCircle } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { z } from 'zod'

import { useProviders } from '@/features/auth/google'
import { MfaSetupSteps } from '@/features/auth/MfaSetupSteps'
import { RecoveryCodesPanel } from '@/features/auth/RecoveryCodes'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Card, PageHeader, SecurityCard } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { applyApiErrors, errorMessage } from '@/lib/forms'
import { formatDate, formatDateTime, LOGIN_REASONS } from '@/lib/format'
import type { MfaSetup, MfaStatus, Profile } from '@/lib/types'
import { PASSWORD_MAX, passwordProblems } from '@/lib/validation'

import { accountKeys, useApplyProfile, useLoginHistory, useMfaStatus, useProfile } from './queries'
import { SetPasswordLink } from './SetPasswordLink'

const changeSchema = z
  .object({
    current_password: z.string().min(1, 'Le mot de passe actuel est obligatoire.').max(PASSWORD_MAX),
    new_password: z.string().max(PASSWORD_MAX),
    new_password_confirm: z.string().max(PASSWORD_MAX),
  })
  .superRefine((v, ctx) => {
    const problem = passwordProblems(v.new_password)[0]
    if (problem) ctx.addIssue({ code: 'custom', path: ['new_password'], message: problem })
    else if (v.new_password === v.current_password)
      ctx.addIssue({
        code: 'custom',
        path: ['new_password'],
        message: 'Choisissez un mot de passe différent de l’actuel.',
      })
    if (v.new_password !== v.new_password_confirm)
      ctx.addIssue({
        code: 'custom',
        path: ['new_password_confirm'],
        message: 'Les mots de passe ne correspondent pas.',
      })
  })
type ChangeValues = z.infer<typeof changeSchema>

function ChangePassword({ hasPassword, email }: { hasPassword: boolean; email: string }) {
  if (!hasPassword)
    return (
      <Card>
        <h2 id="mot-de-passe" className="text-headline mb-1 font-semibold">
          Mot de passe
        </h2>
        <p className="text-body text-label-2 mb-4">
          Vous vous connectez avec Google : votre compte n’a pas encore de mot de passe. Un mot de passe est
          nécessaire pour activer la double authentification ou dissocier Google.
        </p>
        <p className="text-body text-accent">
          <SetPasswordLink email={email} />
        </p>
      </Card>
    )
  return <ChangePasswordForm />
}

function ChangePasswordForm() {
  const { notify } = useToast()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, control, reset, setError, formState } = useForm<ChangeValues>({
    resolver: zodResolver(changeSchema),
    mode: 'onTouched',
  })
  const strength = useWatch({ control, name: 'new_password' })

  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await api('/auth/change-password', { method: 'POST', body: values })
      reset()
      notify('Mot de passe modifié. Vos autres sessions ont été fermées.')
    } catch (error) {
      setGeneral(
        applyApiErrors(error, setError, ['current_password', 'new_password', 'new_password_confirm']),
      )
    }
  })
  return (
    <Card>
      <h2 id="mot-de-passe" className="text-headline mb-1 font-semibold">
        Mot de passe
      </h2>
      <p className="text-body text-label-2 mb-5">La modification ferme toutes vos autres sessions.</p>
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {general ? <Alert>{general}</Alert> : null}
        {/* Aide les gestionnaires de mots de passe à associer le bon compte. */}
        <input type="text" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
        <PasswordInput
          label="Mot de passe actuel"
          autoComplete="current-password"
          required
          error={formState.errors.current_password?.message}
          {...register('current_password')}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <PasswordInput
            label="Nouveau mot de passe"
            autoComplete="new-password"
            required
            showStrength
            strengthValue={strength}
            error={formState.errors.new_password?.message}
            {...register('new_password')}
          />
          <PasswordInput
            label="Confirmation"
            autoComplete="new-password"
            required
            error={formState.errors.new_password_confirm?.message}
            {...register('new_password_confirm')}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="plain" size="sm" onClick={() => void navigate('/mot-de-passe-oublie')}>
            Mot de passe oublié ?
          </Button>
          <Button type="submit" loading={formState.isSubmitting}>
            Modifier le mot de passe
          </Button>
        </div>
      </form>
    </Card>
  )
}

type MfaDialog = null | 'setup' | 'disable' | 'regenerate'

const passwordCodeSchema = z.object({
  password: z.string().min(1, 'Le mot de passe est obligatoire.').max(PASSWORD_MAX),
  code: z.string().trim().min(6, 'Code à 6 chiffres ou code de récupération.').max(11),
})

function PasswordAndCodeForm({
  id,
  onSubmit,
}: {
  id: string
  onSubmit: (values: z.infer<typeof passwordCodeSchema>) => Promise<void>
}) {
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState } = useForm<z.infer<typeof passwordCodeSchema>>({
    resolver: zodResolver(passwordCodeSchema),
  })
  const submit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await onSubmit(values)
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['password', 'code']))
    }
  })
  return (
    <form id={id} onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
      {general ? <Alert>{general}</Alert> : null}
      <PasswordInput
        label="Mot de passe"
        autoComplete="current-password"
        required
        error={formState.errors.password?.message}
        {...register('password')}
      />
      <PasswordInput
        label="Code de l’application ou code de récupération"
        autoComplete="one-time-code"
        required
        error={formState.errors.code?.message}
        {...register('code')}
      />
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  )
}

function MfaSection({ status }: { status: MfaStatus }) {
  const queryClient = useQueryClient()
  const { updateUser } = useAuth()
  const { notify } = useToast()
  const [dialog, setDialog] = useState<MfaDialog>(null)
  const [setup, setSetup] = useState<MfaSetup | null>(null)
  const [password, setPassword] = useState('')
  const [pwError, setPwError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [saved, setSaved] = useState(false)

  const refresh = () => queryClient.invalidateQueries({ queryKey: accountKeys.mfa })
  const close = () => {
    setDialog(null)
    setSetup(null)
    setPassword('')
    setPwError(null)
  }

  const startSetup = async () => {
    setBusy(true)
    setPwError(null)
    try {
      setSetup(await api<MfaSetup>('/auth/mfa/setup', { method: 'POST', body: { password } }))
    } catch (error) {
      setPwError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const low = status.enabled && status.recovery_codes_remaining <= 3

  return (
    <>
      <SecurityCard
        icon={
          status.enabled ? (
            <ShieldCheck className="size-5" aria-hidden="true" />
          ) : (
            <ShieldOff className="size-5" aria-hidden="true" />
          )
        }
        title="Double authentification"
        status={status.enabled ? 'Activée' : 'Désactivée'}
        tone={status.enabled ? 'success' : 'warning'}
        description={
          status.enabled
            ? `Activée le ${formatDate(status.enabled_at)}. ${status.recovery_codes_remaining} code(s) de récupération restant(s).`
            : 'Ajoutez un code à usage unique à votre mot de passe pour protéger votre compte.'
        }
        action={
          status.enabled ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDialog('regenerate')}>
                Nouveaux codes
              </Button>
              {status.required_by_role ? null : (
                <Button variant="destructive-plain" size="sm" onClick={() => setDialog('disable')}>
                  Désactiver
                </Button>
              )}
            </div>
          ) : (
            <Button onClick={() => setDialog('setup')}>Activer</Button>
          )
        }
      />
      {low ? (
        <Alert tone="warning" title="Codes de récupération bientôt épuisés">
          Générez de nouveaux codes pour ne pas perdre l’accès à votre compte.
        </Alert>
      ) : null}
      {status.required_by_role ? (
        <p className="text-footnote text-label-3 -mt-2 px-1">
          La double authentification est obligatoire pour votre rôle.
        </p>
      ) : null}

      <Dialog open={dialog === 'setup'} onClose={close} title="Activer la double authentification">
        {setup ? (
          <MfaSetupSteps
            setup={setup}
            onConfirm={async (code) => {
              const result = await api<{ recovery_codes: string[] }>('/auth/mfa/enable', {
                method: 'POST',
                body: { code },
              })
              close()
              setCodes(result.recovery_codes)
              updateUser({ mfa_enabled: true })
              await refresh()
            }}
          />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void startSetup()
            }}
            className="flex flex-col gap-4 pb-4"
          >
            <p className="text-body text-label-2">Confirmez votre mot de passe pour continuer.</p>
            <PasswordInput
              label="Mot de passe"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={pwError ?? undefined}
            />
            <Button type="submit" loading={busy} disabled={!password}>
              Continuer
            </Button>
          </form>
        )}
      </Dialog>

      <Dialog
        open={dialog === 'disable'}
        onClose={close}
        title="Désactiver la double authentification"
        description="Votre compte ne sera plus protégé que par votre mot de passe."
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Annuler
            </Button>
            <Button variant="destructive" type="submit" form="mfa-disable">
              Désactiver
            </Button>
          </>
        }
      >
        <PasswordAndCodeForm
          id="mfa-disable"
          onSubmit={async (values) => {
            await api('/auth/mfa/disable', { method: 'POST', body: values })
            close()
            updateUser({ mfa_enabled: false })
            notify('Double authentification désactivée.')
            await refresh()
          }}
        />
      </Dialog>

      <Dialog
        open={dialog === 'regenerate'}
        onClose={close}
        title="Générer de nouveaux codes"
        description="Les anciens codes de récupération ne fonctionneront plus."
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Annuler
            </Button>
            <Button type="submit" form="mfa-regenerate">
              Générer
            </Button>
          </>
        }
      >
        <PasswordAndCodeForm
          id="mfa-regenerate"
          onSubmit={async (values) => {
            const result = await api<{ recovery_codes: string[] }>('/auth/mfa/recovery/regenerate', {
              method: 'POST',
              body: values,
            })
            close()
            setCodes(result.recovery_codes)
            await refresh()
          }}
        />
      </Dialog>

      <Dialog
        open={codes !== null}
        onClose={() => undefined}
        dismissible={false}
        title="Vos codes de récupération"
        description="Conservez-les en lieu sûr : ils ne seront plus affichés."
        footer={
          <Button
            disabled={!saved}
            onClick={() => {
              setCodes(null)
              setSaved(false)
            }}
          >
            Terminé
          </Button>
        }
      >
        {codes ? (
          <div className="flex flex-col gap-5">
            <RecoveryCodesPanel codes={codes} />
            <Checkbox
              label="J’ai conservé mes codes en lieu sûr."
              checked={saved}
              onChange={(e) => setSaved(e.target.checked)}
            />
          </div>
        ) : null}
      </Dialog>
    </>
  )
}

function LoginHistory() {
  const history = useLoginHistory()
  return (
    <Card>
      <h2 className="text-headline mb-4 font-semibold">Activité de connexion récente</h2>
      {history.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} />
      ) : history.data.length === 0 ? (
        <p className="text-body text-label-2">Aucune activité.</p>
      ) : (
        <ul className="divide-separator divide-y">
          {history.data.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3 py-3">
              {entry.success ? (
                <CheckCircle2 className="text-success mt-0.5 size-5 shrink-0" aria-label="Réussie" />
              ) : (
                <XCircle className="text-danger mt-0.5 size-5 shrink-0" aria-label="Échouée" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-body">{LOGIN_REASONS[entry.reason] ?? entry.reason}</p>
                <p className="text-footnote text-label-3 truncate">
                  {formatDateTime(entry.created_at)} · {entry.ip_address ?? 'IP inconnue'}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function GoogleCard({ profile }: { profile: Profile }) {
  const providers = useProviders()
  const applyProfile = useApplyProfile()
  const { notify } = useToast()
  const [confirming, setConfirming] = useState(false)
  if (!profile.google_linked && !providers.data?.google) return null
  const unlink = async () => {
    try {
      applyProfile(await api<Profile>('/users/me/google', { method: 'DELETE' }))
      notify('Compte Google dissocié.')
      setConfirming(false)
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }
  return (
    <>
      <SecurityCard
        icon={<Link2 className="size-5" aria-hidden="true" />}
        title="Connexion avec Google"
        status={profile.google_linked ? 'Associée' : 'Non associée'}
        tone={profile.google_linked ? 'success' : 'neutral'}
        description={
          profile.google_linked
            ? 'Vous pouvez vous connecter avec votre compte Google. La double authentification reste demandée si elle est active.'
            : 'Choisissez « Continuer avec Google » sur la page de connexion, avec la même adresse email, pour l’associer.'
        }
        action={
          profile.google_linked ? (
            <Button variant="secondary" onClick={() => setConfirming(true)} disabled={!profile.has_password}>
              Dissocier
            </Button>
          ) : null
        }
      />
      <ConfirmDialog
        open={confirming}
        title="Dissocier votre compte Google ?"
        description="Vous vous connecterez ensuite avec votre adresse email et votre mot de passe."
        confirmLabel="Dissocier"
        onConfirm={unlink}
        onClose={() => setConfirming(false)}
      />
    </>
  )
}

export function SecurityPage() {
  const mfa = useMfaStatus()
  const profile = useProfile()
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Sécurité"
        description="Mot de passe, double authentification et activité du compte."
      />
      {mfa.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : mfa.isError ? (
        <ErrorState error={mfa.error} onRetry={() => void mfa.refetch()} />
      ) : (
        <MfaSection status={mfa.data} />
      )}
      {profile.data ? (
        <>
          <GoogleCard profile={profile.data} />
          <ChangePassword hasPassword={profile.data.has_password} email={profile.data.email} />
        </>
      ) : null}
      <LoginHistory />
      <p className="text-footnote text-label-3 flex items-center gap-2 px-1">
        <KeyRound className="size-4" aria-hidden="true" />
        IOLTY ne vous demandera jamais votre mot de passe ou vos codes par email ou téléphone.
      </p>
    </div>
  )
}
