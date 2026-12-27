import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState, useCallback } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { useToast } from '@/components/ui/Toast'
import { today } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { MADAGASCAR_REGIONS, optionalText, phoneSchema } from '@/lib/validation'
import { QUOTE_UNITS } from '../business/labels'
import { keys, useApiMutation } from '../business/queries'
import type { Characteristics, Quote } from '../business/types'
import { quoteFinancials, quoteTotal } from './amounts'
import { OTHER_LOT } from './versions'

const email = z.union([z.email('Adresse email invalide.'), z.literal('')])
const detailsSchema = z.object({
  client_name: optionalText(160).trim().min(1, 'Nom obligatoire.'),
  client_email: email,
  client_phone: phoneSchema,
  client_address: optionalText(255),
  engineer_name: optionalText(160).trim().min(1, 'Nom obligatoire.'),
  engineer_email: email,
  engineer_phone: phoneSchema,
  site_address: optionalText(255).trim().min(1, 'Adresse obligatoire.'),
  site_city: optionalText(100).trim().min(1, 'Ville obligatoire.'),
  site_region: z
    .string()
    .trim()
    .refine((v) => !v || MADAGASCAR_REGIONS.some((r) => r === v), 'Région inconnue.'),
  description: optionalText(4000, true),
  characteristics: z.custom<Characteristics>().nullable().optional(),
})
const lineSchema = z.object({
  service_id: z.string(),
  category: z.string().trim().max(60),
  designation: z.string().trim().min(1, 'Désignation obligatoire.').max(160, '160 caractères au maximum.'),
  unit: z.string().trim().min(1, 'Unité obligatoire.').max(20),
  description: z.string().trim().max(1000),
  discount_kind: z.enum(['percent', 'amount']),
  discount_value: z
    .number({ error: 'Nombre attendu.' })
    .min(0)
    .max(1e13)
    .multipleOf(0.01, 'Deux décimales maximum.'),
  prediction_id: z.string().nullable(),
  prediction_code: z.string().nullable(),
  quantity: z
    .number({ error: 'Nombre attendu.' })
    .gt(0, 'Quantité positive.')
    .max(1e8, 'Trop grand.')
    .multipleOf(0.001, 'Trois décimales maximum.'),
  unit_price: z
    .number({ error: 'Nombre attendu.' })
    .min(0, 'Prix positif.')
    .max(1e12, 'Trop grand.')
    .multipleOf(0.01, 'Deux décimales maximum.'),
})
const number = z.number({ error: 'Nombre attendu.' }).min(0, 'Valeur positive.').max(1e13, 'Trop grand.')
const editorSchema = z
  .object({
    lots: z.array(z.string().trim().min(1).max(60)),
    terms: z.object({
      payment: z.string(),
      schedule: z.string(),
      conditions: z.string(),
      special: z.string(),
      exclusions: z.string(),
    }),
    details: detailsSchema.nullable(),
    valid_until: z.string().refine((v) => v === '' || v >= today(), 'Date passée.'),
    notes: z.string().max(4000, '4 000 caractères au maximum.'),
    lines: z.array(lineSchema).max(200),
    tax_rate: z.union([number.max(100, '100 % au maximum.'), z.nan()]),
    discount_kind: z.enum(['percent', 'amount']),
    discount_value: number,
    deposit_kind: z.enum(['percent', 'amount']),
    deposit_value: number,
    proposed_start: z.string(),
    proposed_end: z.string(),
  })
  .superRefine((v, ctx) => {
    for (const [i, line] of v.lines.entries()) {
      if (
        line.discount_kind === 'percent'
          ? line.discount_value > 100
          : line.discount_value > line.quantity * line.unit_price
      )
        ctx.addIssue({
          code: 'custom',
          path: ['lines', i, 'discount_value'],
          message: 'Remise supérieure au montant brut ou à 100 %.',
        })
    }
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
export type EditorForm = z.infer<typeof editorSchema>

export type DraftLine = EditorForm['lines'][number]
export const DEFAULT_LOTS = [
  'Études et conception',
  'Fondations et terrassement',
  'Gros œuvre',
  'Second œuvre',
  'Finitions',
  'Réception et clôture',
]
export const TERM_LABELS = {
  payment: 'Modalités de paiement',
  schedule: 'Échéancier de paiement',
  conditions: 'Conditions générales',
  special: 'Conditions particulières',
  exclusions: 'Prestations exclues',
}
export const TERM_KEYS = Object.keys(TERM_LABELS) as (keyof typeof TERM_LABELS)[]

export function newLine(category: string): DraftLine {
  return {
    category,
    service_id: '',
    designation: '',
    description: '',
    unit: 'u',
    quantity: NaN,
    unit_price: NaN,
    discount_kind: 'percent',
    discount_value: 0,
    prediction_id: null,
    prediction_code: null,
  }
}

function toForm(q: Quote): EditorForm {
  const lots = [...new Set([...(q.lots ?? []), ...q.lines.map((l) => l.category || OTHER_LOT)])]
  return {
    lots: lots.length ? lots : DEFAULT_LOTS,
    terms: { payment: '', schedule: '', conditions: '', special: '', exclusions: '', ...q.terms },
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
      category: l.category || OTHER_LOT,
      description: l.description ?? '',
      discount_kind: l.discount_kind ?? 'percent',
      discount_value: l.discount_value ?? 0,
      prediction_id: l.prediction_id ?? null,
      prediction_code: l.prediction_code ?? null,
      designation: l.designation,
      unit: l.unit,
      quantity: l.quantity,
      unit_price: l.unit_price,
    })),
  }
}

