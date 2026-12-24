import { AssignmentOptimizer } from './AssignmentOptimizer'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card, PageHeader } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'

interface Settings {
  invitation_hours: number
  automatic_publication: boolean
  proximity: number
  experience: number
  availability: number
  compatibility: number
  ratings: number
  workload: number
}
interface Stats {
  total: number
  by_mode: Record<string, number>
  assignment_rate: number
  invitation_acceptance_rate: number
}
interface Demand {
  id: string
  reference: string
  title: string
  matching_mode: string
  publication_status: string
  status: string
}
const LABELS: Record<string, string> = {
  proximity: 'Proximité',
  experience: 'Expérience',
  availability: 'Disponibilité',
  compatibility: 'Compatibilité technique',
  ratings: 'Évaluations',
  workload: 'Charge de travail',
}

export function MatchingAdminPage() {
  const client = useQueryClient()
  const settings = useQuery({
    queryKey: ['admin', 'matching', 'settings'],
    queryFn: () => api<Settings>('/admin/matching/settings'),
  })
  const stats = useQuery({
    queryKey: ['admin', 'matching', 'statistics'],
    queryFn: () => api<Stats>('/admin/matching/statistics'),
  })
  const reports = useQuery({
    queryKey: ['admin', 'matching', 'reports'],
    queryFn: () => api<{ id: string; request_id: string; reason: string }[]>('/admin/matching/reports'),
  })
  const demands = useQuery({
    queryKey: ['admin', 'matching', 'demands'],
    queryFn: () => api<Demand[]>('/demands?status=soumise'),
  })
  const [draft, setDraft] = useState<Settings | null>(null)
  const action = useMutation({
    mutationFn: ({ path, body, method }: { path: string; body?: unknown; method: 'POST' | 'PUT' }) =>
      api(path, { body, method }),
    onSuccess: async () => {
      await client.invalidateQueries()
    },
  })
  const values = draft ?? settings.data
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Mise en relation et modération"
        description="Superviser les annonces, les recommandations et les vérifications professionnelles."
      />
      <Link to="/admin/verifications-ingenieurs" className="text-accent font-semibold hover:underline">
        Examiner les dossiers d’ingénieurs
      </Link>
      {settings.error || stats.error || demands.error || action.error ? (
        <Alert>{errorMessage(settings.error ?? stats.error ?? demands.error ?? action.error)}</Alert>
      ) : null}
      <AssignmentOptimizer demands={demands.data ?? []} />
      {stats.data ? (
        <Card>
          <h2 className="font-semibold">Activité réelle</h2>
          <p>
            {stats.data.total} demandes · prise en charge : {(stats.data.assignment_rate * 100).toFixed(1)} %
            · acceptation des invitations : {(stats.data.invitation_acceptance_rate * 100).toFixed(1)} %
          </p>
          <p>
            Choix direct : {stats.data.by_mode.direct ?? 0} · Candidatures : {stats.data.by_mode.open ?? 0} ·
            Recherche assistée : {stats.data.by_mode.assisted ?? 0}
          </p>
        </Card>
      ) : null}
      {reports.data?.length ? (
        <Card>
          <h2 className="font-semibold">Annonces signalées</h2>
          {reports.data.map((row) => (
            <div key={row.id}>
              <Link to={`/demandes/${row.request_id}`}>Consulter la demande</Link>
              <p>{row.reason}</p>
              <Button
                disabled={action.isPending}
                onClick={() =>
                  action.mutate({ path: `/demands/${row.request_id}/moderation/reject`, method: 'POST' })
                }
              >
                Retirer l’annonce signalée
              </Button>
            </div>
          ))}
        </Card>
      ) : null}
      {values ? (
        <Card>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              action.mutate({ path: '/admin/matching/settings', method: 'PUT', body: values })
            }}
          >
            <h2 className="font-semibold">Configuration</h2>
            <Input
              label="Validité des invitations (heures)"
              type="number"
              min={1}
              max={720}
              required
              value={values.invitation_hours}
              onChange={(event) => setDraft({ ...values, invitation_hours: Number(event.target.value) })}
            />
            <label>
              <input
                type="checkbox"
                checked={values.automatic_publication}
                onChange={(event) => setDraft({ ...values, automatic_publication: event.target.checked })}
              />{' '}
              Publier automatiquement les annonces conformes
            </label>
            <p>
              La somme des pondérations doit être égale à 1. Un critère absent est exclu du calcul et les
              autres pondérations sont renormalisées.
            </p>
            {Object.entries(LABELS).map(([key, label]) => (
              <Input
                key={key}
                label={label}
                type="number"
                min={0}
                max={1}
                step={0.01}
                required
                value={values[key as keyof Settings] as number}
                onChange={(event) => setDraft({ ...values, [key]: Number(event.target.value) })}
              />
            ))}
            <Button type="submit" loading={action.isPending}>
              Enregistrer la configuration
            </Button>
          </form>
        </Card>
      ) : null}
      <Card>
        <h2 className="font-semibold">Annonces à superviser</h2>
        {demands.data
          ?.filter((row) => row.matching_mode === 'open')
          .map((row) => (
            <div key={row.id} className="my-4">
              <Link to={`/demandes/${row.id}`}>
                {row.reference} · {row.title}
              </Link>
              <p>
                {row.publication_status === 'review'
                  ? 'En attente de modération'
                  : row.publication_status === 'published'
                    ? 'Publiée'
                    : row.publication_status === 'rejected'
                      ? 'Retirée'
                      : 'En cours de sélection'}
              </p>
              <div className="flex gap-2">
                <Button
                  disabled={action.isPending || row.publication_status === 'paused'}
                  onClick={() =>
                    action.mutate({ path: `/demands/${row.id}/moderation/publish`, method: 'POST' })
                  }
                >
                  Publier
                </Button>
                <Button
                  variant="secondary"
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate({ path: `/demands/${row.id}/moderation/reject`, method: 'POST' })
                  }
                >
                  Retirer l’annonce
                </Button>
              </div>
            </div>
          ))}
      </Card>
    </div>
  )
}
