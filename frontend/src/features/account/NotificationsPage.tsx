import { useMutation, useQueryClient } from '@tanstack/react-query'

import { PageHeader, SettingsRow, SettingsSection } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'
import type { NotificationPreferences } from '@/lib/types'

import { accountKeys, useNotificationPreferences } from './queries'

type Key = Exclude<keyof NotificationPreferences, 'security_alerts'>

interface Item {
  key: Key
  label: string
  description: string
}

const NEWS: Item = {
  key: 'product_news',
  label: 'Nouveautés IOLTY',
  description: 'Nouvelles fonctionnalités, au plus une fois par mois.',
}

/** E-mails réellement envoyés par le serveur, décrits selon le rôle de la personne qui les reçoit. */
const ITEMS_BY_KIND: Record<string, Item[]> = {
  CLIENT: [
    {
      key: 'demand_updates',
      label: 'Suivi de ma demande',
      description: 'Prise en charge par un ingénieur, résultat de l’étude technique, annulation.',
    },
    { key: 'quote_updates', label: 'Devis disponible', description: 'Un nouveau devis vous attend.' },
    {
      key: 'project_updates',
      label: 'Mise à jour du chantier',
      description: 'Avancement des travaux, fin du chantier et clôture du projet.',
    },
    NEWS,
  ],
  ENGINEER: [
    {
      key: 'demand_updates',
      label: 'Nouvelle affectation',
      description: 'Une demande vous est attribuée ou est annulée.',
    },
    {
      key: 'quote_updates',
      label: 'Décision du client sur un devis',
      description: 'Devis accepté, refusé ou révision demandée.',
    },
    {
      key: 'project_updates',
      label: 'Réception des travaux',
      description: 'Le client a validé la réception d’un projet.',
    },
    NEWS,
  ],
}

export function NotificationsPage() {
  const { user } = useAuth()
  // Les administrateurs ne reçoivent pas d'e-mails métier : seules les nouveautés les concernent.
  const items = ITEMS_BY_KIND[user?.role_kind ?? ''] ?? [NEWS]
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
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Notifications"
        description="Choisissez les emails que vous recevez. Les notifications restent toujours visibles dans l’application."
      />
      {prefs.isPending ? (
        <Skeleton className="h-60 w-full" />
      ) : prefs.isError ? (
        <ErrorState error={prefs.error} onRetry={() => void prefs.refetch()} />
      ) : (
        <>
          <SettingsSection title="Activité">
            {items.map((item) => (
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
