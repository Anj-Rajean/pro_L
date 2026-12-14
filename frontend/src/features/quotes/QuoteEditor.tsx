import { zodResolver } from '@hookform/resolvers/zod'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Segmented } from '@/components/ui/Segmented'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { today } from '@/lib/format'
import { applyApiErrors } from '@/lib/forms'
import { QUOTE_UNITS } from '../business/labels'
import { keys, useApiMutation, useServices } from '../business/queries'
import type { Characteristics, Quote, QuoteDetails } from '../business/types'
import { formatQuoteAr, lineAmount, quoteFinancials, quoteTotal } from './amounts'
import { QuoteDocumentDetails, QuoteFinancialSummary } from './QuoteDocument'
import { QuoteLots } from './QuoteLots'

const email = z.union([z.email('Adresse email invalide.'), z.literal('')])
const detailsSchema = z.object({
  client_name: z.string().trim().min(1, 'Nom obligatoire.').max(160),
  client_email: email,
  client_phone: z.string().max(50),
  client_address: z.string().max(255),
  engineer_name: z.string().trim().min(1, 'Nom obligatoire.').max(160),
  engineer_email: email,
  engineer_phone: z.string().max(50),
  site_address: z.string().trim().min(1, 'Adresse obligatoire.').max(255),
  site_city: z.string().trim().min(1, 'Ville obligatoire.').max(100),
  site_region: z.string().max(100),
  description: z.string().max(4000),
  characteristics: z.custom<Characteristics>().nullable().optional(),
})
const lineSchema = z.object({
  service_id: z.string(),
  category: z.string().trim().max(60),
  designation: z.string().trim().min(1, 'Désignation obligatoire.').max(160, '160 caractères au maximum.'),
  unit: z.enum(QUOTE_UNITS, { error: 'Unité invalide.' }),
  quantity: z.number({ error: 'Nombre attendu.' }).gt(0, 'Quantité positive.').max(1e8, 'Trop grand.'),
  unit_price: z.number({ error: 'Nombre attendu.' }).min(0, 'Prix positif.').max(1e12, 'Trop grand.'),
})
const number = z.number({ error: 'Nombre attendu.' }).min(0, 'Valeur positive.').max(1e13, 'Trop grand.')
const editorSchema = z
  .object({
    details: detailsSchema.nullable(),
    valid_until: z.string().refine((v) => v === '' || v >= today(), 'Date passée.'),
    notes: z.string().max(4000, '4 000 caractères au maximum.'),
    lines: z.array(lineSchema).max(200),
    tax_rate: number.max(100, '100 % au maximum.'),
    discount_kind: z.enum(['percent', 'amount']),
    discount_value: number,
    deposit_kind: z.enum(['percent', 'amount']),
    deposit_value: number,
    proposed_start: z.string(),
    proposed_end: z.string(),
  })
  .superRefine((v, ctx) => {
    const subtotal = quoteTotal(v.lines)
    if (
      (v.discount_kind === 'percent' && v.discount_value > 100) ||
      (v.discount_kind === 'amount' && v.discount_value > subtotal)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['discount_value'],
        message: 'La remise dépasse le total HT ou 100 %.',
      })
    const f = quoteFinancials(v.lines, v)
    if (
      (v.deposit_kind === 'percent' && v.deposit_value > 100) ||
      (v.deposit_kind === 'amount' && v.deposit_value > f.total_ttc)
    )
      ctx.addIssue({ code: 'custom', path: ['deposit_value'], message: 'L’acompte dépasse le TTC ou 100 %.' })
    if (v.proposed_start && v.proposed_end && v.proposed_end < v.proposed_start)
      ctx.addIssue({ code: 'custom', path: ['proposed_end'], message: 'La fin proposée précède le début.' })
  })
