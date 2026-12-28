import { Link } from 'react-router'

import { RecordHouse } from '../architecture/RecordHouse'
import { Avatar } from '@/components/ui/Avatar'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { Alert } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'
import { formatDate, formatRelative, today as todayIso } from '@/lib/format'

import { contractGap, milestonesOf } from '../business/journey'
import { formatAr, formatPercent } from '../business/labels'
import { usePhotos } from '../business/queries'
import { ProgressBar } from '../business/StatusBadge'
import { ProtectedImage } from './ProtectedImage'
import { StageTimeline } from './StageTimeline'
import { useProjectContext } from './useProjectContext'

const more = 'text-accent text-footnote inline-flex items-center font-medium hover:underline max-md:min-h-11'

function OverviewSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="bg-surface border-separator rounded-card min-w-0 border p-5 sm:p-6">
      <h2 className="text-headline mb-4 font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  )
}

function ProjectMetric({
  label,
  value,
  to,
  danger,
}: {
  label: string
  value: ReactNode
  to?: string
  danger?: boolean
}) {
  const content = (
    <>
      <span className="text-footnote text-label-2 wrap-anywhere">{label}</span>
      <span
        className={cn(
          'text-headline sm:text-title3 font-semibold tracking-tight wrap-anywhere tabular-nums',
          danger && 'text-danger',
        )}
      >
        {value}
      </span>
    </>
  )
  const style = 'flex min-w-0 flex-col justify-between gap-1 px-3 py-4 sm:px-5'
  return to ? (
    <Link
      to={to}
      className={cn(
        style,
        'hover:bg-surface-2 hover:text-accent transition-colors focus-visible:-outline-offset-4',
      )}
    >
      {content}
    </Link>
  ) : (
    <div className={style}>{content}</div>
  )
}

export function ProjectOverviewPage() {
  const { user } = useAuth()
  const project = useProjectContext()
  const photos = usePhotos(project.id)
  const milestones = milestonesOf(project, todayIso()).slice(0, 4)
  const latest = [...(photos.data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6)
  const base = `/projets/${project.id}`
  const gap = contractGap(project)
  const { engineer } = project
  return (
    <div className="flex flex-col gap-5">
      <section
        aria-label="Chiffres clés du projet"
        className="bg-surface rounded-card border-separator overflow-hidden border"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4">
          <ProjectMetric
            label="Budget du devis"
            value={formatAr(project.budget)}
            to={`/devis/${project.quote_id}`}
          />
          <ProjectMetric
            label={project.actual_start_date ? 'Début des travaux' : 'Début prévu'}
            value={formatDate(project.actual_start_date ?? project.start_date)}
          />
          <ProjectMetric
            label={project.actual_end_date ? 'Fin réelle' : 'Fin prévisionnelle'}
            value={formatDate(project.actual_end_date ?? project.planned_end_date)}
          />
          <ProjectMetric
            label="Échéance contractuelle"
            value={
              <>
                {formatDate(project.contract_end_date ?? null)}
                {gap && <span className="text-footnote block font-normal">{gap}</span>}
              </>
            }
            danger={(project.contract_gap_days ?? 0) > 0}
          />
        </div>
        <div
          className={cn(
            'border-separator grid border-t',
            project.can_manage ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3',
          )}
        >
          <ProjectMetric
            label="Échéances dépassées"
            value={project.late_tasks}
            danger={project.late_tasks > 0}
            to={`${base}/planning?retard=1`}
          />
          <ProjectMetric
            label="Tâches terminées"
            value={
              project.tasks.filter((t) => !t.archive_reason && !t.has_children && t.status === 'terminee')
                .length
            }
            to={base + '/planning?statut=terminee'}
          />
          {project.can_manage && (
            <ProjectMetric
              label="Tâches bloquées"
              value={
                project.tasks.filter((t) => t.status === 'bloquee' && !t.archive_reason && !t.has_children)
                  .length
              }
              to={base + '/planning?statut=bloquee'}
            />
          )}
          <ProjectMetric
            label="Réserves à vérifier"
            value={project.handover?.reserves.filter((r) => r.status !== 'verified').length ?? '—'}
            to={base + '/reception'}
          />
        </div>
      </section>
      {project.warnings.length ? (
        <Alert tone="warning" title="Points d’attention">
          <ul className="list-disc pl-5">
            {project.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(18rem,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <OverviewSection title="Avancement">
            <div className="flex flex-col gap-6">
              <div className="flex items-center gap-5">
                <span className="text-title1 shrink-0 font-semibold tracking-tight tabular-nums">
                  {project.progress_available === false ? 'À planifier' : formatPercent(project.progress)}
                </span>
                <ProgressBar value={project.progress} label="Avancement global du projet" />
              </div>
              {project.stages.length ? (
                <StageTimeline project={project} />
              ) : (
                <p className="text-body text-label-2">Le planning n’est pas encore fait.</p>
              )}
              <Link to={`${base}/planning`} className={more}>
                Voir le planning complet
              </Link>
            </div>
          </OverviewSection>
          <OverviewSection title="Dernières photos">
            {photos.isError ? (
              <p className="text-body text-label-2">Les photos ne se chargent pas.</p>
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
                {photos.isPending ? 'Chargement des photos…' : 'Aucune photo pour l’instant.'}
              </p>
            )}
          </OverviewSection>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <OverviewSection title="La maison">
            <RecordHouse record={project} />
          </OverviewSection>
          <OverviewSection title="Prochains jalons">
            {milestones.length ? (
              <ul className="divide-separator divide-y">
                {milestones.map((m) => (
                  <li key={m.id} className="py-3 first:pt-0 last:pb-0">
                    <span className="text-body block font-semibold break-words">{m.name}</span>
                    <span className="text-footnote text-label-2">{formatDate(m.start_date)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body text-label-2">Aucun jalon à venir.</p>
            )}
          </OverviewSection>
          {user?.role_kind !== 'ENGINEER' && (
            <OverviewSection title="Ingénieur responsable">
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
            </OverviewSection>
          )}
          <OverviewSection title="Dossier">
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
          </OverviewSection>
        </div>
      </div>
    </div>
  )
}
