import { Bell } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/Button'
import { Pagination } from '@/components/ui/Pagination'
import { PageHeader, SettingsSection } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { Switch } from '@/components/ui/Switch'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'

import { NotificationItem } from './NotificationItem'
import { PAGE_SIZE, useMarkRead, useNotifications } from './queries'

/** Toutes les notifications de l'utilisateur, conservées 90 jours. */
export function InboxPage() {
  const { notify } = useToast()
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [wanted, setPage] = useState(1)
  const list = useNotifications(wanted, PAGE_SIZE, unreadOnly)
  const markRead = useMarkRead()
  const lastPage = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE))
  // Tout lire depuis la page 2 des non lues la vide : revenir à la dernière page existante.
  if (list.data && wanted > lastPage) setPage(lastPage)

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Notifications"
        description={
          <>
            Conservées 90 jours. Les emails se règlent dans{' '}
            <Link to="/compte/notifications" className="text-accent font-semibold hover:underline">
              vos préférences
            </Link>
            .
          </>
        }
        actions={
          <Button
            variant="secondary"
            disabled={!list.data?.unread}
            loading={markRead.isPending}
            onClick={() =>
              markRead.mutate(undefined, { onError: (error) => notify(errorMessage(error), 'error') })
            }
          >
            Tout marquer comme lu
          </Button>
        }
      />
      <Switch
        label="Non lues seulement"
        checked={unreadOnly}
        onChange={(checked) => {
          setUnreadOnly(checked)
          setPage(1)
        }}
      />
      {list.isPending ? (
        <Skeleton className="h-60 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <>
          <SettingsSection>
            {list.data.items.length ? (
              <ul className="divide-separator divide-y">
                {list.data.items.map((item) => (
                  <li key={item.id}>
                    <NotificationItem item={item} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<Bell className="size-6" aria-hidden="true" />}
                title={unreadOnly ? 'Tout est lu' : 'Aucune notification'}
                description={
                  unreadOnly
                    ? undefined
                    : 'Les nouvelles de vos demandes, devis et projets s’afficheront ici.'
                }
              />
            )}
          </SettingsSection>
          {list.data.total > PAGE_SIZE ? (
            <Pagination page={wanted} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={setPage} />
          ) : null}
        </>
      )}
    </div>
  )
}
