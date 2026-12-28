import { formatNumber } from '../business/labels'
import { MoreOptions } from '../planning/MoreOptions'
import { Dropdown } from '@/components/ui/Dropdown'
import {
  Ellipsis,
  Pencil,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useFieldArray, type UseFormReturn } from 'react-hook-form'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { QUOTE_UNITS } from '../business/labels'
import { useServices } from '../business/queries'
import type { Quote, Service } from '../business/types'
import { formatQuoteAr, netAmount, quoteTotal } from './amounts'
import { newLine, type DraftLine, type EditorForm } from './useQuoteDraft'
import { QuoteSuggestions } from './QuoteSuggestions'

function fromService(lot: string, s: Service): DraftLine {
  return {
    ...newLine(lot),
    service_id: s.id,
    designation: s.designation,
    unit: s.unit,
    unit_price: s.unit_price,
  }
}

function Catalog({ services, insert }: { services: Service[]; insert: (items: Service[]) => void }) {
  const [term, setTerm] = useState('')
  const [category, setCategory] = useState('')
  const [selection, setSelection] = useState<string[]>([])
  const filtered = services.filter(
    (s) =>
      (!category || s.category === category) &&
      s.designation.toLocaleLowerCase('fr').includes(term.trim().toLocaleLowerCase('fr')),
  )
  return (
    <div className="grid gap-3">
      <Input
        label="Rechercher une prestation"
        type="search"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      <Select
        label="Catégorie du catalogue"
        placeholder="Toutes les catégories"
        options={[...new Set(services.map((s) => s.category))].map((value) => ({ value, label: value }))}
        value={category}
        onChange={(e) => setCategory(e.target.value)}
      />
      <div className="divide-separator max-h-72 divide-y overflow-auto">
        {filtered.map((s) => (
          <label key={s.id} className="flex cursor-pointer gap-3 py-3">
            <input
              type="checkbox"
              checked={selection.includes(s.id)}
              onChange={(e) =>
                setSelection(e.target.checked ? [...selection, s.id] : selection.filter((id) => id !== s.id))
              }
            />
            <span>
              {s.designation}
              <span className="text-label-2 text-footnote block">
                {s.category} · {formatQuoteAr(s.unit_price)} / {s.unit}
              </span>
            </span>
          </label>
        ))}
        {!filtered.length && <p>Rien à ce nom. Ajoutez une ligne libre.</p>}
      </div>
      <Button
        disabled={!selection.length}
        onClick={() => insert(services.filter((s) => selection.includes(s.id)))}
      >
        Insérer la sélection ({selection.length})
      </Button>
    </div>
  )
}

function LotName({
  lots,
  initial,
  accept,
  cancel,
}: {
  lots: string[]
  initial: string
  accept: (name: string) => void
  cancel: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const name = draft.trim()
  const taken = lots.some((l) => l !== initial && l.toLocaleLowerCase() === name.toLocaleLowerCase())
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Input
        label="Nom du lot"
        maxLength={60}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        error={taken ? 'Ce lot existe déjà.' : undefined}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (name && !taken) accept(name)
          }
        }}
      />
      <Button disabled={!name || taken} onClick={() => accept(name)}>
        Valider le nom
      </Button>
      <Button variant="plain" onClick={cancel}>
        Annuler
      </Button>
    </div>
  )
}

/** Réglages rarement utiles d’une ligne, repliés ; une remise reste annoncée. */
function LineOptions({
  summary,
  invalid,
  children,
}: {
  summary?: string
  invalid: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-3">
      <MoreOptions
        title={summary ? `Plus d’options · ${summary}` : undefined}
        open={open || invalid}
        onToggle={() => setOpen(!open)}
      >
        {children}
      </MoreOptions>
    </div>
  )
}

// Une copie ne peut pas imputer deux fois la même quantité globale.
function duplicate(line: DraftLine) {
  return line.prediction_id
    ? { ...line, prediction_id: null, prediction_code: null, quantity: NaN }
    : { ...line }
}

