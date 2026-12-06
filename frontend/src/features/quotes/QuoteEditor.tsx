import { zodResolver } from '@hookform/resolvers/zod'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { applyApiErrors } from '@/lib/forms'

import { formatAr, QUOTE_UNITS } from '../business/labels'
import { keys, useApiMutation, useServices } from '../business/queries'
import { lineAmount } from './amounts'
import type { Quote } from '../business/types'

const lineSchema = z.object({
  service_id: z.string(),
  designation: z.string().trim().min(1, 'Désignation obligatoire.').max(160, '160 caractères au maximum.'),
  unit: z.enum(QUOTE_UNITS, { error: 'Unité invalide.' }),
  quantity: z.number({ error: 'Nombre attendu.' }).gt(0, 'Quantité positive.').max(1e8, 'Trop grand.'),
  unit_price: z.number({ error: 'Nombre attendu.' }).min(0, 'Prix positif.').max(1e12, 'Trop grand.'),
})

const editorSchema = z.object({
  valid_until: z
    .string()
    .refine((v) => v === '' || v >= new Date().toISOString().slice(0, 10), 'Date passée.'),
  notes: z.string().max(4000, '4 000 caractères au maximum.'),
  lines: z.array(lineSchema).max(200, '200 lignes au maximum.'),
})
type EditorForm = z.infer<typeof editorSchema>

const UNIT_OPTIONS = QUOTE_UNITS.map((u) => ({ value: u, label: u }))

function toForm(quote: Quote): EditorForm {
  return {
    valid_until: quote.valid_until ?? '',
    notes: quote.notes ?? '',
    lines: quote.lines.map((l) => ({
      service_id: l.service_id ?? '',
      designation: l.designation,
      unit: l.unit as EditorForm['lines'][number]['unit'],
      quantity: l.quantity,
      unit_price: l.unit_price,
    })),
  }
}

export function QuoteEditor({
  quote,
  actions,
}: {
  quote: Quote
  actions: (dirty: boolean) => React.ReactNode
}) {
  const services = useServices()
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, control, handleSubmit, setError, formState, reset, setValue } = useForm<EditorForm>({
    resolver: zodResolver(editorSchema),
    defaultValues: toForm(quote),
  })
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' })
  const lines = useWatch({ control, name: 'lines' })
  const total = lines.reduce((sum, l) => sum + lineAmount(l.quantity, l.unit_price), 0)
  const save = useApiMutation<Quote, EditorForm>(
    (values) => ({
      path: `/quotes/${quote.id}`,
      method: 'PUT',
      body: {
        valid_until: values.valid_until || null,
        notes: values.notes.trim() || null,
        lines: values.lines.map((l) => ({ ...l, service_id: l.service_id || null })),
      },
    }),
    { setData: (q) => keys.quote(q.id), invalidate: [keys.quoteLists, keys.demand(quote.request_id)] },
  )
  const serviceOptions = (services.data ?? []).map((s) => ({
    value: s.id,
    label: `${s.category} — ${s.designation} (${formatAr(s.unit_price)} / ${s.unit})`,
  }))

  const onSave = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      reset(toForm(await save.mutateAsync(values)))
      notify('Devis enregistré.')
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['valid_until', 'notes', 'lines']))
    }
  })

  const pickService = (index: number, id: string) => {
    setValue(`lines.${index}.service_id`, id)
    const service = services.data?.find((s) => s.id === id)
    if (!service) return
    setValue(`lines.${index}.designation`, service.designation, { shouldDirty: true })
    setValue(`lines.${index}.unit`, service.unit as EditorForm['lines'][number]['unit'], {
      shouldDirty: true,
    })
    setValue(`lines.${index}.unit_price`, service.unit_price, { shouldDirty: true })
  }

  return (
    <form
      onSubmit={(e) => void onSave(e)}
      noValidate
      className="flex flex-col gap-6"
      aria-label="Édition du devis"
    >
      {general ? <Alert>{general}</Alert> : null}
      <ol className="flex flex-col gap-4">
        {fields.map((field, index) => {
          const err = formState.errors.lines?.[index]
          const line = lines[index]
          return (
            <li key={field.id} className="rounded-card border-separator flex flex-col gap-3 border p-4">
              <div className="flex items-center justify-between">
                <span className="text-headline font-semibold">Ligne {index + 1}</span>
                <Button
                  type="button"
                  variant="destructive-plain"
                  size="sm"
                  icon={<Trash2 className="size-4" aria-hidden="true" />}
                  onClick={() => remove(index)}
                >
                  Retirer la ligne {index + 1}
                </Button>
              </div>
              <Select
                label="Prestation du catalogue"
                options={serviceOptions}
                placeholder="Saisie libre"
                value={line?.service_id ?? ''}
                onChange={(e) => pickService(index, e.target.value)}
              />
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr]">
                <Input
                  label="Désignation"
                  error={err?.designation?.message}
                  {...register(`lines.${index}.designation`)}
                />
                <Select
                  label="Unité"
                  options={UNIT_OPTIONS}
                  error={err?.unit?.message}
                  {...register(`lines.${index}.unit`)}
                />
                <Input
                  label="Quantité"
                  type="number"
                  step="0.001"
                  inputMode="decimal"
                  error={err?.quantity?.message}
                  {...register(`lines.${index}.quantity`, { valueAsNumber: true })}
                />
                <Input
                  label="Prix unitaire (Ar)"
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  error={err?.unit_price?.message}
                  {...register(`lines.${index}.unit_price`, { valueAsNumber: true })}
                />
              </div>
              <p className="text-body text-right tabular-nums">
                Montant : <strong>{formatAr(lineAmount(line?.quantity ?? 0, line?.unit_price ?? 0))}</strong>
              </p>
            </li>
          )
        })}
      </ol>
      <div>
        <Button
          type="button"
          variant="secondary"
          icon={<Plus className="size-4" aria-hidden="true" />}
          onClick={() => append({ service_id: '', designation: '', unit: 'u', quantity: 1, unit_price: 0 })}
        >
          Ajouter une ligne
        </Button>
      </div>
      <p className="text-title3 text-right font-semibold tabular-nums" aria-live="polite">
        Total : {formatAr(total)}
      </p>
      <div className="grid gap-5 sm:grid-cols-[1fr_2fr]">
        <Input
          label="Valable jusqu’au"
          type="date"
          error={formState.errors.valid_until?.message}
          {...register('valid_until')}
        />
        <Textarea
          label="Conditions et remarques"
          rows={3}
          error={formState.errors.notes?.message}
          {...register('notes')}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={save.isPending} disabled={!formState.isDirty}>
          Enregistrer le brouillon
        </Button>
        {actions(formState.isDirty)}
      </div>
      {formState.isDirty ? (
        <p className="text-footnote text-label-2">
          Enregistrez le brouillon avant de le transmettre au client.
        </p>
      ) : null}
    </form>
  )
}
