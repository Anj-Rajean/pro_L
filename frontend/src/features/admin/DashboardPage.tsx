import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { api } from '@/lib/api'
import type { DailyCount, Statistics } from '@/lib/types'

import { BarChart, HBarList } from './BarChart'
import { adminKeys } from './queries'

const short = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
const long = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
const toBars = (rows: DailyCount[]) =>
  rows.map((r) => {
    const date = new Date(`${r.day}T00:00:00`)
    return { label: short.format(date), fullLabel: long.format(date), value: r.count }
  })

function Stat({ label, value, detail, to }: { label: string; value: string; detail?: string; to?: string }) {
  const body = (
    <>
      <p className="text-footnote text-label-2 font-medium">{label}</p>
      <p className="font-display text-title1 my-2 font-semibold tabular-nums">{value}</p>
      {detail ? <p className="text-footnote text-label-3">{detail}</p> : null}
    </>
  )
  return to ? (
    <Link
      to={to}
      className="rounded-card border-separator bg-surface hover:border-accent/50 border p-5 transition-colors"
    >
      {body}
    </Link>
  ) : (
    <div className="rounded-card border-separator bg-surface border p-5">{body}</div>
  )
}

export function DashboardPage() {
  const stats = useQuery({
    queryKey: adminKeys.stats,
    queryFn: () => api<Statistics>('/admin/users/statistics'),
  })
  if (stats.isPending) return <PageSkeleton />
  if (stats.isError) return <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />
  const s = stats.data
  return (
    <div className="atelier-dashboard flex flex-col gap-6">
      <PageHeader
        eyebrow="Administration"
        title="Tableau de bord"
        description="Vue d’ensemble des comptes et de la sécurité."
      />
      <div className="atelier-metrics grid sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Utilisateurs" value={s.total_users.toLocaleString('fr-FR')} to="/admin/utilisateurs" />
        <Stat
          label="Double authentification"
          value={`${Math.round(s.mfa_rate * 100)} %`}
          detail={`${s.mfa_enabled} compte(s) protégé(s)`}
        />
        <Stat label="Sessions actives" value={String(s.active_sessions)} />
        <Stat
          label="Échecs de connexion (7 j)"
          value={String(s.failed_logins_last_7_days)}
          to="/admin/audit"
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <BarChart
            title="Inscriptions — 30 derniers jours"
            data={toBars(s.registrations_last_30_days)}
            unit="inscription(s)"
          />
        </Card>
        <Card>
          <BarChart
            title="Connexions réussies — 7 derniers jours"
            data={toBars(s.logins_last_7_days)}
            unit="connexion(s)"
          />
        </Card>
        <Card>
          <HBarList title="Par rôle" data={s.by_role} />
        </Card>
        <Card>
          <HBarList title="Par statut" data={s.by_status} />
          {s.pending_invitations > 0 ? (
            <p className="text-footnote text-label-2 mt-4">
              <Link to="/admin/invitations" className="text-accent font-semibold hover:underline">
                {s.pending_invitations} invitation(s) en attente
              </Link>
            </p>
          ) : null}
        </Card>
      </div>
    </div>
  )
}
