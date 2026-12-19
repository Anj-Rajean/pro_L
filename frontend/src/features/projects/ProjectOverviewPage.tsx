import { Link } from 'react-router'

import { HouseIllustration, specOf } from '@/components/house-illustration'
import { Avatar } from '@/components/ui/Avatar'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { formatDate, formatRelative, today as todayIso } from '@/lib/format'

import { milestonesOf } from '../business/journey'
import { formatAr, formatPercent } from '../business/labels'
import { usePhotos } from '../business/queries'
import { ProgressBar } from '../business/StatusBadge'
import { ProtectedImage } from './ProtectedImage'
import { StageTimeline } from './StageTimeline'
import { useProjectContext } from './useProjectContext'

const more = 'text-accent text-body inline-flex items-center font-semibold hover:underline max-md:min-h-11'

export function ProjectOverviewPage() {
  const project = useProjectContext()
  const photos = usePhotos(project.id)
  const milestones = milestonesOf(project, todayIso()).slice(0, 4)
  const latest = [...(photos.data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6)
  const base = `/projets/${project.id}`
  const { engineer } = project
  return (
    <div className="flex flex-col gap-8">
      <MetricGrid label="Chiffres clés du projet">
        <MetricCard
          label="Budget du devis"
          value={formatAr(project.budget)}
          to={`/devis/${project.quote_id}`}
        />
        <MetricCard
          label={project.actual_start_date ? 'Début des travaux' : 'Début prévu'}
          value={formatDate(project.actual_start_date ?? project.start_date)}
        />
        <MetricCard
          label={project.actual_end_date ? 'Fin réelle' : 'Fin prévue'}
          value={formatDate(project.actual_end_date ?? project.planned_end_date)}
        />
        <MetricCard
          label="Tâches en retard"
          value={project.late_tasks}
          danger={project.late_tasks > 0}
          to={`${base}/planning`}
        />
        <MetricCard
          label="Tâches terminées"
          value={
            project.tasks.filter((t) => !t.archive_reason && !t.has_children && t.status === 'terminee')
              .length
          }
          to={base + '/planning'}
        />
        {project.can_manage && (
          <MetricCard label="Affectations" value={project.labor?.length ?? 0} to={base + '/ouvriers'} />
        )}
        <MetricCard
          label="Réserves à vérifier"
          value={project.handover?.reserves.filter((r) => r.status !== 'verified').length ?? '—'}
          to={base + '/reception'}
        />
      </MetricGrid>
      {project.warnings.length ? (
        <Alert tone="warning" title="Points d’attention">
          <ul className="list-disc pl-5">
            {project.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <div className="grid items-start gap-8 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-8 lg:col-span-2">
          <SettingsSection padded title="Avancement">
            <div className="flex flex-col gap-6">
              <div className="flex items-center gap-3">
                <ProgressBar value={project.progress} label="Avancement global du projet" />
                <span className="text-title3 shrink-0 font-semibold tabular-nums">
                  {project.progress_available === false ? 'À planifier' : formatPercent(project.progress)}
                </span>
              </div>
              {project.stages.length ? (
                <StageTimeline project={project} />
              ) : (
                <p className="text-body text-label-2">Le planning n’est pas encore établi.</p>
              )}
              <Link to={`${base}/planning`} className={more}>
                Voir le planning complet
              </Link>
            </div>
          </SettingsSection>
          <SettingsSection padded title="Dernières photos">
            {photos.isError ? (
              <p className="text-body text-label-2">Les photos n’ont pas pu être chargées.</p>
            ) : latest.length ? (
              <div className="flex flex-col gap-4">
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {latest.map((photo) => (
                    <li key={photo.id} className="rounded-control overflow-hidden">
                      <ProtectedImage
                        projectId={project.id}
                        photoId={photo.id}
                        alt={photo.caption ?? `Photo du chantier, ${formatDate(photo.created_at)}`}
                      />
                    </li>
                  ))}
                </ul>
                <Link to={`${base}/photos`} className={more}>
                  Voir toutes les photos
                </Link>
              </div>
            ) : (
              <p className="text-body text-label-2">
                {photos.isPending ? 'Chargement des photos…' : 'Aucune photo pour le moment.'}
              </p>
            )}
          </SettingsSection>
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          <SettingsSection padded title="La maison">
            <HouseIllustration {...specOf(project)} size="large" note className="h-64" />
          </SettingsSection>
          <SettingsSection title="Prochains jalons">
            {milestones.length ? (
              <ul className="divide-separator divide-y">
                {milestones.map((m) => (
                  <li key={m.id} className="px-4 py-3 sm:px-5">
                    <span className="text-body block font-semibold break-words">{m.name}</span>
                    <span className="text-footnote text-label-2">{formatDate(m.start_date)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body text-label-2 p-4 sm:px-5">Aucun jalon à venir.</p>
            )}
          </SettingsSection>
          <SettingsSection padded title="Ingénieur responsable">
            <div className="flex items-center gap-3">
              <Avatar firstName={engineer.first_name} lastName={engineer.last_name} />
              <div className="min-w-0">
                <p className="text-body font-semibold">
                  {engineer.first_name} {engineer.last_name}
                </p>
                <a
                  href={`mailto:${engineer.email}`}
                  className="text-accent text-footnote break-all hover:underline"
                >
                  {engineer.email}
                </a>
              </div>
            </div>
          </SettingsSection>
          <SettingsSection padded title="Dossier">
            <ul className="flex flex-col gap-2">
              <li>
                <Link to={`/demandes/${project.request_id}`} className={more}>
                  Demande d’origine
                </Link>
              </li>
              <li>
                <Link to={`/devis/${project.quote_id}`} className={more}>
                  Devis accepté
                </Link>
              </li>
              <li className="text-footnote text-label-2">
                Dernière mise à jour {formatRelative(project.last_activity_at)}
              </li>
            </ul>
          </SettingsSection>
        </div>
      </div>
    </div>
  )
}
