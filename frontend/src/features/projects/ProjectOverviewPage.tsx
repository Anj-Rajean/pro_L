import { Link } from 'react-router'

import { RecordHouse } from '../architecture/RecordHouse'
import { Figures, type Figure } from '@/components/ui/Figures'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { formatDate, formatRelative, today as todayIso } from '@/lib/format'

import { contractGap, milestonesOf } from '../business/journey'
import { formatAr, formatPercent } from '../business/labels'
import { usePhotos } from '../business/queries'
import { ProgressBar } from '../business/StatusBadge'
import { ProtectedImage } from './ProtectedImage'
import { StageTimeline } from './StageTimeline'
import { useProjectContext } from './useProjectContext'

const more = 'text-accent text-footnote inline-flex items-center font-medium hover:underline max-md:min-h-11'

export function ProjectOverviewPage() {
  const project = useProjectContext()
  const photos = usePhotos(project.id)
  const milestones = milestonesOf(project, todayIso()).slice(0, 4)
  const latest = [...(photos.data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6)
  const base = `/projets/${project.id}`
  const gap = contractGap(project)
  const units = project.tasks.filter((t) => !t.archive_reason && !t.has_children)
  const end = project.actual_end_date ?? project.planned_end_date
  // Un compteur à zéro n'apprend rien : seuls les chiffres utiles s'affichent.
  const counters = [
    {
      label: 'Échéances dépassées',
      value: project.late_tasks,
      danger: true,
      to: `${base}/planning?retard=1`,
    },
    {
      label: 'Tâches terminées',
      value: units.filter((t) => t.status === 'terminee').length,
      to: `${base}/planning?statut=terminee`,
    },
    {
      label: 'Tâches bloquées',
      value: project.can_manage ? units.filter((t) => t.status === 'bloquee').length : 0,
      to: `${base}/planning?statut=bloquee`,
    },
    {
      label: 'Réserves à vérifier',
      value: project.handover?.reserves.filter((r) => r.status !== 'verified').length ?? 0,
      to: `${base}/reception`,
    },
  ].filter((c) => c.value > 0)
  const figures: Figure[] = [
    { label: 'Budget du devis', value: formatAr(project.budget), to: `/devis/${project.quote_id}` },
    {
      label: project.actual_start_date ? 'Début des travaux' : 'Début prévu',
      value: formatDate(project.actual_start_date ?? project.start_date),
    },
  ]
  if (end)
    figures.push({
      label: project.actual_end_date ? 'Fin réelle' : 'Fin prévisionnelle',
      value: formatDate(end),
    })
  if (project.contract_end_date)
    figures.push({
      label: 'Échéance contractuelle',
      value: formatDate(project.contract_end_date),
      detail: gap,
      danger: (project.contract_gap_days ?? 0) > 0,
    })
  return (
    <div className="flex flex-col gap-12">
      <Figures label="Chiffres clés du projet" items={[...figures, ...counters]} />
      {project.warnings.length ? (
        <Alert tone="warning" title="Points d’attention">
          <ul className="list-disc pl-5">
            {project.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <div className="grid items-start gap-12 lg:grid-cols-[minmax(0,1.65fr)_minmax(18rem,1fr)] lg:gap-16">
        <div className="flex min-w-0 flex-col gap-12">
          <SettingsSection flat padded title="Avancement">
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
          </SettingsSection>
          {(photos.isError || latest.length > 0) && (
            <SettingsSection flat padded title="Dernières photos">
              {photos.isError ? (
                <p className="text-body text-label-2">Les photos ne se chargent pas.</p>
              ) : (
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
              )}
            </SettingsSection>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-12">
          <SettingsSection flat padded title="La maison">
            <RecordHouse record={project} />
          </SettingsSection>
          {milestones.length > 0 && (
            <SettingsSection flat padded title="Prochains jalons">
              <ul className="divide-separator divide-y">
                {milestones.map((m) => (
                  <li key={m.id} className="py-3 first:pt-0 last:pb-0">
                    <span className="text-body block font-semibold break-words">{m.name}</span>
                    <span className="text-footnote text-label-2">{formatDate(m.start_date)}</span>
                  </li>
                ))}
              </ul>
            </SettingsSection>
          )}
          <SettingsSection flat padded title="Dossier">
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