type EditorForm = z.infer<typeof editorSchema>
const UNITS = QUOTE_UNITS.map((u) => ({ value: u, label: u }))
const KINDS = [
  { value: 'percent', label: 'Pourcentage (%)' },
  { value: 'amount', label: 'Montant (Ar)' },
]
const SECTIONS = [
  { value: 'details', label: 'Informations' },
  { value: 'lines', label: 'Prestations' },
  { value: 'terms', label: 'Conditions et montants' },
  { value: 'preview', label: 'Aperçu' },
]
function toForm(q: Quote): EditorForm {
  return {
    details: q.details ?? null,
    valid_until: q.valid_until ?? '',
    notes: q.notes ?? '',
    tax_rate: q.tax_rate ?? Number.NaN,
    discount_kind: q.discount_kind ?? 'percent',
    discount_value: q.discount_value ?? 0,
    deposit_kind: q.deposit_kind ?? 'percent',
    deposit_value: q.deposit_value ?? 0,
    proposed_start: q.proposed_start ?? '',
    proposed_end: q.proposed_end ?? '',
    lines: q.lines.map((l) => ({
      service_id: l.service_id ?? '',
      category: l.category ?? '',
      designation: l.designation,
      unit: l.unit as EditorForm['lines'][number]['unit'],
      quantity: l.quantity,
      unit_price: l.unit_price,
    })),
  }
}
const DETAIL_FIELDS: { key: keyof Omit<QuoteDetails, 'characteristics'>; label: string }[] = [
  { key: 'client_name', label: 'Nom du client' },
  { key: 'client_email', label: 'Email du client' },
  { key: 'client_phone', label: 'Téléphone du client' },
  { key: 'client_address', label: 'Adresse du client' },
  { key: 'engineer_name', label: 'Nom de l’ingénieur' },
  { key: 'engineer_email', label: 'Email de l’ingénieur' },
  { key: 'engineer_phone', label: 'Téléphone de l’ingénieur' },
  { key: 'site_address', label: 'Adresse du chantier' },
  { key: 'site_city', label: 'Ville du chantier' },
  { key: 'site_region', label: 'Région du chantier' },
]

