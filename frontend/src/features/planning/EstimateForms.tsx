import { useState, type SyntheticEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { errorMessage } from '@/lib/forms'
import { formatNumber } from '../business/labels'
import { AiMaterialsTable, AiNotices } from '../ai/AiResultParts'
import { modelAvailable } from './estimateEligibility'
import {
  MONTHS,
  optionalNumber,
  toOptions,
  type AiCatalog,
  type AiStageResult,
  type AiTaskResult,
} from '../ai/types'

type Values = Record<string, string>
type ToolProps = {
  stageCode?: string
  planned?: { target_quantity?: number | null; unit?: string | null }
  catalog: AiCatalog
  defaults: Values
  onEdit?: () => void
  predict: (body: {
    kind: 'task' | 'stage'
    parameters: Record<string, unknown>
  }) => Promise<AiTaskResult | AiStageResult>
}
const useValues = (initial: Values) => {
  const [values, setValues] = useState(initial)
  const set = (name: string) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [name]: e.target.value }))
  return { values, setValues, set }
}

export function TaskTool({ catalog, defaults, predict, onEdit, planned, stageCode }: ToolProps) {
  const [expanded, setExpanded] = useState(false)
  const plannedUnit = planned?.unit
    ?.trim()
    .replace('m3', 'm³')
    .replace('m2', 'm²')
    .replace(/^point$/, 'points')
  const optionsFor = (type: string) => {
    const stages = catalog.task_stages[type] ?? []
    const materials = catalog.task_materials[type] ?? []
    const unit = catalog.task_units[type]
    const quantity =
      planned?.target_quantity && unit && plannedUnit === unit ? String(planned.target_quantity) : ''
    return {
      work_quantity:
        quantity ||
        (!planned?.target_quantity && type === defaults.task_type ? defaults.work_quantity : undefined) ||
        (planned ? '' : '10'),
      stage_code:
        stageCode && stages.includes(stageCode)
          ? stageCode
          : type === defaults.task_type && defaults.stage_code && stages.includes(defaults.stage_code)
            ? defaults.stage_code
            : stages.length === 1
              ? (stages[0] ?? '')
              : planned
                ? ''
                : (stages[0] ?? ''),
      material_type:
        type === defaults.task_type && defaults.material_type && materials.includes(defaults.material_type)
          ? defaults.material_type
          : materials.length === 1
            ? (materials[0] ?? '')
            : '',
    }
  }
  const initial = optionsFor(defaults.task_type ?? '')
  const { values, setValues, set } = useValues({
    task_type: '',

    workers: '6',
    hours_per_day: '8',
    ...defaults,
    ...initial,
  })
  const [result, setResult] = useState<AiTaskResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const task = values.task_type ?? 'T03'
  const unit = catalog.task_units[task] ?? ''

  const unsupported =
    values.engine === 'v03' &&
    task === 'T03' &&
    values.stage_code === 'E03' &&
    !!values.material_type &&
    values.material_type !== 'béton armé M25'
  const missingModel =
    values.engine !== 'v03'
      ? !modelAvailable(catalog, 'ML05')
        ? 'ML05'
        : catalog.ml06_tasks.includes(task) && !modelAvailable(catalog, 'ML06')
          ? 'ML06'
          : null
      : null
  const suggested = optionsFor(task)
  const onTask = (e: { target: { value: string } }) => {
    const t = e.target.value
    setValues((v) => ({
      ...v,
      task_type: t,
      ...optionsFor(t),
    }))
    setResult(null)
  }

  const onSubmit = async (e: SyntheticEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setResult(
        (await predict({
          kind: 'task',
          parameters: {
            ...(values.engine === 'v03' ? { engine: 'v03' } : {}),
            task_type: task,
            material_type: values.material_type,
            stage_code: values.stage_code,
            work_quantity: Number(values.work_quantity),
            workers: Number(values.workers),
            hours_per_day: Number(values.hours_per_day),
          },
        })) as AiTaskResult,
      )
    } catch (err) {
      setResult(null)
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-w-0">
      <form
        onInvalidCapture={() => setExpanded(true)}
        onChange={() => {
          setResult(null)
          onEdit?.()
        }}
        onSubmit={(e) => void onSubmit(e)}
        className="flex flex-col gap-4"
      >
        <div>
          <h2 className="text-headline font-semibold">Une tâche : main-d’œuvre et matériaux</h2>
          <p className="text-footnote text-label-2">
            Modèles ML05 (heures de travail) et ML06 (matériaux consommés). Vérifiez la quantité, l’effectif
            et les heures par jour avant le calcul.
          </p>
        </div>
        {error ? <Alert>{error}</Alert> : null}
        {planned?.target_quantity && unit && plannedUnit !== unit ? (
          <Alert tone="warning">
            La tâche est prévue en {planned.unit || 'unité non renseignée'}. Saisissez la quantité en {unit}{' '}
            pour ce modèle.
          </Alert>
        ) : null}
        <div className="bg-surface-2 text-footnote flex flex-col gap-1 rounded-2xl p-4 wrap-anywhere">
          <h3 className="text-body mb-1 font-semibold tracking-tight">Données de la tâche</h3>
          {task && (
            <p>
              {[catalog.tasks[task], values.material_type, catalog.stages[values.stage_code ?? '']]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          <p>
            {values.work_quantity && unit ? values.work_quantity + ' ' + unit + ' · ' : ''}
            {values.workers} ouvriers · {values.hours_per_day} h/jour
          </p>
          {!defaults.workers && <p>Effectif proposé par défaut, à confirmer.</p>}
          <Button
            type="button"
            variant="plain"
            size="sm"
            className="min-h-11 max-w-full self-start px-0! whitespace-normal! max-md:h-auto!"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Réduire' : 'Vérifier et modifier les paramètres'}
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div hidden={!expanded && !!defaults.task_type}>
            <Select
              label="Type de tâche du modèle"
              placeholder="Choisir le type de travaux"
              required
              options={toOptions(catalog.tasks)}
              value={task}
              onChange={onTask}
            />
          </div>
          <div hidden={!unsupported && !expanded && !(!!task && !suggested.material_type)}>
            <Select
              label="Matériau ou ouvrage"
              placeholder="Choisir le matériau"
              required
              options={(catalog.task_materials[task] ?? []).map((m) => ({ value: m, label: m }))}
              value={values.material_type}
              onChange={set('material_type')}
            />
          </div>
          <div hidden={!expanded && !(!!task && !suggested.stage_code)}>
            <Select
              label="Type d’étape du modèle"
              placeholder="Choisir le type d’étape"
              required
              options={(catalog.task_stages[task] ?? []).map((s) => ({
                value: s,
                label: catalog.stages[s] ?? s,
              }))}
              value={values.stage_code}
              onChange={set('stage_code')}
            />
          </div>
          <div hidden={!expanded && !(!!task && !suggested.work_quantity)}>
            <Input
              label={`Quantité de travaux (${unit})`}
              type="number"
              inputMode="decimal"
              min={unit === 'points' ? 1 : 0.01}
              max={10_000_000}
              step={unit === 'points' ? 1 : 'any'}
              required
              value={values.work_quantity}
              onChange={set('work_quantity')}
            />
          </div>
          <div hidden={!expanded && !(!defaults.workers || Number(defaults.workers) > 200)}>
            <Input
              label="Ouvriers dans l’équipe"
              type="number"
              min={1}
              max={200}
              required
              value={values.workers}
              onChange={set('workers')}
            />
          </div>
          <div hidden={!expanded}>
            <Input
              label="Heures de travail par jour"
              type="number"
              min={1}
              max={12}
              step={0.5}
              required
              value={values.hours_per_day}
              onChange={set('hours_per_day')}
            />
          </div>
        </div>
        <Select
          label="Modèle d’estimation"
          options={[
            { value: 'legacy', label: 'Référence' },
            { value: 'v03', label: 'V03 · expérimental (données synthétiques)' },
          ]}
          value={values.engine ?? 'legacy'}
          onChange={set('engine')}
          disabled={busy}
        />
        <div>
          {unsupported && (
            <Alert tone="warning">
              V03 ne couvre que le béton armé M25 pour cette tâche en E03. Vérifiez le matériau ou choisissez
              la référence.
            </Alert>
          )}
          {missingModel && (
            <Alert tone="warning">Modèle {missingModel} indisponible : estimation impossible.</Alert>
          )}
          <Button
            className="rounded-full!"
            type="submit"
            disabled={unsupported || !!missingModel}
            fullWidth
            loading={busy}
          >
            Estimer la tâche
          </Button>
        </div>
      </form>
      {result ? (
        <div className="border-separator mt-6 flex flex-col gap-6 border-t pt-6">
          <MetricGrid label="Résultat pour la tâche">
            <MetricCard label="Main-d’œuvre" value={`${formatNumber(result.labour_hours)} h`} />
            <MetricCard
              label="Durée avec cette équipe"
              value={`${formatNumber(result.duration_days)} jours`}
              detail={`${values.workers} ouvriers × ${values.hours_per_day} h/jour`}
            />
          </MetricGrid>
          {result.materials ? (
            <AiMaterialsTable materials={result.materials} caption="Matériaux consommés" />
          ) : (
            <p className="text-body text-label-2">
              Pas d’estimation de matériaux pour cette tâche (non couverte par ML06).
            </p>
          )}
          <AiNotices warnings={result.warnings} notice={result.notice} />
        </div>
      ) : null}
    </div>
  )
}

const QUANTITIES: [string, string][] = [
  ['quantity_m3', 'Volume (m³)'],
  ['quantity_m2', 'Surface (m²)'],
  ['quantity_kg', 'Acier (kg)'],
  ['quantity_m', 'Longueur (m)'],
  ['quantity_point', 'Points électriques'],
]

export function StageTool({ catalog, defaults, predict, onEdit }: ToolProps) {
  const [expanded, setExpanded] = useState(false)
  const { values, set } = useValues({
    stage_code: '',
    tasks: '3',
    quantity_m3: '0',
    quantity_m2: '0',
    quantity_kg: '0',
    quantity_m: '0',
    quantity_point: '0',
    surface_m2: '120',
    num_floors: '1',
    building_type: 'maison_individuelle',
    region: 'Analamanga',
    start_year: String(new Date().getFullYear()),
    start_month: '',
    ...defaults,
  })
  const [result, setResult] = useState<AiStageResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const missingModel = values.engine !== 'v03' && !modelAvailable(catalog, 'ML04') ? 'ML04' : null

  const onSubmit = async (e: SyntheticEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body: Record<string, unknown> = {
      ...(values.engine === 'v03' ? { engine: 'v03' } : {}),
      stage_code: values.stage_code,
      tasks: Number(values.tasks),
      surface_m2: Number(values.surface_m2),
      num_floors: Number(values.num_floors),
      building_type: values.building_type,
      region: values.region,
      start_year: optionalNumber(values.start_year ?? ''),
      start_month: optionalNumber(values.start_month ?? ''),
    }
    for (const [name] of QUANTITIES) body[name] = optionalNumber(values[name] ?? '') ?? 0
    try {
      setResult(await predict({ kind: 'stage', parameters: body }))
    } catch (err) {
      setResult(null)
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-w-0">
      <form
        onInvalidCapture={() => setExpanded(true)}
        onChange={() => {
          setResult(null)
          onEdit?.()
        }}
        onSubmit={(e) => void onSubmit(e)}
        className="flex flex-col gap-4"
      >
        <div>
          <h2 className="text-headline font-semibold">Une étape : durée</h2>
          <p className="text-footnote text-label-2">
            Modèle ML04 · Les quantités prévues sont additionnées par unité, hors tâches parentes et
            archivées. Vérifiez les totaux avant le calcul.
          </p>
        </div>
        {error ? <Alert>{error}</Alert> : null}
        <div className="bg-surface-2 text-footnote flex flex-col gap-1 rounded-2xl p-4 wrap-anywhere">
          <h3 className="text-body mb-1 font-semibold tracking-tight">Données de l’étape</h3>
          <p>
            {[
              catalog.stages[values.stage_code ?? ''],
              values.tasks && values.tasks + (Number(values.tasks) > 1 ? ' tâches' : ' tâche'),
              values.surface_m2 && values.surface_m2 + ' m²',
              values.num_floors &&
                values.num_floors + (Number(values.num_floors) > 1 ? ' niveaux' : ' niveau'),
              values.region,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p>
            {QUANTITIES.filter(([key]) => Number(values[key]) > 0)
              .map(([key, label]) => label + ' · ' + (values[key] ?? ''))
              .join(' / ') || 'Aucune quantité renseignée. Complétez les données si nécessaire.'}
          </p>
          <Button
            type="button"
            variant="plain"
            size="sm"
            className="min-h-11 max-w-full self-start px-0! whitespace-normal! max-md:h-auto!"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Réduire' : 'Vérifier et modifier les paramètres'}
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div hidden={!expanded && !!defaults.stage_code}>
            <Select
              label="Type d’étape du modèle"
              placeholder="Choisir le type d’étape"
              required
              options={toOptions(catalog.stages)}
              value={values.stage_code}
              onChange={set('stage_code')}
            />
          </div>
          <div hidden={!expanded && !(Number(defaults.tasks) < 1 || Number(defaults.tasks) > 5)}>
            <Input
              label="Nombre de tâches de l’étape"
              type="number"
              min={1}
              max={5}
              hint="Modèle prévu pour 1 à 5 tâches ; une étape plus grande reste à planifier manuellement."
              required
              value={values.tasks}
              onChange={set('tasks')}
            />
          </div>
          {expanded &&
            QUANTITIES.map(([name, label]) => (
              <Input
                key={name}
                label={label}
                type="number"
                inputMode="decimal"
                min={0}
                max={name === 'quantity_point' ? 100_000 : name === 'quantity_kg' ? 10_000_000 : 1_000_000}
                step={name === 'quantity_point' ? 1 : 'any'}
                value={values[name]}
                onChange={set(name)}
              />
            ))}
          <div
            hidden={!expanded && !(Number(defaults.surface_m2) < 20 || Number(defaults.surface_m2) > 3000)}
          >
            <Input
              label="Surface bâtie totale (m²)"
              type="number"
              min={20}
              max={3000}
              step="any"
              required
              value={values.surface_m2}
              onChange={set('surface_m2')}
            />
          </div>
          <div hidden={!expanded && !(Number(defaults.num_floors) < 1 || Number(defaults.num_floors) > 5)}>
            <Input
              label="Nombre de niveaux"
              type="number"
              min={1}
              max={5}
              required
              value={values.num_floors}
              onChange={set('num_floors')}
            />
          </div>
          <div hidden={!expanded}>
            <Select
              label="Type de bâtiment"
              required
              options={toOptions(catalog.building_types)}
              value={values.building_type}
              onChange={set('building_type')}
            />
          </div>
          <div hidden={!expanded && catalog.regions.includes(defaults.region ?? '')}>
            <Select
              label="Région"
              required
              options={catalog.regions.map((r) => ({ value: r, label: r }))}
              value={values.region}
              onChange={set('region')}
            />
          </div>
          <div hidden={!expanded}>
            <Input
              label="Année de démarrage"
              type="number"
              min={2000}
              max={2035}
              value={values.start_year}
              onChange={set('start_year')}
            />
          </div>
          <div hidden={!expanded}>
            <Select
              label="Mois de démarrage"
              placeholder="Je ne sais pas"
              options={MONTHS}
              value={values.start_month}
              onChange={set('start_month')}
            />
          </div>
        </div>
        <Select
          label="Modèle d’estimation"
          options={[
            { value: 'legacy', label: 'Référence' },
            { value: 'v03', label: 'V03 · expérimental (données synthétiques)' },
          ]}
          value={values.engine ?? 'legacy'}
          onChange={set('engine')}
          disabled={busy}
        />
        <div>
          {missingModel && (
            <Alert tone="warning">Modèle {missingModel} indisponible : estimation impossible.</Alert>
          )}
          <Button className="rounded-full!" type="submit" disabled={!!missingModel} fullWidth loading={busy}>
            Estimer l’étape
          </Button>
        </div>
      </form>
      {result ? (
        <div className="border-separator mt-6 flex flex-col gap-4 border-t pt-6">
          <MetricGrid label="Résultat pour l’étape">
            <MetricCard
              label="Durée estimée de l’étape"
              value={`${formatNumber(result.duration_days)} jours`}
            />
          </MetricGrid>
          <AiNotices warnings={result.warnings} notice={result.notice} />
        </div>
      ) : null}
    </div>
  )
}
