import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Select } from '@/components/ui/Select'
import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { applyApiErrors } from '@/lib/forms'
import type { Profile } from '@/lib/types'
import {
  clientProfileSchema,
  emailSchema,
  emptyToNull,
  MADAGASCAR_REGIONS,
  normalizePhone,
  personalInfoSchema,
} from '@/lib/validation'

import { AvatarEditor } from './AvatarEditor'
import { useProfile, useUpdateProfile } from './queries'

const formSchema = personalInfoSchema.extend({ client: clientProfileSchema.optional() })
type FormValues = z.input<typeof formSchema>
const REGION_OPTIONS = MADAGASCAR_REGIONS.map((r) => ({ value: r, label: r }))

function toForm(p: Profile): FormValues {
  const c = p.client_profile
  return {
    first_name: p.first_name,
    last_name: p.last_name,
    phone: p.phone ?? '',
    client: c
      ? {
          address: c.address ?? '',
          city: c.city ?? '',
          region: (c.region ?? '') as '',
          postal_code: c.postal_code ?? '',
        }
      : undefined,
  }
}

function InfoForm({ profile }: { profile: Profile }) {
  const update = useUpdateProfile()
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const isClient = profile.client_profile !== null
  const { register, handleSubmit, reset, setError, formState } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: toForm(profile),
  })
  const { errors, isDirty, isSubmitting } = formState

  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    const parsed = formSchema.parse(values)
    try {
      const saved = await update.mutateAsync({
        first_name: parsed.first_name,
        last_name: parsed.last_name,
        phone: normalizePhone(parsed.phone) ?? '',
        ...(isClient && parsed.client ? { client_profile: emptyToNull(parsed.client) } : {}),
      })
      reset(toForm(saved))
      notify('Informations enregistrées.')
    } catch (error) {
      const known = [
        'first_name',
        'last_name',
        'phone',
        'client.address',
        'client.city',
        'client.region',
        'client.postal_code',
      ]
      setGeneral(applyApiErrors(error, setError, known, (f) => f.replace(/^client_profile\./, 'client.')))
    }
  })

  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-6">
      {general ? <Alert>{general}</Alert> : null}
      <div className="grid gap-5 sm:grid-cols-2">
        <Input
          label="Prénom"
          autoComplete="given-name"
          required
          error={errors.first_name?.message}
          {...register('first_name')}
        />
        <Input
          label="Nom"
          autoComplete="family-name"
          required
          error={errors.last_name?.message}
          {...register('last_name')}
        />
        <Input
          label="Téléphone"
          type="tel"
          autoComplete="tel"
          placeholder="034 12 345 67"
          error={errors.phone?.message}
          {...register('phone')}
        />
      </div>
      {isClient ? (
        <fieldset className="grid gap-5 sm:grid-cols-2">
          <legend className="text-headline mb-4 font-semibold">Adresse</legend>
          <Input
            label="Adresse"
            autoComplete="street-address"
            className="sm:col-span-2"
            error={errors.client?.address?.message}
            {...register('client.address')}
          />
          <Input
            label="Ville"
            autoComplete="address-level2"
            error={errors.client?.city?.message}
            {...register('client.city')}
          />
          <Select
            label="Région"
            placeholder="Choisir…"
            options={REGION_OPTIONS}
            error={errors.client?.region?.message}
            {...register('client.region')}
          />
          <Input
            label="Code postal"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={3}
            error={errors.client?.postal_code?.message}
            {...register('client.postal_code')}
          />
        </fieldset>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          variant="secondary"
          disabled={!isDirty || isSubmitting}
          onClick={() => reset(toForm(profile))}
        >
          Annuler
        </Button>
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          Enregistrer
        </Button>
      </div>
    </form>
  )
}

const emailChangeSchema = z.object({
  new_email: emailSchema,
  password: z.string().min(1, 'Le mot de passe est obligatoire.'),
})

function EmailChange({ profile }: { profile: Profile }) {
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState<string | null>(null)
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, reset, setError, formState } = useForm<z.input<typeof emailChangeSchema>>({
    resolver: zodResolver(emailChangeSchema),
  })
  const close = () => {
    setOpen(false)
    setGeneral(null)
    reset()
  }
  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    const body = emailChangeSchema.parse(values)
    try {
      await api('/users/me/email-change', { method: 'POST', body })
      setSent(body.new_email)
      close()
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['new_email', 'password']))
    }
  })
  return (
    <Card>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-headline font-semibold">Adresse email</h2>
          <p className="text-body text-label-2">{profile.email}</p>
        </div>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Modifier
        </Button>
      </div>
      {sent ? (
        <div className="mt-4">
          <Alert tone="info">
            Un lien de confirmation a été envoyé à {sent}. L’adresse actuelle reste active jusqu’à la
            confirmation.
          </Alert>
        </div>
      ) : null}
      <Dialog
        open={open}
        onClose={close}
        title="Modifier l’adresse email"
        description="Un lien de confirmation sera envoyé à la nouvelle adresse."
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Annuler
            </Button>
            <Button type="submit" form="email-change" loading={formState.isSubmitting}>
              Envoyer le lien
            </Button>
          </>
        }
      >
        <form id="email-change" onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-4">
          {general ? <Alert>{general}</Alert> : null}
          <Input
            label="Nouvelle adresse"
            type="email"
            autoComplete="email"
            required
            error={formState.errors.new_email?.message}
            {...register('new_email')}
          />
          <PasswordInput
            label="Mot de passe actuel"
            autoComplete="current-password"
            required
            error={formState.errors.password?.message}
            {...register('password')}
          />
        </form>
      </Dialog>
    </Card>
  )
}

export function PersonalInfoPage() {
  const profile = useProfile()
  if (profile.isPending) return <PageSkeleton />
  if (profile.isError) return <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader title="Informations personnelles" />
      <Card>
        <AvatarEditor profile={profile.data} />
      </Card>
      <EmailChange profile={profile.data} />
      <Card>
        <InfoForm profile={profile.data} />
      </Card>
    </div>
  )
}
