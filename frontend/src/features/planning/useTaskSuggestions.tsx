import { useQuery } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'

import { api, ApiError } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import type { AiMeasure, AiQuantityResult, AiTaskResult } from '../ai/types'
import type { QuantitySource, TaskSuggestionBase } from './estimateInputs'
import { SuggestionInputs } from './SuggestionInputs'
import {
  prepareTaskSuggestion,
  resolveQuantity,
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
  /** Ce que ML07 utilise pour cette tâche ; null s’il ne la couvre pas. */
  quantity: QuantitySource | null
  /** Mesures du plan utiles à cette tâche, préremplies avec ce que le projet connaît. */
  measures: (AiMeasure & { initial: number | null })[]
  setDailyOutput: (value: number | null) => void
  reason: string | undefined
  duration: number | null
  start: string
  mode: string
  finish: string
  measuredQuantity: number | null
  accept: (field: SuggestionField, value: number | string) => void
}

type Measurements = Record<string, number>

/** Au-delà de cet écart habituel (%), le plan passe avant l’estimation. */
const MAX_GAP = 20

type Quantity = { method: 'plan'; measurements: Measurements } | { method: 'estimate'; inputs: Measurements }

async function suggest(field: SuggestionField, options: Options, quantity: Quantity, signal: AbortSignal) {
  const { base, duration, start, projectId, measuredQuantity } = options
  if (!base) throw new Error('Suggestion indisponible.')
  if (field === 'target_quantity' && base.unitMatches && (quantity.method === 'plan' || options.quantity))
    return resolveQuantity(
      await api<AiQuantityResult>('/ai/quantity', {
        method: 'POST',
        signal,
        body: {
          task_type: base.taskType,
          stage_code: base.stageCode,
          ...(quantity.method === 'plan'
            ? { measurements: quantity.measurements }
            : {
                surface_m2: options.quantity?.surface,
                num_floors: options.quantity?.levels,
                inputs: quantity.inputs,
              }),
        },
      }),
      measuredQuantity,
    )
  if (
    field !== 'planned_workers' &&
    field !== 'unit' &&
    options.workerCount != null &&
    options.workerCount !== base.workers
  )
    return { reason: 'De 1 à 200 ouvriers.' }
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
    // Avec un rendement saisi, l’équipe ne change pas la durée : inutile de réessayer.
    if (
      base.dailyOutput != null ||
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
  const inputs = JSON.stringify(options)
  // Changer le rendement recalcule la proposition sans la refermer.
  const key = JSON.stringify({ ...options, base: base && { ...base, dailyOutput: null } })
  const [entered, setEntered] = useState<{
    key: string
    method?: Quantity['method']
    plan?: Measurements
    inputs?: Measurements
  }>({ key })
  const saved = entered.key === key ? entered : { key }
  const source = options.quantity
  const planFirst = !!source && options.measures.length > 0 && (source.gap == null || source.gap > MAX_GAP)
  const method = saved.method ?? (planFirst ? 'plan' : 'estimate')
  const unknown = source?.inputs.filter((input) => input.initial == null) ?? []
  const known = Object.fromEntries(
    (source?.inputs ?? []).flatMap((input) => (input.initial == null ? [] : [[input.name, input.initial]])),
  )
  const quantity: Quantity | null =
    method === 'plan'
      ? saved.plan
        ? { method, measurements: saved.plan }
        : null
      : unknown.length && !saved.inputs
        ? null
        : { method, inputs: { ...known, ...saved.inputs } }
  const [selection, select] = useState<{ key: string; field: SuggestionField } | null>(null)
  if (selection && selection.key !== key) select(null)
  const active = selection?.key === key ? selection.field : null
  // Une quantité attend d’abord les données que le projet ne contient pas.
  const waiting = active === 'target_quantity' && !!base?.unitMatches && !quantity
  const query = useQuery({
    queryKey: ['task-suggestion', inputs, active, quantity],
    enabled: !!active && !waiting,
    queryFn: ({ signal }) =>
      active && suggest(active, options, quantity ?? { method: 'estimate', inputs: {} }, signal),
    retry: false,
    gcTime: 0,
  })
  const value = query.data
  return (field: SuggestionField) => {
    if (!available) return {}
    const lockedUnit = field === 'unit' && options.measuredQuantity != null
    const open = active === field
    const calculated =
      base?.dailyOutput != null || (field === 'target_quantity' && quantity?.method === 'plan')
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
          className="text-accent text-footnote hover:bg-accent-soft aria-expanded:bg-accent-soft disabled:text-label-3 inline-flex h-8 items-center gap-1 rounded-lg px-2 font-medium transition-colors disabled:cursor-not-allowed disabled:hover:bg-transparent"
        >
          <Sparkles aria-hidden="true" className="size-3.5" /> IA
        </button>
      ),
      below: open && (
        <div className="text-footnote text-label-2 border-accent/40 mt-1 grid gap-1 border-l-2 pl-3">
          <div className="grid gap-1" aria-live="polite">
            {waiting ? null : query.isError ? (
              errorMessage(query.error)
            ) : !value ? (
              'Calcul en cours…'
            ) : 'reason' in value ? (
              value.reason
            ) : (
              <>
                <p>
                  <strong className="text-accent tabular-nums">{value.label}</strong>
                  {field !== 'unit' && <span> · {calculated ? 'calculé' : 'estimé'}</span>}
                </p>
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
          {field === 'target_quantity' && base?.unitMatches && (
            <>
              {method === 'plan' ? (
                <SuggestionInputs
                  key={`plan ${key}`}
                  open="Calculer avec les mesures du plan"
                  fields={options.measures.map((m) => ({ ...m, initial: saved.plan?.[m.name] ?? m.initial }))}
                  active={!!saved.plan}
                  startOpen
                  onChange={(values) => values && setEntered({ ...saved, method, plan: values })}
                />
              ) : (
                unknown.length > 0 && (
                  <SuggestionInputs
                    key={`estimate ${key}`}
                    open="Estimer la quantité"
                    fields={unknown.map((m) => ({ ...m, initial: saved.inputs?.[m.name] ?? null }))}
                    active={!!saved.inputs}
                    startOpen
                    onChange={(values) => values && setEntered({ ...saved, method, inputs: values })}
                  />
                )
              )}
              {options.measures.length > 0 && (
                <button
                  type="button"
                  className="text-accent justify-self-start py-2 font-medium"
                  onClick={() => setEntered({ ...saved, method: method === 'plan' ? 'estimate' : 'plan' })}
                >
                  {method === 'plan' ? 'Voir une estimation' : 'Calculer avec les mesures du plan'}
                </button>
              )}
            </>
          )}
          {field === 'duration_days' && base && (
            <SuggestionInputs
              key={key}
              open="Utiliser le rendement de l’équipe"
              reset="Revenir à l’estimation"
              fields={[
                {
                  name: 'daily_output',
                  label: 'Quantité faite par jour',
                  unit: base.unit,
                  maximum: 1_000_000,
                  whole: false,
                  initial: base.dailyOutput,
                  hint: `Par toute l’équipe (${base.workers} ${base.workers === 1 ? 'ouvrier' : 'ouvriers'}).`,
                },
              ]}
              active={base.dailyOutput != null}
              onChange={(values) => options.setDailyOutput(values?.daily_output ?? null)}
            />
          )}
        </div>
      ),
    }
  }
}
