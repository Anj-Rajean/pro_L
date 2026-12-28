import { ConstructionHeader } from '../business/ConstructionForm'
import { defaultPlan, selectedPlan, singleStorey } from '../architecture/models'
import { HousePreview } from '../architecture/HousePreview'
import { ArrowLeft } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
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
        <div>
          <p className="text-body text-label-2">Chargement des modèles…</p>
        </div>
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
      setProjectNameError('Donnez un nom au projet.')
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

  const tabs = [
    { id: 'configuration', label: 'Configuration' },
    { id: 'estimation', label: 'Estimation' },
    { id: 'planning', label: 'Planning' },
    { id: 'ressources', label: 'Ressources' },
  ] as const

  return (
    <>
      {!ready ? <Alert tone="warning">La simulation n’est pas disponible sur ce serveur.</Alert> : null}
      <ConstructionHeader
        title="Simulation de construction"
        description="Décrivez votre maison. Voyez son prix, sa durée et ses matériaux."
      />
      <div
        role="tablist"
        aria-label="Résultats de la simulation"
        className="border-separator flex gap-6 overflow-x-auto overflow-y-hidden border-b"
      >
        {tabs.map(({ id, label: title }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={`simulation-${id}`}
            disabled={id !== 'configuration' && !result}
            onClick={() => setTab(id)}
            className={`-mb-px min-h-11 border-b-2 font-medium whitespace-nowrap ${tab === id ? 'border-label text-label' : 'text-label-2 hover:text-label border-transparent'} disabled:cursor-not-allowed disabled:opacity-40`}
          >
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
                setProjectNameError(name.trim() ? null : 'Donnez un nom au projet.')
                invalidate()
              }}
              projectNameError={projectNameError}
            />
            <div className="order-first xl:sticky xl:top-20 xl:order-last">
              <HousePreview plan={plan} values={values} />
            </div>
          </div>
          <div className="border-label border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                variant="plain"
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
                className="text-accent text-footnote inline-flex min-h-11 items-center font-medium hover:underline"
              >
                Voir la simulation détaillée
              </Link>
            </div>
            <div className="mt-4">
              <button
                type="submit"
                disabled={busy}
                aria-busy={busy}
                className={buttonClass('emphasis', 'lg', 'w-full disabled:cursor-wait')}
              >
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
            <div>
              <EstimateSummary result={result} surface={predictionInput.surface} />
              {canSave ? (
                <div className="border-separator mt-6 border-t pt-6">
                  <p className="text-footnote text-label-2 mb-3">
                    Vous retrouverez la maison et son estimation telles quelles.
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
            </div>
          </div>
          <div
            id="simulation-planning"
            role="tabpanel"
            hidden={tab !== 'planning'}
            style={{ display: tab === 'planning' ? undefined : 'none' }}
            className="grid gap-5"
          >
            {result.relational ? (
              <div>
                <AiStagesTable relational={result.relational} />
              </div>
            ) : (
              <Alert tone="info">Nous n’avons pas le détail des étapes pour cette maison.</Alert>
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
            <Button variant="secondary" onClick={() => setTab('configuration')}>
              Modifier la configuration
            </Button>
          </div>
        </>
      ) : null}
    </>
  )
}