export function EditableLots({
  form,
  values,
  quote,
}: {
  form: UseFormReturn<EditorForm>
  values: EditorForm
  quote: Quote
}) {
  const {
    control,
    setValue,
    register,
    formState: { errors },
  } = form
  const { fields, append, insert, remove, move } = useFieldArray({ control, name: 'lines' })
  const { lots, lines } = values
  const services = useServices()
  const [panel, setPanel] = useState<'catalog' | 'ml' | null>(null)
  const [active, setActive] = useState(lots[0] ?? '')
  const target = lots.includes(active) ? active : (lots[0] ?? '')
  const [collapsed, setCollapsed] = useState<string[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [deletingLine, setDeletingLine] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const setLots = (items: string[]) => setValue('lots', items, { shouldDirty: true })
  const expand = (name: string) => setCollapsed((prev) => prev.filter((l) => l !== name))
  const addLines = (items: DraftLine[]) => {
    expand(target)
    append(items, { shouldFocus: false })
    setPanel(null)
  }
  const shift = (index: number, offset: number) => {
    const next = lots.slice()
    next.splice(index + offset, 0, ...next.splice(index, 1))
    setLots(next)
  }
  const assign = (index: number, lot: string) => {
    setValue(`lines.${index}.category`, lot, { shouldDirty: true })
    expand(lot)
  }

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          Lots du devis <span className="text-label-2 text-footnote">({lots.length})</span>
        </h3>
        <Button variant="plain" size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('')}>
          Ajouter un lot
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          label="Lot actif"
          hideLabel
          value={target}
          onChange={(e) => {
            setActive(e.target.value)
            expand(e.target.value)
            setEditing(null)
          }}
          options={lots.map((value, i) => ({
            value,
            label: `${i + 1}. ${value}`,
          }))}
          className="max-w-full min-w-0 flex-1 max-sm:basis-full"
        />
        <Button icon={<Plus className="size-4" />} onClick={() => addLines([newLine(target)])}>
          Ajouter une ligne
        </Button>
        <Button
          size="sm"
          variant="plain"
          aria-expanded={panel === 'catalog'}
          onClick={() => setPanel(panel === 'catalog' ? null : 'catalog')}
        >
          Catalogue
        </Button>
        <Button
          size="sm"
          variant="plain"
          aria-expanded={panel === 'ml'}
          onClick={() => setPanel(panel === 'ml' ? null : 'ml')}
        >
          Comparer les estimations
        </Button>
      </div>
      {editing === '' && (
        <LotName
          lots={lots}
          initial=""
          accept={(name) => {
            setLots([...lots, name])
            setActive(name)
            setEditing(null)
          }}
          cancel={() => setEditing(null)}
        />
      )}
      {errors.lines?.root?.message && <Alert>{errors.lines.root.message}</Alert>}
      <div className="grid min-w-0 gap-6">
        {panel && (
          <section
            aria-label={panel === 'catalog' ? 'Catalogue' : 'Estimations'}
            className="border-separator max-h-[75dvh] overflow-auto border-y py-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <strong>
                {panel === 'catalog' ? 'Catalogue' : 'Estimations'} · {target}
              </strong>
              <Button size="sm" variant="plain" onClick={() => setPanel(null)}>
                Fermer
              </Button>
            </div>
            {panel === 'catalog' ? (
              services.isError ? (
                <Alert>Le catalogue ne répond pas. Ajoutez une ligne libre.</Alert>
              ) : services.isPending ? (
                <p>Chargement…</p>
              ) : (
                <Catalog
                  services={services.data}
                  insert={(items) => addLines(items.map((s) => fromService(target, s)))}
                />
              )
            ) : (
              <QuoteSuggestions
                quote={quote}
                values={values}
                target={target}
                apply={(items, changes) => {
                  for (const { index, line } of changes)
                    setValue(`lines.${index}`, line, { shouldDirty: true })
                  if (items.length) addLines(items)
                  else setPanel(null)
                }}
              />
            )}
          </section>
        )}
        <div className="grid min-w-0 gap-2 self-start">
          <datalist id="quote-units">
            {QUOTE_UNITS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          {lots.map((name, i) => {
            const own = lines.flatMap((line, index) => (line.category === name ? [index] : []))
            const visible = !collapsed.includes(name) || own.some((index) => !!errors.lines?.[index])
            const subtotal = quoteTotal(lines.filter((l) => l.category === name))
            const first = lines.filter((l) => lots.indexOf(l.category) < i).length
            return (
              <section
                key={name}
                hidden={name !== target && !own.some((index) => !!errors.lines?.[index])}
                className="min-w-0"
              >
                <div className="border-separator flex flex-wrap items-center gap-1 border-b py-1">
                  <button
                    type="button"
                    aria-expanded={visible}
                    className="mr-auto flex items-center gap-2 py-2 text-left break-all"
                    onClick={() => (visible ? setCollapsed([...collapsed, name]) : expand(name))}
                  >
                    <ChevronDown className={visible ? 'size-4' : 'size-4 -rotate-90'} />
                    <strong>
                      {i + 1}. {name}
                    </strong>
                    <span className="text-label-2">({own.length})</span>
                  </button>
                  <strong className="mr-2 tabular-nums">{formatQuoteAr(subtotal)} HT</strong>
                  <Dropdown
                    floating
                    label={`Actions du lot ${name}`}
                    trigger={<Ellipsis className="size-5" />}
                    items={[
                      {
                        label: 'Renommer',
                        icon: <Pencil className="size-4" />,
                        onSelect: () => setEditing(name),
                      },
                      {
                        label: 'Dupliquer',
                        icon: <Copy className="size-4" />,
                        onSelect: () => {
                          let n = 2
                          let copy
                          do {
                            copy = name.slice(0, 52) + ' (' + String(n++) + ')'
                          } while (lots.includes(copy))
                          setLots([...lots, copy])
                          setActive(copy)
                          if (own.length)
                            append(
                              lines
                                .filter((l) => l.category === name)
                                .map((l) => ({ ...duplicate(l), category: copy })),
                              { shouldFocus: false },
                            )
                        },
                      },
                      {
                        label: 'Monter',
                        icon: <ArrowUp className="size-4" />,
                        disabled: !i,
                        onSelect: () => shift(i, -1),
                        separated: true,
                      },
                      {
                        label: 'Descendre',
                        icon: <ArrowDown className="size-4" />,
                        disabled: i === lots.length - 1,
                        onSelect: () => shift(i, 1),
                      },
                      {
                        label: 'Supprimer le lot',
                        icon: <Trash2 className="size-4" />,
                        disabled: lots.length === 1,
                        destructive: true,
                        separated: true,
                        onSelect: () => setDeleting(name),
                      },
                    ]}
                  />
                </div>
                {editing === name && (
                  <LotName
                    initial={name}
                    lots={lots}
                    accept={(value) => {
                      for (const index of own) assign(index, value)
                      setLots(lots.map((l) => (l === name ? value : l)))
                      if (name === target) setActive(value)
                      setEditing(null)
                    }}
                    cancel={() => setEditing(null)}
                  />
                )}
                <ol hidden={!visible} className="divide-separator divide-y">
                  {own.map((index, pos) => {
                    const line = lines[index]
                    if (!line) return null
                    const ordinal = first + pos + 1
                    const err = errors.lines?.[index]
                    const previous = own[pos - 1],
                      next = own[pos + 1]
                    const path = `lines.${index}` as const
                    const source = line.prediction_id
                      ? 'Quantité issue d’une estimation'
                      : line.service_id
                        ? 'Prestation du catalogue'
                        : null
                    return (
                      <li
                        key={fields[index]?.id}
                        className="@container pt-5 pb-1"
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault()
                          const origin = fields.findIndex(
                            (f) => f.id === event.dataTransfer.getData('application/x-iolty-quote'),
                          )
                          if (origin >= 0 && origin !== index) {
                            assign(origin, name)
                            move(origin, index)
                          }
                        }}
                      >
                        <div className="text-footnote mb-2 flex flex-wrap items-center gap-1">
                          <span
                            draggable
                            onDragStart={(e) =>
                              e.dataTransfer.setData('application/x-iolty-quote', fields[index]?.id ?? '')
                            }
                            className="flex cursor-grab items-center gap-1"
                          >
                            <GripVertical className="size-4" />
                            Ligne {ordinal}
                          </span>
                          <span className="text-label-2 mr-auto">{source}</span>
                          {line.prediction_id && (
                            <Button
                              size="sm"
                              variant="plain"
                              onClick={() => {
                                setValue(`${path}.prediction_id`, null)
                                setValue(`${path}.prediction_code`, null)
                                setValue(`${path}.quantity`, NaN)
                              }}
                            >
                              Saisir une autre unité
                            </Button>
                          )}
                          <Dropdown
                            floating
                            label={`Actions de la ligne ${ordinal}`}
                            trigger={<Ellipsis className="size-5" />}
                            items={[
                              {
                                label: 'Dupliquer',
                                icon: <Copy className="size-4" />,
                                onSelect: () => insert(index + 1, duplicate(line), { shouldFocus: false }),
                              },
                              {
                                label: 'Monter',
                                icon: <ArrowUp className="size-4" />,
                                disabled: previous === undefined,
                                onSelect: () => {
                                  if (previous !== undefined) move(index, previous)
                                },
                              },
                              {
                                label: 'Descendre',
                                icon: <ArrowDown className="size-4" />,
                                disabled: next === undefined,
                                onSelect: () => {
                                  if (next !== undefined) move(index, next)
                                },
                              },
                              {
                                label: 'Retirer la ligne',
                                icon: <Trash2 className="size-4" />,
                                destructive: true,
                                separated: true,
                                onSelect: () => setDeletingLine(fields[index]?.id ?? null),
                              },
                            ]}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-[2.6fr_0.8fr_1fr_1.2fr_1.2fr]">
                          <Input
                            className="col-span-2 @3xl:col-span-1"
                            label="Désignation"
                            error={err?.designation?.message}
                            {...register(`${path}.designation`)}
                          />
                          <Input
                            label="Unité"
                            list="quote-units"
                            readOnly={!!line.prediction_id}
                            error={err?.unit?.message}
                            {...register(`${path}.unit`)}
                          />
                          <Input
                            label="Quantité"
                            type="number"
                            step="0.001"
                            error={err?.quantity?.message}
                            {...register(`${path}.quantity`, { valueAsNumber: true })}
                          />
                          <Input
                            label="Prix unitaire (Ar)"
                            type="number"
                            step="0.01"
                            error={err?.unit_price?.message}
                            {...register(`${path}.unit_price`, { valueAsNumber: true })}
                          />
                          <div className="self-center text-right">
                            <span className="text-label-2 text-footnote">Total HT</span>
                            <strong className="block tabular-nums">
                              {Number.isFinite(line.quantity * line.unit_price)
                                ? formatQuoteAr(netAmount(line))
                                : 'À compléter'}
                            </strong>
                          </div>
                        </div>
                        <LineOptions
                          summary={
                            line.discount_value
                              ? `remise de ${
                                  line.discount_kind === 'amount'
                                    ? formatQuoteAr(line.discount_value)
                                    : formatNumber(line.discount_value) + ' %'
                                }`
                              : undefined
                          }
                          invalid={!!err?.discount_value}
                        >
                          <div className="grid gap-3 @2xl:grid-cols-2">
                            <Input
                              label="Description technique"
                              maxLength={1000}
                              {...register(`${path}.description`)}
                            />
                            <Select
                              label="Lot"
                              value={name}
                              options={lots.map((value) => ({ value, label: value }))}
                              onChange={(e) => assign(index, e.target.value)}
                            />
                            <Select
                              label="Prestation du catalogue"
                              placeholder="Saisie libre"
                              value={line.service_id}
                              options={(services.data ?? [])
                                .filter((s) => !line.prediction_id || s.unit === line.unit)
                                .map((s) => ({
                                  value: s.id,
                                  label: s.designation + ' · ' + formatQuoteAr(s.unit_price),
                                }))}
                              onChange={(e) => {
                                const service = services.data?.find((s) => s.id === e.target.value)
                                setValue(`${path}.service_id`, service?.id ?? '', { shouldDirty: true })
                                if (!service) return
                                setValue(`${path}.designation`, service.designation)
                                setValue(`${path}.unit`, service.unit)
                                setValue(`${path}.unit_price`, service.unit_price)
                              }}
                            />
                            <div className="grid grid-cols-[2fr_1fr] gap-3">
                              <Input
                                label="Remise ligne"
                                type="number"
                                step="0.01"
                                min="0"
                                error={err?.discount_value?.message}
                                {...register(`${path}.discount_value`, { valueAsNumber: true })}
                              />
                              <Select
                                label="En"
                                options={[
                                  { value: 'percent', label: '%' },
                                  { value: 'amount', label: 'Ar' },
                                ]}
                                {...register(`${path}.discount_kind`)}
                              />
                            </div>
                          </div>
                        </LineOptions>
                      </li>
                    )
                  })}
                </ol>
              </section>
            )
          })}
        </div>
      </div>
      <ConfirmDialog
        open={deletingLine !== null}
        destructive
        title="Supprimer cette prestation ?"
        description="Le total du devis sera recalculé."
        confirmLabel="Supprimer la prestation"
        onClose={() => setDeletingLine(null)}
        onConfirm={() => {
          const index = fields.findIndex((field) => field.id === deletingLine)
          if (index >= 0) remove(index)
          setDeletingLine(null)
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        destructive
        title="Supprimer le lot ?"
        description={`Le lot « ${deleting} » et ses ${lines.filter((l) => l.category === deleting).length} prestations seront retirés du brouillon.`}
        confirmLabel="Supprimer"
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          remove(lines.flatMap((l, i) => (l.category === deleting ? [i] : [])))
          setLots(lots.filter((l) => l !== deleting))
          setDeleting(null)
        }}
      />
    </div>
  )
}
