import { useMutation, useQueryClient } from '@tanstack/react-query'

import { PageHeader, SettingsRow, SettingsSection } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import type { NotificationPreferences } from '@/lib/types'

import { accountKeys, useNotificationPreferences } from './queries'

type Key = Exclude<keyof NotificationPreferences, 'security_alerts'>

const ITEMS: { key: Key; label: string; description: string; kinds?: string[] }[] = [
  {
    key: 'demand_updates',
    label: 'Demandes de construction',
    description: 'Nouvelle demande, attribution, changement de statut.',
  },
  { key: 'quote_updates', label: 'Devis', description: 'Devis émis, révisé, accepté ou refusé.' },
  { key: 'project_updates', label: 'Suivi de chantier', description: 'Avancement des étapes et des tâches.' },
  {
    key: 'product_news',
    label: 'Nouveautés IOLTY',
    description: 'Nouvelles fonctionnalités, au plus une fois par mois.',
  },
]

export function NotificationsPage() {
  const prefs = useNotificationPreferences()
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const mutation = useMutation({
    mutationFn: (patch: Partial<Record<Key, boolean>>) =>
      api<NotificationPreferences>('/users/me/notification-preferences', { method: 'PATCH', body: patch }),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: accountKeys.notifications })
      const previous = queryClient.getQueryData<NotificationPreferences>(accountKeys.notifications)
      if (previous) queryClient.setQueryData(accountKeys.notifications, { ...previous, ...patch })
      return { previous }
    },
    onError: (error, _patch, context) => {
      if (context?.previous) queryClient.setQueryData(accountKeys.notifications, context.previous)
      notify(errorMessage(error), 'error')
    },
    onSuccess: (data) => queryClient.setQueryData(accountKeys.notifications, data),
  })

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader title="Notifications" description="Choisissez les emails que vous recevez." />
      {prefs.isPending ? (
        <Skeleton className="h-60 w-full" />
      ) : prefs.isError ? (
        <ErrorState error={prefs.error} onRetry={() => void prefs.refetch()} />
      ) : (
        <>
          <SettingsSection title="Activité">
            {ITEMS.map((item) => (
              <SettingsRow key={item.key}>
                <Switch
                  label={item.label}
                  description={item.description}
                  checked={prefs.data[item.key]}
                  onChange={(checked) => mutation.mutate({ [item.key]: checked })}
                />
              </SettingsRow>
            ))}
          </SettingsSection>
          <SettingsSection
            title="Sécurité"
            footer="Les alertes de sécurité (nouvel appareil, changement de mot de passe…) ne peuvent pas être désactivées."
          >
            <SettingsRow>
              <Switch label="Alertes de sécurité" checked disabled onChange={() => undefined} />
            </SettingsRow>
          </SettingsSection>
        </>
      )}
    </div>
  )
}
