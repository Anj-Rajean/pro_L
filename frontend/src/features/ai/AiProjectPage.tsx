import { ArrowLeft } from 'lucide-react'
import { useState, type SyntheticEvent } from 'react'
import { Link } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { Select } from '@/components/ui/Select'
import { Card } from '@/components/ui/Settings'
import { Alert, ErrorState } from '@/components/ui/States'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'

import { formatAr, formatNumber } from '../business/labels'
import { AiMaterialsTable, AiNotices } from './AiResultParts'
import { useAiCatalog } from './queries'
import { MONTHS, OPTIONAL_FIELDS, optionalNumber, toOptions, type AiProjectResult } from './types'

const UNKNOWN = 'Je ne sais pas'

const INITIAL: Record<string, string> = {
  surface_m2: '120',
  num_floors: '1',
  building_type: 'maison_individuelle',
  region: 'Analamanga',
  start_year: String(new Date().getFullYear()),
  start_month: '',
  floor_height: '',
  wall_thickness_m: '0.22',
  ...Object.fromEntries(OPTIONAL_FIELDS.map((f) => [f.name, ''])),
}

/** Estimation d'un projet par les modèles ML01 (budget), ML02 (durée) et ML03 (matériaux). Publique, rien n'est enregistré. */
export function AiProjectPage() {
  const catalog = useAiCatalog()
  const [values, setValues] = useState(INITIAL)
  const [result, setResult] = useState<AiProjectResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (name: string) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [name]: e.target.value }))

  const onSubmit = async (e: SyntheticEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body: Record<string, unknown> = {
      surface_m2: Number(values.surface_m2),
      num_floors: Number(values.num_floors),
      building_type: values.building_type,
      region: values.region,
      start_year: optionalNumber(values.start_year ?? ''),
      start_month: optionalNumber(values.start_month ?? ''),
      floor_height: optionalNumber(values.floor_height ?? ''),
      wall_thickness_m: optionalNumber(values.wall_thickness_m ?? '') ?? 0.22,
    }
    for (const f of OPTIONAL_FIELDS) body[f.name] = values[f.name] || null
    try {
      setResult(await api<AiProjectResult>('/ai/project', { method: 'POST', body, auth: false }))
    } catch (err) {
      setResult(null)
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (catalog.isError) return <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
  const c = catalog.data
  const ready = c?.models.filter((m) => ['ML01', 'ML02', 'ML03'].includes(m.code)).every((m) => m.available)

  return (
    <div className="flex flex-col gap-6">
      <GridBackground />
      <Link
        to="/simulation"
        className="text-accent text-body flex items-center gap-1 hover:underline max-md:min-h-11"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Simulation classique
      </Link>
      <div>
        <h1 className="text-title3 sm:text-title2 font-bold">Estimation par intelligence artificielle</h1>
        <p className="text-body text-label-2 mt-1">
          Budget, durée et matériaux estimés par trois modèles d’apprentissage automatique. Seuls la surface,
          le nombre de niveaux, le type de bâtiment et la région sont obligatoires.
        </p>
      </div>
      <Alert tone="info" title="Fonction expérimentale">
        Les modèles ont été entraînés sur des données en majorité synthétiques. Les résultats donnent un ordre
        de grandeur et ne remplacent pas l’étude d’un ingénieur.
      </Alert>
      {c && !ready ? <Alert tone="warning">Les modèles ne sont pas installés sur ce serveur.</Alert> : null}
      <Card>
        <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-6">
          {error ? <Alert>{error}</Alert> : null}
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="text-headline mb-3 font-semibold">Projet</legend>
            <Input
              label="Surface bâtie totale (tous niveaux, m²)"
              type="number"
              inputMode="decimal"
              min={20}
              max={3000}
              step="any"
              required
              value={values.surface_m2}
              onChange={set('surface_m2')}
              hint="Les modèles ont appris sur des projets de 30 à 2 800 m²."
            />
            <Input
              label="Nombre de niveaux (rez-de-chaussée compris)"
              type="number"
              min={1}
              max={5}
              required
              value={values.num_floors}
              onChange={set('num_floors')}
            />
            <Select
              label="Type de bâtiment"
              required
              options={c ? toOptions(c.building_types) : []}
              value={values.building_type}
              onChange={set('building_type')}
            />
            <Select
              label="Région"
              required
              options={(c?.regions ?? []).map((r) => ({ value: r, label: r }))}
              value={values.region}
              onChange={set('region')}
            />
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="text-headline mb-1 font-semibold">Détails facultatifs</legend>
            <p className="text-footnote text-label-2 sm:col-span-2">
              Laissez « {UNKNOWN} » si vous ne savez pas : la valeur la plus courante sera utilisée et
              indiquée dans le résultat.
            </p>
            {OPTIONAL_FIELDS.map((f) => (
              <Select
                key={f.name}
                label={f.label}
                placeholder={UNKNOWN}
                options={c ? toOptions(c.optional_choices[f.name] ?? {}) : []}
                value={values[f.name]}
                onChange={set(f.name)}
              />
            ))}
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
              placeholder={UNKNOWN}
              options={MONTHS}
              value={values.start_month}
              onChange={set('start_month')}
            />
            <Input
              label="Hauteur sous plafond (m)"
              type="number"
              inputMode="decimal"
              min={2.5}
              max={3.5}
              step={0.05}
              value={values.floor_height}
              onChange={set('floor_height')}
            />
            <Input
              label="Épaisseur des murs (m)"
              type="number"
              inputMode="decimal"
              min={0.1}
              max={0.5}
              step={0.01}
              value={values.wall_thickness_m}
              onChange={set('wall_thickness_m')}
            />
          </fieldset>
          <div>
            <Button type="submit" loading={busy} disabled={!c}>
              Estimer
            </Button>
          </div>
        </form>
      </Card>
      {result ? (
        <Card>
          <div className="flex flex-col gap-6">
            <MetricGrid label="Résultat de l’estimation">
              <MetricCard
                label="Coût estimé"
                value={formatAr(result.cost_mga)}
                detail={`${formatAr(result.cost_m2_mga)} / m²`}
              />
              <MetricCard label="Durée estimée" value={`${formatNumber(result.duration_months)} mois`} />
            </MetricGrid>
            <AiMaterialsTable materials={result.materials} caption="Matériaux estimés pour tout le projet" />
            {result.completed.length > 0 ? (
              <div>
                <h2 className="text-headline font-semibold">Valeurs complétées automatiquement</h2>
                <p className="text-footnote text-label-2">
                  Vous ne les avez pas renseignées : la valeur la plus courante des données d’apprentissage a
                  été utilisée.
                </p>
                <ul className="text-body mt-2 list-disc pl-5">
                  {result.completed.map((x) => (
                    <li key={x.field}>
                      {x.field} : {x.value}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <AiNotices warnings={result.warnings} notice={result.notice} />
          </div>
        </Card>
      ) : null}
    </div>
  )
}