export function orderedLines(lines: DraftLine[], lots: string[]) {
  return [...lines].sort((a, b) => lots.indexOf(a.category) - lots.indexOf(b.category))
}

export function useQuoteDraft(quote: Quote) {
  const { notify } = useToast()
  const form = useForm<EditorForm>({ resolver: zodResolver(editorSchema), defaultValues: toForm(quote) })
  const { control, getValues } = form
  const values = useWatch({ control }) as EditorForm
  const snapshot = JSON.stringify(values)
  const [lastSaved, setLastSaved] = useState(snapshot)
  const [failed, setFailed] = useState<string | null>(null)
  const dirty = lastSaved !== snapshot
  const { mutateAsync, isPending, error } = useApiMutation<Quote, EditorForm>(
    (v) => ({
      path: `/quotes/${quote.id}`,
      method: 'PUT',
      body: {
        ...v,
        valid_until: v.valid_until || null,
        proposed_start: v.proposed_start || null,
        proposed_end: v.proposed_end || null,
        notes: v.notes.trim() || null,
        lines: orderedLines(v.lines, v.lots).map((l) => ({
          ...l,
          service_id: l.service_id || null,
          custom_unit: !QUOTE_UNITS.some((u) => u === l.unit),
        })),
      },
    }),
    { setData: (q) => keys.quote(q.id), invalidate: [keys.quoteLists, keys.demand(quote.request_id)] },
  )

  // Attendre la fin de l'envoi en cours et conserver les saisies plus récentes.
  const save = useCallback(
    async (v: EditorForm, manual: boolean) => {
      if (isPending) return
      try {
        await mutateAsync(v)
        setLastSaved(snapshot)
        setFailed(null)
        if (manual) notify('Devis enregistré.')
      } catch {
        setFailed(snapshot)
      }
    },
    [mutateAsync, notify, isPending, snapshot],
  )
  useEffect(() => {
    if (!dirty || failed === snapshot || isPending) return
    const timer = window.setTimeout(() => {
      const parsed = editorSchema.safeParse(getValues())
      if (parsed.success) void save(parsed.data, false)
    }, 1400)
    return () => window.clearTimeout(timer)
  }, [dirty, failed, snapshot, isPending, getValues, save])

  useEffect(() => {
    if (!dirty && !isPending) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, isPending])
  return { form, values, dirty, isPending, save, error: error ? errorMessage(error) : null }
}
