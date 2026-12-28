import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { api } from '@/lib/api'
import { AiNotices } from '../ai/AiResultParts'
import { formatAr, formatNumber } from '../business/labels'

export interface ProjectForecast {
  stages: {
    stage_id: string
    name: string
    sources: string[]
    days: number | null
    planned_days: number | null
    materials: { code: string; name: string; unit: string; quantity: number; cost_mga: number }[]
    materials_cost_mga: number
  }[]
  unmatched: { label: string; days: number }[]
  calendar_days: number
  costs: { label: string; amount_mga: number }[]
  total_mga: number
  assumptions: string[]
  warnings: string[]
  model_version: string
  notice: string
}

const days = (value: number | null) => (value == null ? '—' : `${formatNumber(value)} j`)

// Sur téléphone, chaque ligne se replie : l’en-tête masqué est rappelé au-dessus de la valeur.
const cell =
  'py-2 pl-5 tabular-nums whitespace-nowrap max-sm:pl-0 max-sm:before:text-footnote max-sm:before:text-label-2 max-sm:before:block max-sm:before:font-normal max-sm:before:content-[attr(data-label)]'

/** Modèle relationnel rapproché des étapes du projet : comparaison seule, chargée à l’ouverture. */
export function StageForecast({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false)
  const q = useQuery({
    queryKey: ['stage-forecast', projectId],
    queryFn: () => api<ProjectForecast>(`/projects/${projectId}/stage-forecast`),
    enabled: open,
    retry: false,
  })
  return (
    <details
      className="bg-surface rounded-card border-separator shadow-card border px-5"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="text-body hover:text-accent cursor-pointer py-4 font-semibold tracking-tight transition-colors">
        Prévision par étape
      </summary>
      <div className="border-separator flex flex-col gap-5 border-t py-4">
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data ? (
          <Forecast data={q.data} />
        ) : (
          <PageSkeleton />
        )}
      </div>
    </details>
  )
}

function Forecast({ data }: { data: ProjectForecast }) {
  return (
    <>
      <p className="text-footnote text-label-2">
        Pour comparer seulement : votre planning ne change pas. Le montant compte les matériaux, pas la
        main-d’œuvre.
      </p>
      <div>
        <table className="text-body w-full max-sm:block">
          <caption className="sr-only">Durée et matériaux prévus par étape</caption>
          <thead className="max-sm:sr-only">
            <tr className="text-footnote text-label-2 border-separator border-b text-right">
              <th scope="col" className="py-2 text-left font-medium">
                Étape
              </th>
              <th scope="col" className="py-2 pl-5 font-medium">
                Planning
              </th>
              <th scope="col" className="py-2 pl-5 font-medium">
                Prévision
              </th>
              <th scope="col" className="py-2 pl-5 font-medium">
                Matériaux
              </th>
            </tr>
          </thead>
          <tbody className="max-sm:block">
            {data.stages.map((s) => (
              <tr
                key={s.stage_id}
                className="border-separator border-b text-right align-top last:border-0 max-sm:grid max-sm:grid-cols-[1fr_1fr_1.6fr] max-sm:text-left"
              >
                <th scope="row" className="py-2 pr-3 text-left font-normal max-sm:col-span-full max-sm:pb-0">
                  {s.name}
                  <span className="text-footnote text-label-2 block">
                    {s.sources.length ? s.sources.join(', ') : 'Non estimée'}
                  </span>
                  {s.materials.length ? (
                    <details className="text-footnote">
                      <summary className="text-accent cursor-pointer py-2">Voir les matériaux</summary>
                      <ul>
                        {s.materials.map((m) => (
                          <li key={m.code}>
                            {m.name} · {formatNumber(m.quantity)} {m.unit} · {formatAr(m.cost_mga)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </th>
                <td data-label="Planning" className={cell}>
                  {days(s.planned_days)}
                </td>
                <td data-label="Prévision" className={`${cell} text-accent font-semibold`}>
                  {days(s.days)}
                </td>
                <td data-label="Matériaux" className={cell}>
                  {s.materials.length ? formatAr(s.materials_cost_mga) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.unmatched.length ? (
        <p className="text-footnote">
          Prévu par le modèle, sans étape correspondante dans ce projet :{' '}
          {data.unmatched.map((u) => `${u.label} (${days(u.days)})`).join(', ')}.
        </p>
      ) : null}
      <p className="text-body">
        Coût total estimé : <strong className="tabular-nums">{formatAr(data.total_mga)}</strong> (
        {data.costs.map((c) => `${c.label} ${formatAr(c.amount_mga)}`).join(', ')}). Travaux en{' '}
        {formatNumber(data.calendar_days)} jours calendaires, étapes en partie simultanées.
      </p>
      <p className="text-footnote text-label-2">
        Hypothèses non renseignées dans le dossier : {data.assumptions.join(' ; ')}.
      </p>
      <AiNotices warnings={data.warnings} notice={data.notice} />
    </>
  )
}
