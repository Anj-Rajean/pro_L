import { useQuery } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'

import { api, ApiError } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import type { AiTaskResult } from '../ai/types'
import type { TaskSuggestionBase } from './estimateInputs'
import {
  prepareTaskSuggestion,
  resolveTaskSuggestion,
  type SuggestionField,
  type TaskAiParameters,
} from './taskSuggestions'

const labels = {
  duration_days: 'durée',
  finish_date: 'fin prévue',
  planned_workers: 'effectif prévu',
  target_quantity: 'quantité prévue',
  unit: 'unité de mesure',
}

type Options = {
  projectId: string
  name: string
  stageId: string
  workerCount: number | null
  available: boolean
  base: TaskSuggestionBase | undefined
  reason: string | undefined
  duration: number | null
  start: string
  mode: string
  finish: string
  measuredQuantity: number | null
  accept: (field: SuggestionField, value: number | string) => void
}

async function suggest(field: SuggestionField, options: Options, signal: AbortSignal) {
  const { base, duration, start, projectId, measuredQuantity } = options
  if (!base) throw new Error('Suggestion indisponible.')
  if (
    field !== 'planned_workers' &&
    field !== 'unit' &&
    options.workerCount != null &&
    options.workerCount !== base.workers
  )
    return { reason: 'Le modèle accepte un effectif de 1 à 200 personnes.' }
  const prepared = prepareTaskSuggestion({ base, field, duration, start })
  if ('reason' in prepared) return prepared
  if ('immediate' in prepared) return prepared.immediate

  const context = prepared.request
  const predict = (body: TaskAiParameters) => api<AiTaskResult>('/ai/task', { method: 'POST', body, signal })
  let result: AiTaskResult
  try {
    result = await predict(context.parameters)
  } catch (error) {
    // ML05 estime les heures indépendamment de l’équipe. L’API borne la durée à 0,1–1 000 jours.
    if (
      !(error instanceof ApiError && error.code === 'invalid_duration') ||
      (field !== 'planned_workers' && field !== 'target_quantity')
    )
      throw error
    const workers = error.fields.some((f) => f.field === 'work_quantity') ? 200 : 1
    if (workers === context.parameters.workers) throw error
    result = await predict({ ...context.parameters, workers })
  }
  const dates = context.start
    ? await api<{ start_date: string; end_date: string }>(`/projects/${projectId}/planning/preview-dates`, {
        method: 'POST',
        signal,
        body: { start_date: context.start, duration_days: result.duration_days },
      })
    : undefined
  return resolveTaskSuggestion({ field: context.field, base, context, result, dates, measuredQuantity })
}

export function useTaskSuggestions(options: Options) {
  const { available, base, reason, accept } = options
  const key = JSON.stringify(options)
  const [selection, select] = useState<{ key: string; field: SuggestionField } | null>(null)
  if (selection && selection.key !== key) select(null)
  const active = selection?.key === key ? selection.field : null
  const query = useQuery({
    queryKey: ['task-suggestion', key, active],
    enabled: !!active,
    queryFn: ({ signal }) => active && suggest(active, options, signal),
    retry: false,
    gcTime: 0,
  })
  const value = query.data
  return (field: SuggestionField) => {
    if (!available) return {}
    const lockedUnit = field === 'unit' && options.measuredQuantity != null
    const open = active === field
    return {
      action: (
        <button
          type="button"
          aria-label={`IA · ${labels[field]}`}
          aria-expanded={open}
          disabled={!base || lockedUnit}
          title={
            lockedUnit ? 'Unité fixée par le relevé du chantier.' : (reason ?? `Suggérer · ${labels[field]}`)
          }
          onClick={() => select(open ? null : { key, field })}
          className="text-accent text-footnote hover:bg-accent-soft aria-expanded:bg-accent-soft disabled:text-label-3 inline-flex h-8 items-center gap-1 rounded-full px-2 font-medium transition-colors disabled:cursor-not-allowed disabled:hover:bg-transparent"
        >
          <Sparkles aria-hidden="true" className="size-3.5" /> IA
        </button>
      ),
      below: open && (
        <div
          className="text-footnote text-label-2 border-accent/40 mt-1 grid gap-1 border-l-2 pl-3"
          aria-live="polite"
        >
          {query.isError ? (
            errorMessage(query.error)
          ) : !value ? (
            'Calcul en cours…'
          ) : 'reason' in value ? (
            value.reason
          ) : (
            <>
              <strong className="text-accent tabular-nums">{value.label}</strong>
              <p>{value.detail}</p>
              <div className="flex flex-wrap gap-x-4 font-medium">
                <button
                  type="button"
                  className="text-accent py-2"
                  onClick={() => {
                    accept(field, value.value)
                    select(null)
                  }}
                >
                  Accepter
                </button>
                <button type="button" className="py-2" onClick={() => select(null)}>
                  Ignorer
                </button>
              </div>
            </>
          )}
        </div>
      ),
    }
  }
}
