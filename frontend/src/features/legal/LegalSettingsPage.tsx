import { useMutation, useQueryClient } from '@tanstack/react-query'

import { PageHeader, SettingsLink, SettingsRow, SettingsSection } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { Link } from 'react-router'

import { version as appVersion } from '../../../package.json'
import { SOURCE_LABELS } from './labels'
import { legalKeys, useAcceptances, usePrivacyPreferences } from './queries'
import type { PrivacyPreference } from './types'

const PURPOSES: Record<string, { label: string; description: string }> = {
  AI_MODEL_IMPROVEMENT: {
    label: 'Améliorer les modèles d’estimation',
    description:
      'Avec votre accord, les prochains entraînements utiliseront les caractéristiques, le devis accepté et la durée de vos chantiers clôturés, sans votre nom ni vos coordonnées. Le retrait exclut ces projets des entraînements futurs. Votre dossier et les modèles déjà entraînés restent inchangés.',
  },
}

function PrivacySection() {
  const preferences = usePrivacyPreferences()
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const update = useMutation({
    mutationFn: (body: { purpose: string; is_granted: boolean }) =>
      api<PrivacyPreference[]>('/users/me/privacy/preferences', { method: 'PATCH', body }),
    onSuccess: (data, { is_granted }) => {
      queryClient.setQueryData(legalKeys.preferences, data)
      notify(is_granted ? 'Accord enregistré.' : 'Accord retiré.')
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  })
  if (preferences.isPending) return <Skeleton className="h-28 w-full" />
  if (preferences.isError)
    return <ErrorState error={preferences.error} onRetry={() => void preferences.refetch()} />
  return (
    <SettingsSection
      title="Préférences de confidentialité"
      footer="Ce choix est indépendant des conditions d’utilisation. Refuser ou retirer votre accord ne limite aucune fonction."
    >
      {preferences.data.map((p) => (
        <SettingsRow key={p.purpose}>
          <Switch
            label={PURPOSES[p.purpose]?.label ?? p.purpose}
            description={PURPOSES[p.purpose]?.description}
            checked={p.is_granted}
            disabled={update.isPending || (!p.is_granted && !p.can_grant)}
            onChange={(is_granted) => update.mutate({ purpose: p.purpose, is_granted })}
          />
          {!p.can_grant && !p.is_granted ? (
            <p className="text-footnote text-label-2 mt-2">
              Disponible après la publication de la politique de confidentialité.
            </p>
          ) : null}
          {p.history.length ? (
            <details className="text-footnote text-label-2 mt-2">
              <summary className="flex min-h-8 cursor-pointer items-center max-md:min-h-11">
                Historique de mes choix
              </summary>
              <ul className="mt-1 flex flex-col gap-1">
                {p.history.map((h) => (
                  <li key={h.decided_at}>
                    {h.is_granted ? 'Accord donné' : 'Accord retiré'} le {formatDateTime(h.decided_at)}
                    {h.notice_version ? ` (politique de confidentialité ${h.notice_version})` : ''}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </SettingsRow>
      ))}
    </SettingsSection>
  )
}

function AcceptancesSection() {
  const acceptances = useAcceptances()
  if (acceptances.isPending) return <Skeleton className="h-24 w-full" />
  if (acceptances.isError)
    return <ErrorState error={acceptances.error} onRetry={() => void acceptances.refetch()} />
  return (
    <SettingsSection title="Historique des acceptations">
      {acceptances.data.length === 0 ? (
        <SettingsRow>
          <p className="text-body text-label-2">Aucune acceptation enregistrée.</p>
        </SettingsRow>
      ) : (
        acceptances.data.map((a) => (
          <SettingsRow key={a.id}>
            <Link
              to={`/legal/${a.code}/versions/${a.version}`}
              className="text-body text-accent font-medium hover:underline"
            >
              {a.title}, version {a.version}
            </Link>
            <p className="text-footnote text-label-2 mt-0.5">
              {formatDateTime(a.accepted_at)}
              {' · '}
              {SOURCE_LABELS[a.acceptance_source] ?? a.acceptance_source}
            </p>
          </SettingsRow>
        ))
      )}
    </SettingsSection>
  )
}

export function LegalSettingsPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Informations légales"
        description="Documents d’IOLTY, vos acceptations et vos choix de confidentialité."
      />
      <SettingsSection title="Documents">
        <SettingsLink to="/legal/terms" label="Conditions générales d’utilisation" />
        <SettingsLink to="/legal/privacy" label="Politique de confidentialité" />
        <SettingsLink to="/legal/notice" label="Mentions légales" />
        <SettingsLink to="/legal/licenses" label="Licences des logiciels tiers" />
      </SettingsSection>
      <PrivacySection />
      <AcceptancesSection />
      <SettingsSection title="À propos">
        <SettingsLink to="/contact" label="Contact et assistance" />
        <SettingsRow className="text-body flex justify-between gap-4">
          <span>Version de l’application</span>
          <span className="text-label-2 tabular-nums">{appVersion}</span>
        </SettingsRow>
      </SettingsSection>
    </div>
  )
}
