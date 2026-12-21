import { ArrowDown, ArrowUp, ChevronDown, Copy, GripVertical, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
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
        {!filtered.length && <p>Aucune prestation trouvée. Vous pouvez ajouter une ligne libre.</p>}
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
    <div className="grid min-w-0 gap-3 2xl:grid-cols-[12rem_minmax(0,1fr)]">
      <nav aria-label="Lots du devis" className="flex flex-col gap-2 2xl:row-span-4">
        <h3 className="font-semibold">Lots du devis</h3>
        {lots.map((name) => (
          <Button
            key={name}
            variant={target === name ? 'primary' : 'secondary'}
            aria-pressed={target === name}
            className="h-auto flex-col items-start text-left"
            onClick={() => {
              setActive(name)
              expand(name)
            }}
          >
            <span>{name}</span>
            <span>{formatQuoteAr(quoteTotal(lines.filter((line) => line.category === name)))} HT</span>
          </Button>
        ))}
      </nav>
      <div className="flex flex-wrap items-end gap-2">
        <Select
          label="Lot actif"
          value={target}
          onChange={(e) => setActive(e.target.value)}
          options={lots.map((value) => ({ value, label: value }))}
          className="max-w-full"
        />
        <Button
          variant="secondary"
          icon={<Plus className="size-4" />}
          onClick={() => addLines([newLine(target)])}
        >
          Ajouter une ligne
        </Button>
        <Button
          variant="secondary"
          aria-expanded={panel === 'catalog'}
          onClick={() => setPanel(panel === 'catalog' ? null : 'catalog')}
        >
          Catalogue
        </Button>
        <Button
          variant="secondary"
          aria-expanded={panel === 'ml'}
          onClick={() => setPanel(panel === 'ml' ? null : 'ml')}
        >
          Comparer les estimations
        </Button>
        <Button variant="plain" onClick={() => setEditing('')}>
          Ajouter un lot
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
      <div className={panel ? 'grid gap-4 xl:grid-cols-[minmax(0,1fr)_23rem]' : 'grid min-w-0'}>
        {panel && (
          <aside className="rounded-card border-separator max-h-[75dvh] self-start overflow-auto border p-4 xl:sticky xl:top-24 xl:col-start-2 xl:row-start-1">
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
                <Alert>Catalogue indisponible. La saisie libre reste possible.</Alert>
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
          </aside>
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
                className="rounded-card border-separator min-w-0 border"
              >
                <div className="bg-surface-2 rounded-card flex flex-wrap items-center gap-1 px-2 py-1">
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
                  <Button
                    size="sm"
                    variant="plain"
                    aria-label={'Ajouter dans ' + name}
                    onClick={() => {
                      setActive(name)
                      expand(name)
                      append(newLine(name), { shouldFocus: false })
                    }}
                  >
                    <Plus className="size-4" />
                  </Button>
                  <Button variant="plain" size="sm" onClick={() => setEditing(name)}>
                    Renommer
                  </Button>
                  <Button
                    variant="plain"
                    size="sm"
                    aria-label={'Monter ' + name}
                    disabled={!i}
                    onClick={() => shift(i, -1)}
                  >
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button
                    variant="plain"
                    size="sm"
                    aria-label={'Descendre ' + name}
                    disabled={i === lots.length - 1}
                    onClick={() => shift(i, 1)}
                  >
                    <ArrowDown className="size-4" />
                  </Button>
                  <Button
                    variant="plain"
                    size="sm"
                    aria-label={'Dupliquer ' + name}
                    onClick={() => {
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
                    }}
                  >
                    <Copy className="size-4" />
                  </Button>
                  <Button
                    variant="destructive-plain"
                    size="sm"
                    disabled={lots.length === 1}
                    aria-label={'Supprimer ' + name}
                    onClick={() => setDeleting(name)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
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
                        : 'Saisie libre'
                    return (
                      <li
                        key={fields[index]?.id}
                        className="@container p-3"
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
                          <Button
                            variant="plain"
                            size="sm"
                            aria-label={'Monter la ligne ' + String(ordinal)}
                            disabled={previous === undefined}
                            onClick={() => previous !== undefined && move(index, previous)}
                          >
                            <ArrowUp className="size-4" />
                          </Button>
                          <Button
                            variant="plain"
                            size="sm"
                            aria-label={'Descendre la ligne ' + String(ordinal)}
                            disabled={next === undefined}
                            onClick={() => next !== undefined && move(index, next)}
                          >
                            <ArrowDown className="size-4" />
                          </Button>
                          <Button
                            variant="plain"
                            size="sm"
                            aria-label={'Dupliquer la ligne ' + String(ordinal)}
                            onClick={() => insert(index + 1, duplicate(line), { shouldFocus: false })}
                          >
                            <Copy className="size-4" />
                          </Button>
                          <Button
                            variant="destructive-plain"
                            size="sm"
                            aria-label={'Retirer la ligne ' + String(ordinal)}
                            onClick={() => setDeletingLine(fields[index]?.id ?? null)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                        <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-[2fr_0.7fr_1fr_1.25fr_1fr_0.8fr_1.2fr]">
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
                          <div className="self-center text-right">
                            <span className="text-label-2 text-footnote">Total HT</span>
                            <strong className="block tabular-nums">
                              {Number.isFinite(line.quantity * line.unit_price)
                                ? formatQuoteAr(netAmount(line))
                                : 'À compléter'}
                            </strong>
                          </div>
                        </div>
                        <div className="mt-2 grid gap-2 @2xl:grid-cols-[2fr_1fr_1fr]">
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
                        </div>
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
        description="La prestation sera retirée et les montants du devis seront recalculés."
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
