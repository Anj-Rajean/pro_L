import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { AiDetailsFields } from '../ai/AiDetailsFields'
import { V2_OVERRIDES, v2Initial, v2Payload, v2Errors, type V2Values } from '../ai/aiDetails'
import { useAiCatalog } from '../ai/queries'
import type { AiProjectResult } from '../ai/types'
import { formatNumber } from '../business/labels'
import { keys, useApiMutation } from '../business/queries'
import type { Quote } from '../business/types'
import { formatQuoteAr, quoteTotal } from './amounts'
import { type DraftLine, type EditorForm, newLine } from './useQuoteDraft'

interface Suggestion {
  id: string
  created_at: string
  result: AiProjectResult
}
interface Change {
  index: number
  line: DraftLine
}
type Apply = (lines: DraftLine[], changes: Change[]) => void

function Compare({
  suggestion,
  history,
  values,
  target,
  apply,
}: {
  suggestion: Suggestion
  history: Suggestion[]
  values: EditorForm
  target: string
  apply: Apply
}) {
  const [selected, setSelected] = useState<string[]>([])
  const result = suggestion.result
  const rows = result.quantities.map((item) => {
    const existing = values.lines.filter((l) => l.prediction_code === item.code)
    const current = existing[0]
    const original = history
      .find((s) => s.id === current?.prediction_id)
      ?.result.quantities.find((q) => q.code === item.code)
    const incompatible = existing.length > 1 || !!(current && current.unit !== item.unit)
    const difference =
      current && Number.isFinite(current.quantity) && !incompatible ? item.quantity - current.quantity : null
    return { item, current, original, incompatible, difference }
  })
  const chosen = rows.filter((row) => !row.incompatible && selected.includes(row.item.code))
  const confirm = () => {
    const additions: DraftLine[] = []
    const changes: Change[] = []
    for (const { item, current } of chosen) {
      const line = {
        ...(current ?? { ...newLine(target), designation: item.label, unit: item.unit }),
        quantity: item.quantity,
        prediction_code: item.code,
        prediction_id: suggestion.id,
      }
      if (current) changes.push({ index: values.lines.indexOf(current), line })
      else additions.push(line)
    }
    apply(additions, changes)
  }
  return (
    <div className="grid gap-3">
      <p>
        Budget indicatif · {formatQuoteAr(result.cost_mga)}
        <br />
        Prestations nettes avant remise globale · {formatQuoteAr(quoteTotal(values.lines))} HT
        <br />
        Durée estimée · {formatNumber(result.duration_total_days)} jours
      </p>
      <p className="text-footnote text-label-2">
        {result.notice} {result.model_version}
      </p>
      {result.warnings.map((w) => (
        <Alert key={w} tone="warning">
          {w}
        </Alert>
      ))}
      <p>
        Sélectionnez uniquement les fournitures à facturer séparément. Vérifiez les prestations qui incluent
        déjà ces matériaux. Les prix restent à compléter.
      </p>
      {rows.map(({ item, current, original, incompatible, difference }) => (
        <label
          key={item.code}
          className="border-separator grid grid-cols-[auto_1fr] items-start gap-3 border-t py-2"
        >
          <input
            type="checkbox"
            disabled={incompatible}
            checked={selected.includes(item.code) && !incompatible}
            onChange={(e) =>
              setSelected(
                e.target.checked ? [...selected, item.code] : selected.filter((c) => c !== item.code),
              )
            }
          />
          <span>
            <strong>{item.label}</strong> · {formatNumber(item.quantity)} {item.unit}
            {incompatible ? (
              <span className="block">
                Unité différente ou plusieurs lignes concernées. Vérifiez manuellement.
              </span>
            ) : (
              current && (
                <span className="text-footnote block">
                  {original &&
                    'Proposition précédente ' + formatNumber(original.quantity) + ' ' + original.unit + ' · '}
                  Retenu{' '}
                  {Number.isFinite(current.quantity)
                    ? formatNumber(current.quantity) + ' ' + current.unit
                    : 'à compléter'}
                  {difference !== null &&
                    ' · Écart ' +
                      formatNumber(difference) +
                      ' ' +
                      current.unit +
                      (current.quantity
                        ? ' (' + formatNumber((difference * 100) / current.quantity) + ' %)'
                        : '')}
                </span>
              )
            )}
          </span>
        </label>
      ))}
      <Button className="sticky bottom-0" disabled={!chosen.length} onClick={confirm}>
        Appliquer la sélection ({chosen.length})
      </Button>
    </div>
  )
}

export function QuoteSuggestions({
  quote,
  values,
  target,
  apply,
}: {
  quote: Quote
  values: EditorForm
  target: string
  apply: Apply
}) {
  const path = `/quotes/${quote.id}/predictions`
  const queryKey = [...keys.quote(quote.id), 'predictions']
  const history = useQuery({ queryKey, queryFn: () => api<Suggestion[]>(path) })
  const run = useApiMutation<Suggestion, Record<string, unknown>>(
    (body) => ({ path, method: 'POST', body }),
    { invalidate: [queryKey] },
  )
  const [chosen, setChosen] = useState('')
  const [edited, setEdited] = useState<V2Values | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [open, setOpen] = useState(false)
  const catalog = useAiCatalog().data
  const region = quote.details?.characteristics?.region
  const inputs =
    edited ??
    (catalog
      ? {
          ...v2Initial(catalog, ['region', ...catalog.v2_detail_fields, ...V2_OVERRIDES], V2_OVERRIDES),
          ...(region && catalog.regions.includes(region) ? { region } : {}),
        }
      : {})
  function generate() {
    const body: Record<string, unknown> = {}
    if (catalog && (edited || open)) {
      const problems = v2Errors(catalog, inputs)
      setErrors(problems)
      if (Object.keys(problems).length) return
      const { region, materiau_mur_principal, type_toiture, ...details } = v2Payload(catalog, inputs)
      body.ai_parameters = { region, materiau_mur_principal, type_toiture, details }
    }
    run.mutate(body, { onSuccess: (data) => setChosen(data.id) })
  }
  const entries = history.data ?? []
  const selected = entries.find((s) => s.id === chosen) ?? entries[0]
  return (
    <div className="text-body grid gap-4">
      <p>Utilisez les paramètres de la simulation ou vérifiez les valeurs proposées avant le calcul.</p>
      {catalog && (
        <AiDetailsFields
          catalog={catalog}
          values={inputs}
          onChange={setEdited}
          errors={errors}
          open={open}
          onToggle={setOpen}
        />
      )}
      <Button variant="secondary" loading={run.isPending} onClick={generate}>
        {entries.length ? 'Relancer les prédictions' : 'Générer avec l’IA'}
      </Button>
      {(run.error || history.error) && (
        <Alert>{errorMessage(run.error ?? history.error)} La saisie manuelle reste possible.</Alert>
      )}
      {selected && (
        <>
          <Select
            label="Estimation à comparer"
            options={entries.map((s, i) => ({
              label: `N° ${entries.length - i} · ${formatDateTime(s.created_at)}`,
              value: s.id,
            }))}
            value={selected.id}
            onChange={(e) => setChosen(e.target.value)}
          />
          <Compare
            key={selected.id}
            suggestion={selected}
            history={entries}
            values={values}
            target={target}
            apply={apply}
          />
        </>
      )}
    </div>
  )
}
