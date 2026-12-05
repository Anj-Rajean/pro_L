import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card, PageHeader, SettingsRow, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { applyApiErrors } from '@/lib/forms'
import { formatDateTime } from '@/lib/format'
import type { SecurityPolicy } from '@/lib/types'

import { adminKeys } from './queries'

const int = (min: number, max: number) =>
  z.coerce
    .number({ error: 'Nombre attendu.' })
    .int('Nombre entier attendu.')
    .min(min, `Minimum ${min}.`)
    .max(max, `Maximum ${max}.`)

const schema = z.object({
  password_min_length: int(10, 64),
  lockout_threshold: int(3, 20),
  lockout_minutes: int(1, 1440),
  require_email_verification: z.boolean(),
  notify_new_device: z.boolean(),
})
type Values = z.input<typeof schema>
const FIELDS = Object.keys(schema.shape)

function PolicyForm({ policy }: { policy: SecurityPolicy }) {
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, control, handleSubmit, reset, setError, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: policy,
  })
  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      const saved = await api<SecurityPolicy>('/admin/security-policy', {
        method: 'PATCH',
        body: schema.parse(values),
      })
      queryClient.setQueryData(adminKeys.policy, saved)
      reset(saved)
      notify('Politique de sécurité enregistrée.')
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, FIELDS))
    }
  })
  const e = formState.errors
  return (
    <form onSubmit={(ev) => void onSubmit(ev)} noValidate className="flex flex-col gap-6">
      {general ? <Alert>{general}</Alert> : null}
      <Card>
        <h2 className="text-headline mb-4 font-semibold">Mots de passe et verrouillage</h2>
        <div className="grid gap-5 sm:grid-cols-3">
          <Input
            label="Longueur minimale"
            type="number"
            inputMode="numeric"
            hint="Entre 10 et 64."
            error={e.password_min_length?.message}
            {...register('password_min_length')}
          />
          <Input
            label="Échecs avant blocage"
            type="number"
            inputMode="numeric"
            hint="Entre 3 et 20."
            error={e.lockout_threshold?.message}
            {...register('lockout_threshold')}
          />
          <Input
            label="Durée du blocage (min)"
            type="number"
            inputMode="numeric"
            hint="Entre 1 et 1 440."
            error={e.lockout_minutes?.message}
            {...register('lockout_minutes')}
          />
        </div>
      </Card>
      <SettingsSection title="Comptes">
        <SettingsRow>
          <Controller
            control={control}
            name="require_email_verification"
            render={({ field }) => (
              <Switch
                label="Vérification de l’adresse email"
                description="Obligatoire avant la première connexion d’un client."
                checked={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </SettingsRow>
        <SettingsRow>
          <Controller
            control={control}
            name="notify_new_device"
            render={({ field }) => (
              <Switch
                label="Alerte de nouvel appareil"
                description="Email envoyé lors d’une connexion depuis un appareil inconnu."
                checked={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </SettingsRow>
      </SettingsSection>
      <p className="text-footnote text-label-3 px-1">
        La MFA obligatoire se règle par rôle, dans la page Rôles. Dernière modification :{' '}
        {formatDateTime(policy.updated_at)}.
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" disabled={!formState.isDirty} onClick={() => reset(policy)}>
          Annuler
        </Button>
        <Button type="submit" loading={formState.isSubmitting} disabled={!formState.isDirty}>
          Enregistrer
        </Button>
      </div>
    </form>
  )
}

export function PolicyPage() {
  const policy = useQuery({
    queryKey: adminKeys.policy,
    queryFn: () => api<SecurityPolicy>('/admin/security-policy'),
  })
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader title="Politique de sécurité" />
      {policy.isPending ? (
        <PageSkeleton />
      ) : policy.isError ? (
        <ErrorState error={policy.error} onRetry={() => void policy.refetch()} />
      ) : (
        <PolicyForm policy={policy.data} />
      )}
    </div>
  )
}
