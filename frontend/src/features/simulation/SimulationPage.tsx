import { defaultPlan, selectedPlan, singleStorey } from '../architecture/models'
import { HousePreview } from '../architecture/HousePreview'
import {
  ArrowLeft,
  CalendarDays,
  Calculator,
  ClipboardList,
  Layers3,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card } from '@/components/ui/Settings'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api, ApiError } from '@/lib/api'
import { homePathFor, useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'

import {
  V2_FIELDS,
  suggestedBedrooms,
  v2Errors,
  v2Payload,
  v2QueryString,
  type V2Values,
} from '../ai/aiDetails'
import { useAiCatalog } from '../ai/queries'
import type { AiCatalog, AiProjectResult } from '../ai/types'
import { keys, useApiMutation } from '../business/queries'
import type { Simulation } from '../business/types'
import { classicInitial, classicSimulationInput } from './classic'
import { AiStagesTable } from '../ai/AiResultParts'
import { MainMaterials } from './MainMaterials'
import { EstimateSummary } from './EstimateSummary'
import { SimulationConfigFields } from './SimulationConfigFields'

const SERVER_FIELDS: Record<string, string> = {
  surface: 'surface_habitable_m2',
  levels: 'nb_niveaux',
  rooms: 'nb_chambres',
  construction_type: 'materiau_mur_principal',
  roof_type: 'type_toiture',
  finish_level: 'standing',
}

function fieldOfServerError(field: string): string {
  const direct = field.startsWith('details.') ? field.slice('details.'.length) : field
  return SERVER_FIELDS[direct] ?? direct
}

/** Simulation (RG02), publique ou dans l'espace de l'utilisateur connecté (cf. SimulationLayout). Rien n'est enregistré sans action explicite. */
export function SimulationPage() {
  const { user, can } = useAuth()
  const catalog = useAiCatalog()
  const canSave = can('simulations.run') && user?.role_kind === 'CLIENT'

  return (
    <div className="flex flex-col gap-5 pb-8">
      {user ? (
        <>
          <Link
            to={canSave ? '/simulations' : homePathFor(user)}
            className="text-accent text-body flex items-center gap-1 hover:underline max-md:min-h-11"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {canSave ? 'Mes simulations' : 'Mon espace'}
          </Link>
        </>
      ) : null}
      {catalog.isError ? (
        <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
      ) : catalog.data ? (
        <SimulationForm
          catalog={catalog.data}
          signedIn={user !== null}
          canSave={canSave}
          canRequest={can('demands.create')}
        />
      ) : (
        <Card>
          <p className="text-body text-label-2">Chargement des modèles…</p>
        </Card>
      )}
    </div>
  )
}

function SimulationForm({
  catalog,
  signedIn,
  canSave,
  canRequest,
}: {
  catalog: AiCatalog
  signedIn: boolean
  canSave: boolean
  canRequest: boolean
}) {
  const navigate = useNavigate()
  const { notify } = useToast()
  const [params] = useSearchParams()
  const [plan, setPlan] = useState(() => selectedPlan(params.get('modele')))
  const [initial] = useState(() => classicInitial(catalog, params))
  // Garder le mode de saisie stable pendant les modifications des anciens projets.
  const [totalFields, setTotalFields] = useState(() =>
    ['nb_chambres', 'nb_sdb_wc'].filter(
      (key) => Number(initial.values[key]) % Number(initial.values.nb_niveaux) !== 0,
    ),
  )
  const suggestBedrooms = useRef(initial.suggestBedrooms)
  const [values, setValues] = useState<V2Values>(() =>
    singleStorey(plan) ? { ...initial.values, nb_niveaux: '1' } : initial.values,
  )
  const [projectName, setProjectName] = useState('Maison individuelle')
  const [projectNameError, setProjectNameError] = useState<string | null>(null)
  const [tab, setTab] = useState<'configuration' | 'estimation' | 'planning' | 'ressources'>('configuration')
  const [result, setResult] = useState<AiProjectResult | null>(null)
  const [predictionInput, setPredictionInput] = useState<ReturnType<typeof classicSimulationInput> | null>(
    null,
  )
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [label, setLabel] = useState('')
  const request = useRef(0)
  const started = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const feedbackRef = useRef<HTMLDivElement>(null)
  const ready = catalog.models.filter((m) => !m.code.startsWith('ML')).every((m) => m.available)

  const invalidate = useCallback(() => {
    request.current += 1
    setBusy(false)
    setResult(null)
    setPredictionInput(null)
    setError(null)
  }, [])

  const submitValues = useCallback(
    async (current: V2Values) => {
      setAttempt((n) => n + 1)
      setError(null)
      const errors = v2Errors(catalog, current)
      setFieldErrors(errors)
      if (Object.keys(errors).length > 0) {
        setResult(null)
        setPredictionInput(null)
        return
      }
      const payload = v2Payload(catalog, current)
      const input = classicSimulationInput(catalog, current)
      const id = ++request.current
      setBusy(true)
      try {
        const prediction = await api<AiProjectResult>('/ai/project', {
          method: 'POST',
          body: payload,
          auth: false,
        })
        if (request.current !== id) return
        setResult(prediction)
        setPredictionInput(input)
        setTab('estimation')
      } catch (err) {
        if (request.current !== id) return
        setResult(null)
        setPredictionInput(null)
        if (err instanceof ApiError && err.fields.length > 0) {
          const mapped: Record<string, string> = {}
          let other: string | null = null
          for (const item of err.fields) {
            const field = fieldOfServerError(item.field)
            if (V2_FIELDS.includes(field)) mapped[field] = item.message
            else other ??= item.message
          }
          setFieldErrors(mapped)
          setError(
            other ?? (Object.keys(mapped).length > 0 ? 'Corrigez les champs signalés.' : errorMessage(err)),
          )
        } else {
          setFieldErrors({})
          setError(errorMessage(err))
        }
      } finally {
        if (request.current === id) setBusy(false)
      }
    },
    [catalog],
  )

  // Arrivée depuis l'accueil avec des valeurs déjà saisies : estimation lancée dès que le catalogue est là.
  useEffect(() => {
    if (!initial.auto || started.current) return
    started.current = true
    void submitValues(initial.values)
  }, [initial, submitValues])

  useEffect(() => {
    if (busy) return
    const invalid = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (invalid) {
      invalid.focus({ preventScroll: true })
      invalid.scrollIntoView({ block: 'center' })
    } else if (error) {
      errorRef.current?.focus({ preventScroll: true })
      errorRef.current?.scrollIntoView({ block: 'center' })
    } else if (result) {
      feedbackRef.current?.focus({ preventScroll: true })
      feedbackRef.current?.scrollIntoView({ block: 'start' })
    }
  }, [attempt, busy, error, result])

  const save = useApiMutation<
    Simulation,
    { input: ReturnType<typeof classicSimulationInput>; label: string }
  >(
    ({ input, label: name }) => ({
      path: '/simulations',
      method: 'POST',
      body: { ...input, house_model: plan.name, label: name.trim() || null },
    }),
    { invalidate: [keys.simulations] },
  )

  const handleValues = (next: V2Values, field?: string) => {
    invalidate()
    setTab('configuration')
    if (field === 'nb_chambres') suggestBedrooms.current = false
    if (
      suggestBedrooms.current &&
      (field === 'nb_niveaux' || field === 'surface_habitable_m2' || field === 'nb_sdb_wc')
    ) {
      next = { ...next, nb_chambres: suggestedBedrooms(catalog, next) }
    }
    setValues(next)
    if (field) {
      setFieldErrors(v2Errors(catalog, next))
    }
  }

  const onSubmit = (e: SyntheticEvent) => {
    e.preventDefault()
    if (!projectName.trim()) {
      setProjectNameError('Saisissez un nom de projet.')
      setTab('configuration')
      return
    }
    setProjectNameError(null)
    void submitValues(values)
  }

  const onSave = async (next: 'list' | 'request') => {
    if (!predictionInput || !result) return
    try {
      const sim = await save.mutateAsync({
        input: predictionInput,
        label: label.trim() || projectName.trim(),
      })
      notify('Simulation enregistrée.')
      void navigate(next === 'list' ? `/simulations#${sim.id}` : `/demandes/nouvelle?simulation=${sim.id}`)
    } catch (err) {
      notify(errorMessage(err), 'error')
    }
  }

  const standing = catalog.v2_choices.standing?.[values.standing ?? ''] ?? values.standing ?? '—'
  const tabs = [
    { id: 'configuration', label: 'Configuration', icon: SlidersHorizontal },
    { id: 'estimation', label: 'Estimation', icon: Calculator },
    { id: 'planning', label: 'Planning', icon: CalendarDays },
    { id: 'ressources', label: 'Ressources', icon: Layers3 },
  ] as const

  return (
    <>
      {!ready ? <Alert tone="warning">Les modèles ne sont pas installés sur ce serveur.</Alert> : null}
      <div className="rounded-2xl bg-[#142c29] p-6 text-white shadow-md sm:p-8">
        <p className="text-xs font-bold tracking-[0.18em] text-[#79ddca] uppercase">IOLTY · Simulation</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Simulation de construction</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-white/75">
          Estimez le budget, la durée des travaux et les matériaux nécessaires pour votre maison.
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {[
            ['Surface totale', `${values.surface_habitable_m2 || '—'} m²`],
            [
              'Niveaux',
              values.nb_niveaux
                ? values.nb_niveaux === '1'
                  ? 'RDC'
                  : `R+${Number(values.nb_niveaux) - 1}`
                : '—',
            ],
            ['Standing', standing],
          ].map(([name, value]) => (
            <div key={name} className="rounded-xl border border-white/15 bg-white/10 px-4 py-3">
              <p className="text-xs text-white/65">{name}</p>
              <p className="mt-1 text-lg font-bold tabular-nums">{value}</p>
            </div>
          ))}
        </div>
      </div>
      <div
        role="tablist"
        aria-label="Résultats de la simulation"
        className="border-separator bg-surface grid grid-cols-2 gap-1 rounded-2xl border p-1.5 sm:grid-cols-4"
      >
        {tabs.map(({ id, label: title, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={`simulation-${id}`}
            disabled={id !== 'configuration' && !result}
            onClick={() => setTab(id)}
            className={`focus-visible:outline-accent flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors focus-visible:outline-2 ${tab === id ? 'bg-accent text-on-accent' : 'text-label-2 hover:bg-fill hover:text-label'} disabled:cursor-not-allowed disabled:opacity-40`}
          >
            <Icon className="size-4" aria-hidden="true" />
            {title}
          </button>
        ))}
      </div>

      <div
        id="simulation-configuration"
        role="tabpanel"
        hidden={tab !== 'configuration'}
        style={{ display: tab === 'configuration' ? undefined : 'none' }}
      >
        <form ref={formRef} noValidate onSubmit={onSubmit} className="grid gap-5">
          {error ? (
            <div ref={errorRef} tabIndex={-1} className="scroll-mt-28 focus:outline-none">
              <Alert>{error}</Alert>
            </div>
          ) : null}
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
            <SimulationConfigFields
              plan={plan}
              setPlan={setPlan}
              totalFields={totalFields}
              catalog={catalog}
              values={values}
              errors={fieldErrors}
              onChange={handleValues}
              projectName={projectName}
              onProjectNameChange={(name) => {
                setProjectName(name)
                setProjectNameError(name.trim() ? null : 'Saisissez un nom de projet.')
                invalidate()
              }}
              projectNameError={projectNameError}
            />
            <div className="order-first xl:sticky xl:top-24 xl:order-last">
              <HousePreview plan={plan} values={values} />
            </div>
          </div>
          <div className="border-separator bg-surface rounded-2xl border p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                variant="plain"
                icon={<RotateCcw className="size-4" aria-hidden="true" />}
                onClick={() => {
                  suggestBedrooms.current = true
                  setPlan(defaultPlan)
                  setTotalFields([])
                  handleValues(classicInitial(catalog, new URLSearchParams()).values)
                  setProjectName('Maison individuelle')
                  setProjectNameError(null)
                  setFieldErrors({})
                  setLabel('')
                }}
              >
                Réinitialiser
              </Button>
              <Link
                to={`/simulation/ia?${v2QueryString(values, plan.name)}`}
                className="text-accent text-footnote font-medium hover:underline"
              >
                Voir la prédiction détaillée
              </Link>
            </div>
            <div className="border-separator mt-4 border-t pt-5">
              <button
                type="submit"
                disabled={busy}
                aria-busy={busy}
                className="bg-accent text-on-accent focus-visible:outline-accent flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait disabled:opacity-60"
              >
                <Calculator className="size-4" aria-hidden="true" />
                {busy ? 'Simulation en cours…' : 'Simuler mon projet'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {result && predictionInput ? (
        <>
          <div
            id="simulation-estimation"
            role="tabpanel"
            hidden={tab !== 'estimation'}
            style={{ display: tab === 'estimation' ? undefined : 'none' }}
            ref={feedbackRef}
            tabIndex={-1}
            className="scroll-mt-28 focus:outline-none"
          >
            <Card>
              <EstimateSummary result={result} surface={predictionInput.surface} />
              {canSave ? (
                <div className="border-separator mt-6 border-t pt-6">
                  <p className="text-footnote text-label-2 mb-3">
                    La sauvegarde conserve les caractéristiques et les paramètres du modèle utilisés.
                  </p>
                  <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
                    <Input
                      label="Nom de la simulation (facultatif)"
                      value={label}
                      maxLength={120}
                      onChange={(e) => setLabel(e.target.value)}
                      className="w-full"
                    />
                    <Button variant="secondary" disabled={save.isPending} onClick={() => void onSave('list')}>
                      Enregistrer
                    </Button>
                    {canRequest ? (
                      <Button disabled={save.isPending} onClick={() => void onSave('request')}>
                        Enregistrer et demander une étude
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : !signedIn ? (
                <div className="border-separator mt-6 border-t pt-6">
                  <p className="text-body text-label-2">
                    <Link to="/inscription" className="text-accent font-semibold hover:underline">
                      Créez un compte
                    </Link>{' '}
                    pour enregistrer vos simulations et demander une étude à un ingénieur.
                  </p>
                </div>
              ) : null}
            </Card>
          </div>
          <div
            id="simulation-planning"
            role="tabpanel"
            hidden={tab !== 'planning'}
            style={{ display: tab === 'planning' ? undefined : 'none' }}
            className="grid gap-5"
          >
            <div className="border-separator bg-surface rounded-2xl border p-5 shadow-sm sm:p-6">
              <h2 className="text-headline font-bold">Planning prévisionnel</h2>
              <p className="text-label-2 text-footnote mt-1">
                Durées calculées par les modèles pour votre projet.
              </p>
            </div>
            {result.relational ? (
              <div className="border-separator bg-surface rounded-2xl border p-5 shadow-sm sm:p-6">
                <AiStagesTable relational={result.relational} />
              </div>
            ) : (
              <Alert tone="info">Le détail des étapes n’est pas disponible pour cette configuration.</Alert>
            )}
          </div>
          <div
            id="simulation-ressources"
            role="tabpanel"
            hidden={tab !== 'ressources'}
            style={{ display: tab === 'ressources' ? undefined : 'none' }}
          >
            <MainMaterials materials={result.quantities} surface={predictionInput.surface} />
          </div>
          <div className="flex justify-end">
            <Button
              variant="secondary"
              onClick={() => setTab('configuration')}
              icon={<ClipboardList className="size-4" aria-hidden="true" />}
            >
              Modifier la configuration
            </Button>
          </div>
        </>
      ) : null}
    </>
  )
}
