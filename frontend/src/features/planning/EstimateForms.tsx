import { useState, type SyntheticEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { Select } from '@/components/ui/Select'
import { Card } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { errorMessage } from '@/lib/forms'
import { formatNumber } from '../business/labels'
import { AiMaterialsTable, AiNotices } from '../ai/AiResultParts'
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
  catalog: AiCatalog
  defaults: Values
  onEdit: () => void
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

export function TaskTool({ catalog, defaults, predict, onEdit }: ToolProps) {
  const { values, setValues, set } = useValues({
    task_type: '',
    material_type: '',
    stage_code: '',
    work_quantity: '10',
    workers: '6',
    hours_per_day: '8',
    ...defaults,
  })
  const [result, setResult] = useState<AiTaskResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const task = values.task_type ?? 'T03'
  const unit = catalog.task_units[task] ?? ''

  const onTask = (e: { target: { value: string } }) => {
    const t = e.target.value
    setValues((v) => ({
      ...v,
      task_type: t,
      material_type: catalog.task_materials[t]?.[0] ?? '',
      stage_code: catalog.task_stages[t]?.[0] ?? '',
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
    <Card>
      <form
        onChange={() => {
          setResult(null)
          onEdit()
        }}
        onSubmit={(e) => void onSubmit(e)}
        className="flex flex-col gap-4"
      >
        <div>
          <h2 className="text-headline font-semibold">Une tâche : main-d’œuvre et matériaux</h2>
          <p className="text-footnote text-label-2">
            Modèles ML05 (heures de travail) et ML06 (matériaux consommés).
          </p>
        </div>
        {error ? <Alert>{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Type de tâche du modèle"
            placeholder="Choisir le type de travaux"
            required
            options={toOptions(catalog.tasks)}
            value={task}
            onChange={onTask}
          />
          <Select
            label="Matériau ou ouvrage"
            placeholder="Choisir le matériau"
            required
            options={(catalog.task_materials[task] ?? []).map((m) => ({ value: m, label: m }))}
            value={values.material_type}
            onChange={set('material_type')}
          />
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
          <Input
            label={`Quantité de travaux (${unit})`}
            type="number"
            inputMode="decimal"
            min={0.01}
            step="any"
            required
            value={values.work_quantity}
            onChange={set('work_quantity')}
          />
          <Input
            label="Ouvriers dans l’équipe"
            type="number"
            min={1}
            max={200}
            required
            value={values.workers}
            onChange={set('workers')}
          />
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
        <div>
          <Button type="submit" loading={busy}>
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
    </Card>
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

  const onSubmit = async (e: SyntheticEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body: Record<string, unknown> = {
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
    <Card>
      <form
        onChange={() => {
          setResult(null)
          onEdit()
        }}
        onSubmit={(e) => void onSubmit(e)}
        className="flex flex-col gap-4"
      >
        <div>
          <h2 className="text-headline font-semibold">Une étape : durée</h2>
          <p className="text-footnote text-label-2">
            Modèle ML04. Indiquez la somme des quantités des tâches de l’étape, par unité.
          </p>
        </div>
        {error ? <Alert>{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Type d’étape du modèle"
            placeholder="Choisir le type d’étape"
            required
            options={toOptions(catalog.stages)}
            value={values.stage_code}
            onChange={set('stage_code')}
          />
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
          {QUANTITIES.map(([name, label]) => (
            <Input
              key={name}
              label={label}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={values[name]}
              onChange={set(name)}
            />
          ))}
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
          <Input
            label="Nombre de niveaux"
            type="number"
            min={1}
            max={5}
            hint="Modèle prévu pour 1 à 5 tâches ; une étape plus grande reste à planifier manuellement."
            required
            value={values.num_floors}
            onChange={set('num_floors')}
          />
          <Select
            label="Type de bâtiment"
            required
            options={toOptions(catalog.building_types)}
            value={values.building_type}
            onChange={set('building_type')}
          />
          <Select
            label="Région"
            required
            options={catalog.regions.map((r) => ({ value: r, label: r }))}
            value={values.region}
            onChange={set('region')}
          />
          <Input
            label="Année de démarrage"
            type="number"
            min={2000}
            max={2035}
            value={values.start_year}
            onChange={set('start_year')}
          />
          <Select
            label="Mois de démarrage"
            placeholder="Je ne sais pas"
            options={MONTHS}
            value={values.start_month}
            onChange={set('start_month')}
          />
        </div>
        <div>
          <Button type="submit" loading={busy}>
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
    </Card>
  )
}
