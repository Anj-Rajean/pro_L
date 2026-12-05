import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Laptop, Smartphone, Tablet } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageHeader, SettingsSection } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'
import { formatDateTime, formatRelative } from '@/lib/format'
import type { SessionInfo } from '@/lib/types'

import { accountKeys, useSessions } from './queries'

function DeviceIcon({ device }: { device: string | null }) {
  const d = (device ?? '').toLowerCase()
  const Icon = /mobile|phone|iphone|android/.test(d) ? Smartphone : /tablet|ipad/.test(d) ? Tablet : Laptop
  return <Icon className="text-label-2 size-6" aria-hidden="true" />
}

export function DevicesPage() {
  const sessions = useSessions()
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const { logoutEverywhere } = useAuth()
  const navigate = useNavigate()
  const [target, setTarget] = useState<SessionInfo | 'others' | 'all' | null>(null)

  const revoke = useMutation({
    mutationFn: async (which: SessionInfo | 'others') => {
      if (which === 'others') await api('/users/me/sessions/others', { method: 'DELETE' })
      else await api(`/users/me/sessions/${which.id}`, { method: 'DELETE' })
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountKeys.sessions }),
  })

  const confirm = async () => {
    if (!target) return
    try {
      if (target === 'all') {
        await logoutEverywhere()
        await navigate('/connexion', {
          replace: true,
          state: { notice: 'Vous avez été déconnecté(e) de tous vos appareils.' },
        })
        return
      }
      await revoke.mutateAsync(target)
      notify(target === 'others' ? 'Les autres sessions ont été fermées.' : 'Session fermée.')
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
    setTarget(null)
  }

  const others = sessions.data?.filter((s) => !s.current) ?? []

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Appareils et sessions"
        description="Fermez toute session que vous ne reconnaissez pas, puis changez votre mot de passe."
      />
      {sessions.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : sessions.isError ? (
        <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : (
        <SettingsSection footer="Une session inactive pendant 72 heures est fermée automatiquement.">
          <ul>
            {sessions.data.map((session) => (
              <li
                key={session.id}
                className="border-separator flex items-center gap-4 border-b px-4 py-4 last:border-0 sm:px-5"
              >
                <DeviceIcon device={session.device} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-body truncate font-semibold">
                      {session.browser ?? 'Navigateur inconnu'} · {session.device ?? 'Appareil inconnu'}
                    </p>
                    {session.current ? <Badge tone="success">Cet appareil</Badge> : null}
                  </div>
                  <p className="text-footnote text-label-3 truncate">
                    {session.ip_address ?? 'IP inconnue'} · active {formatRelative(session.last_activity_at)}{' '}
                    · ouverte le {formatDateTime(session.created_at)}
                  </p>
                </div>
                {session.current ? null : (
                  <Button
                    variant="destructive-plain"
                    size="sm"
                    onClick={() => setTarget(session)}
                    aria-label={`Fermer la session ${session.browser ?? ''} ${session.device ?? ''}`}
                  >
                    Fermer
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </SettingsSection>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" disabled={others.length === 0} onClick={() => setTarget('others')}>
          Fermer les autres sessions
        </Button>
        <Button variant="destructive" onClick={() => setTarget('all')}>
          Se déconnecter partout
        </Button>
      </div>
      <ConfirmDialog
        open={target !== null}
        onClose={() => setTarget(null)}
        onConfirm={confirm}
        destructive
        title={
          target === 'all'
            ? 'Se déconnecter partout ?'
            : target === 'others'
              ? 'Fermer les autres sessions ?'
              : 'Fermer cette session ?'
        }
        description={
          target === 'all'
            ? 'Toutes vos sessions, y compris celle-ci, seront fermées.'
            : target === 'others'
              ? `${others.length} session(s) seront fermées. Cet appareil reste connecté.`
              : 'L’appareil concerné devra se reconnecter.'
        }
        confirmLabel={target === 'all' ? 'Tout déconnecter' : 'Fermer'}
      />
    </div>
  )
}
