import { zodResolver } from '@hookform/resolvers/zod'
import { HardHat, House, MailCheck } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router'

import { AccessLayout, AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { useLegalDocument } from '@/features/legal/queries'
import { TermsField } from '@/features/legal/TermsField'
import { api, ApiError } from '@/lib/api'
import { applyApiErrors } from '@/lib/forms'
import { MADAGASCAR_REGIONS, normalizePhone, registerSchemaFor, type RegisterInput } from '@/lib/validation'

import { googleMessage } from './google'
import { GoogleButton } from './GoogleSignIn'

const FIELDS = [
  'email',
  'first_name',
  'last_name',
  'phone',
  'password',
  'password_confirm',
  'accept_terms',
  'engineer_profile',
] as const

export function RegisterPage() {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [general, setGeneral] = useState<string | null>(null)
  const terms = useLegalDocument('terms')
  const schema = registerSchemaFor(terms.data !== null)
  const {
    register,
    handleSubmit,
    control,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(schema),
    defaultValues: { accept_terms: false, phone: '', account_type: 'CLIENT' },
    mode: 'onTouched',
    shouldUnregister: true,
  })

  const strength = useWatch({ control, name: 'password' })
  const accountType = useWatch({ control, name: 'account_type' })
  const termsAccepted = useWatch({ control, name: 'accept_terms' })
  const [params] = useSearchParams()
  const [termsMissing, setTermsMissing] = useState(false)
  const googleNotice = googleMessage(params.get('google'))

  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    const parsed = schema.parse(values)
    try {
      const { account_type, engineer_profile, ...common } = parsed
      await api('/auth/register', {
        method: 'POST',
        auth: false,
        body: {
          ...common,
          phone: normalizePhone(parsed.phone),
          terms_version_id: terms.data?.id ?? null,
          ...(account_type === 'ENGINEER' ? { account_type, engineer_profile } : {}),
        },
      })
      setSentTo(parsed.email)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'terms_outdated') {
        // Nouvelle version publiée pendant la saisie : elle doit être lue puis acceptée.
        setValue('accept_terms', false)
        await terms.refetch()
      }
      setGeneral(applyApiErrors(error, setError, FIELDS))
    }
  })

  if (sentTo) {
    return (
      <AuthLayout
        title="Vérifiez votre boîte de réception"
        icon={
          <StatusIcon tone="success">
            <MailCheck className="size-7" aria-hidden="true" />
          </StatusIcon>
        }
        subtitle={
          <>
            Si l’adresse <strong>{sentTo}</strong> peut être utilisée, un lien de confirmation vient de lui
            être envoyé. Il est valable 24 heures.
          </>
        }
        footer={
          <Link to="/connexion" className="text-accent font-semibold hover:underline">
            Retour à la connexion
          </Link>
        }
      >
        <p className="text-footnote text-label-3 text-center">
          Pensez à vérifier vos courriers indésirables.
        </p>
      </AuthLayout>
    )
  }

  return (
    <AccessLayout
      title="Créer un compte"
      signup
      subtitle={
        accountType === 'ENGINEER'
          ? 'Votre profil sera examiné avant l’accès aux missions.'
          : 'Suivez votre projet de construction avec votre ingénieur.'
      }
      switchAccount={
        <>
          <span className="hidden sm:inline">Déjà inscrit ?</span>
          <Link to="/connexion" className="text-accent font-semibold hover:underline">
            Se connecter
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {general ? <Alert>{general}</Alert> : null}
        {googleNotice ? <Alert tone="warning">{googleNotice}</Alert> : null}
        <fieldset>
          <legend className="sr-only">Type de compte</legend>
          <div className="bg-fill grid grid-cols-2 gap-1 rounded-2xl p-1">
            {(
              [
                ['CLIENT', 'Client', House],
                ['ENGINEER', 'Ingénieur', HardHat],
              ] as const
            ).map(([value, label, Icon]) => (
              <label
                key={value}
                className="text-label-2 has-checked:bg-surface has-checked:text-accent has-checked:shadow-card has-focus-visible:ring-accent relative flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors has-focus-visible:ring-2"
              >
                <Icon className="size-5" aria-hidden="true" />
                {label}
                <input
                  type="radio"
                  value={value}
                  {...register('account_type')}
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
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
            label="Adresse email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            error={errors.email?.message}
            {...register('email')}
          />
          <Input
            label="Téléphone"
            type="tel"
            autoComplete="tel"
            placeholder="034 12 345 67"
            hint={accountType === 'ENGINEER' ? undefined : 'Facultatif'}
            required={accountType === 'ENGINEER'}
            error={errors.phone?.message}
            {...register('phone')}
          />
        </div>
        {accountType === 'ENGINEER' ? (
          <div className="bg-fill grid gap-4 rounded-2xl p-4 sm:grid-cols-2 sm:p-5">
            <h2 className="text-headline font-semibold sm:col-span-2">Profil professionnel</h2>
            <Input
              label="Qualification ou diplôme"
              required
              error={errors.engineer_profile?.qualification?.message}
              {...register('engineer_profile.qualification')}
            />
            <Input
              label="Spécialité"
              required
              error={errors.engineer_profile?.specialization?.message}
              {...register('engineer_profile.specialization')}
            />
            <Input
              label="Années d’expérience"
              type="number"
              min={0}
              max={60}
              required
              error={errors.engineer_profile?.years_experience?.message}
              {...register('engineer_profile.years_experience', { valueAsNumber: true })}
            />
            <Select
              label="Région d’intervention"
              placeholder="Choisissez une région"
              required
              options={MADAGASCAR_REGIONS.map((region) => ({ value: region, label: region }))}
              error={errors.engineer_profile?.intervention_region?.message}
              {...register('engineer_profile.intervention_region')}
            />
            <Input
              label="Numéro professionnel"
              className="sm:col-span-2"
              hint="Facultatif"
              error={errors.engineer_profile?.registration_number?.message}
              {...register('engineer_profile.registration_number')}
            />
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <PasswordInput
            label="Mot de passe"
            autoComplete="new-password"
            required
            showStrength
            strengthValue={strength}
            hint="12 caractères minimum, avec majuscule, minuscule et chiffre."
            error={errors.password?.message}
            {...register('password')}
          />
          <PasswordInput
            label="Confirmation du mot de passe"
            autoComplete="new-password"
            required
            error={errors.password_confirm?.message}
            {...register('password_confirm')}
          />
        </div>
        <TermsField terms={terms} error={errors.accept_terms?.message} {...register('accept_terms')} />
        <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
          Créer mon compte
        </Button>
        {accountType === 'CLIENT' ? (
          <GoogleButton
            requireTerms
            acceptTerms={termsAccepted || terms.data === null}
            termsVersionId={terms.data?.id}
            onTermsMissing={() => setTermsMissing(true)}
          />
        ) : null}
        {accountType === 'CLIENT' && termsMissing && !termsAccepted ? (
          <Alert tone="warning">
            Acceptez d’abord les conditions d’utilisation pour créer votre compte avec Google.
          </Alert>
        ) : null}
      </form>
    </AccessLayout>
  )
}