export function QuoteEditor({
  quote,
  actions,
}: {
  quote: Quote
  actions: (dirty: boolean) => React.ReactNode
}) {
  const services = useServices()
  const { notify } = useToast()
  const [section, setSection] = useState('lines')
  const [general, setGeneral] = useState<string | null>(null)
  const { register, control, handleSubmit, setError, formState, reset, setValue } = useForm<EditorForm>({
    resolver: zodResolver(editorSchema),
    defaultValues: toForm(quote),
  })
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' })
  const values = useWatch({ control })
  const lines = useWatch({ control, name: 'lines' })
  const finances = quoteFinancials(lines, {
    tax_rate: values.tax_rate ?? 0,
    discount_kind: values.discount_kind ?? 'percent',
    discount_value: values.discount_value ?? 0,
    deposit_kind: values.deposit_kind ?? 'percent',
    deposit_value: values.deposit_value ?? 0,
  })
  const save = useApiMutation<Quote, EditorForm>(
    (v) => ({
      path: `/quotes/${quote.id}`,
      method: 'PUT',
      body: {
        ...v,
        valid_until: v.valid_until || null,
        proposed_start: v.proposed_start || null,
        proposed_end: v.proposed_end || null,
        notes: v.notes.trim() || null,
        lines: v.lines.map((l) => ({ ...l, category: l.category || null, service_id: l.service_id || null })),
      },
    }),
    { setData: (q) => keys.quote(q.id), invalidate: [keys.quoteLists, keys.demand(quote.request_id)] },
  )
  const onSave = handleSubmit(
    async (v) => {
      setGeneral(null)
      try {
        reset(toForm(await save.mutateAsync(v)))
        notify('Devis enregistré.')
      } catch (e) {
        setGeneral(
          applyApiErrors(e, setError, [
            'details',
            'valid_until',
            'notes',
            'lines',
            'tax_rate',
            'discount_value',
            'deposit_value',
            'proposed_start',
            'proposed_end',
          ]),
        )
      }
    },
    (errors) => setSection(errors.details ? 'details' : errors.lines ? 'lines' : 'terms'),
  )
  const preview: Quote = {
    ...quote,
    details: values.details as QuoteDetails | null,
    financials: finances,
    total: finances.total_ttc,
    tax_rate: values.tax_rate,
    proposed_start: values.proposed_start || null,
    proposed_end: values.proposed_end || null,
    lines: lines.map((l, i) => ({
      ...l,
      id: fields[i]?.id ?? String(i),
      service_id: l.service_id || null,
      position: i + 1,
      category: l.category || null,
      amount: lineAmount(l.quantity, l.unit_price),
    })),
  }
  const pick = (index: number, id: string) => {
    setValue(`lines.${index}.service_id`, id, { shouldDirty: true })
    const s = services.data?.find((s) => s.id === id)
    if (!s) return
    setValue(`lines.${index}.designation`, s.designation, { shouldDirty: true })
    setValue(`lines.${index}.category`, s.category, { shouldDirty: true })
    setValue(`lines.${index}.unit`, s.unit as EditorForm['lines'][number]['unit'], { shouldDirty: true })
    setValue(`lines.${index}.unit_price`, s.unit_price, { shouldDirty: true })
  }
  return (
    <form
      onSubmit={(e) => void onSave(e)}
      noValidate
      className="flex flex-col gap-6"
      aria-label="Édition du devis"
    >
      {/* Hick : quatre volets, sans présenter simultanément tous les champs du devis. */}
      {/* Hick : quatre vues courtes, accessibles aussi sur un petit écran. */}
      <div className="overflow-x-auto pb-1">
        <div className="w-max min-w-full">
          <Segmented label="Élaborer le devis" options={SECTIONS} value={section} onChange={setSection} />
        </div>
      </div>
      {general ? <Alert>{general}</Alert> : null}
      {section === 'details' ? (
        values.details ? (
          <div className="flex flex-col gap-5">
            <p className="text-body text-label-2">
              Informations préremplies du dossier. Les corrections restent propres à cette version du devis.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {DETAIL_FIELDS.map((f) => (
                <Input
                  key={f.key}
                  label={f.label}
                  error={formState.errors.details?.[f.key]?.message}
                  {...register(`details.${f.key}`)}
                />
              ))}
            </div>
            <Textarea
              label="Objet et description des travaux"
              rows={4}
              error={formState.errors.details?.description?.message}
              {...register('details.description')}
            />
          </div>
        ) : (
          <p className="text-body text-label-2">
            Les coordonnées de ce devis historique sont consultables dans le dossier d’origine.
          </p>
        )
      ) : null}
      {section === 'lines' ? (
        <>
          <p className="text-footnote text-label-2">
            Prix unitaires hors taxes. Les prestations sont regroupées par lot dans le document.
          </p>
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
                      icon={<Trash2 className="size-4" />}
                      onClick={() => remove(index)}
                    >
                      Retirer la ligne {index + 1}
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label="Prestation du catalogue"
                      placeholder="Saisie libre"
                      options={(services.data ?? []).map((s) => ({
                        value: s.id,
                        label: `${s.category} — ${s.designation} (${formatQuoteAr(s.unit_price)} / ${s.unit})`,
                      }))}
                      value={line?.service_id ?? ''}
                      onChange={(e) => pick(index, e.target.value)}
                    />
                    <Input
                      label="Lot"
                      error={err?.category?.message}
                      {...register(`lines.${index}.category`)}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr]">
                    <Input
                      label="Désignation"
                      error={err?.designation?.message}
                      {...register(`lines.${index}.designation`)}
                    />
                    <Select
                      label="Unité"
                      options={UNITS}
                      error={err?.unit?.message}
                      {...register(`lines.${index}.unit`)}
                    />
                    <Input
                      label="Quantité"
                      type="number"
                      step="0.001"
                      error={err?.quantity?.message}
                      {...register(`lines.${index}.quantity`, { valueAsNumber: true })}
                    />
                    <Input
                      label="Prix unitaire (Ar)"
                      hint="Hors taxes"
                      type="number"
                      step="0.01"
                      error={err?.unit_price?.message}
                      {...register(`lines.${index}.unit_price`, { valueAsNumber: true })}
                    />
                  </div>
                  <p className="text-body text-right tabular-nums">
                    Montant HT :{' '}
                    <strong>{formatQuoteAr(lineAmount(line?.quantity ?? 0, line?.unit_price ?? 0))}</strong>
                  </p>
                </li>
              )
            })}
          </ol>
          <div>
            <Button
              type="button"
              variant="secondary"
              icon={<Plus className="size-4" />}
              onClick={() =>
                append({
                  service_id: '',
                  category: '',
                  designation: '',
                  unit: 'u',
                  quantity: 1,
                  unit_price: 0,
                })
              }
            >
              Ajouter une ligne
            </Button>
          </div>
        </>
      ) : null}
      {section === 'terms' ? (
        <div className="flex flex-col gap-6">
          {/* Gestalt : TVA, remise et acompte sont réunis, avec leur base de calcul explicite. */}
          <div className="grid gap-4 sm:grid-cols-3">
            <Input
              label="TVA (%)"
              type="number"
              step="0.01"
              min={0}
              max={100}
              hint="Taux proposé à la création, ajustable pour ce devis."
              error={formState.errors.tax_rate?.message}
              {...register('tax_rate', { valueAsNumber: true })}
            />
            <Select label="Type de remise" options={KINDS} {...register('discount_kind')} />
            <Input
              label={values.discount_kind === 'amount' ? 'Remise (Ar HT)' : 'Remise (%)'}
              type="number"
              step="0.01"
              error={formState.errors.discount_value?.message}
              {...register('discount_value', { valueAsNumber: true })}
            />
            <Select label="Type d’acompte" options={KINDS} {...register('deposit_kind')} />
            <Input
              label={values.deposit_kind === 'amount' ? 'Acompte demandé (Ar TTC)' : 'Acompte demandé (%)'}
              type="number"
              step="0.01"
              error={formState.errors.deposit_value?.message}
              {...register('deposit_value', { valueAsNumber: true })}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input
              label="Valable jusqu’au"
              type="date"
              error={formState.errors.valid_until?.message}
              {...register('valid_until')}
            />
            <Input
              label="Début proposé"
              type="date"
              error={formState.errors.proposed_start?.message}
              {...register('proposed_start')}
            />
            <Input
              label="Fin estimée"
              type="date"
              error={formState.errors.proposed_end?.message}
              {...register('proposed_end')}
            />
          </div>
          <Textarea
            label="Conditions et remarques"
            rows={4}
            error={formState.errors.notes?.message}
            {...register('notes')}
          />
          <QuoteFinancialSummary quote={preview} />
        </div>
      ) : null}
      {section === 'preview' ? (
        <div className="flex flex-col gap-5">
          <QuoteDocumentDetails quote={preview} />
          <QuoteLots quote={preview} />
          <QuoteFinancialSummary quote={preview} />
          {values.notes ? <p className="text-body whitespace-pre-line">{values.notes}</p> : null}
          <p className="text-footnote text-label-2">
            L’aperçu reflète la saisie. Enregistrez le brouillon pour mettre à jour son PDF.
          </p>
        </div>
      ) : null}
      {/* Fitts : enregistrement, transmission et total restent accessibles au bas du formulaire. */}
      <div className="border-separator bg-surface sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 shadow-lg">
        <div>
          <p className="text-footnote text-label-2">Montant TTC</p>
          <p className="text-title3 font-semibold tabular-nums" aria-live="polite">
            Total : {formatQuoteAr(finances.total_ttc)}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={save.isPending} disabled={!formState.isDirty}>
            Enregistrer le brouillon
          </Button>
          {actions(formState.isDirty)}
        </div>
      </div>
      {formState.isDirty ? (
        <p className="text-footnote text-label-2">
          Enregistrez le brouillon avant de le transmettre au client.
        </p>
      ) : null}
    </form>
  )
}
