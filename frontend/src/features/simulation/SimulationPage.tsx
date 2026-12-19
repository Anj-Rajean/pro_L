import { ArrowLeft, Calculator } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card, PageHeader } from '@/components/ui/Settings'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api, ApiError } from '@/lib/api'
import { homePathFor, useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'

import {
  ESSENTIAL_FIELDS,
  ESSENTIAL_SECTIONS,
  v2Errors,
  v2Payload,
  v2QueryString,
  type V2Values,
} from '../ai/aiDetails'
import { V2FieldSection } from '../ai/AiDetailsFields'
import { useAiCatalog } from '../ai/queries'
import type { AiCatalog, AiProjectResult } from '../ai/types'
import { keys, useApiMutation } from '../business/queries'
import type { Simulation } from '../business/types'
import { classicInitial, classicSimulationInput } from './classic'
import { EstimateSummary } from './EstimateSummary'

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
    <div className="atelier-studio flex flex-col gap-4">
      <GridBackground />
      {user ? (
        <>
          <Link
            to={canSave ? '/simulations' : homePathFor(user)}
            className="text-accent text-body flex items-center gap-1 hover:underline max-md:min-h-11"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {canSave ? 'Mes simulations' : 'Mon espace'}
          </Link>
          <PageHeader
            title="Nouvelle simulation"
            description={
              canSave
                ? 'Estimez votre projet, puis enregistrez-le ou demandez une étude à un ingénieur.'
                : 'Estimez le coût, les délais et les matériaux.'
            }
          />
        </>
      ) : (
        <div>
          <p className="atelier-index mb-2">Atelier de conception</p>
          <h1 className="atelier-heading">Simuler ma construction</h1>
          <p className="text-body text-label-2 mt-1">
            Renseignez l’essentiel de votre maison : le budget, les délais et les matériaux sont estimés par
            les modèles entraînés sur les données de référence.
          </p>
        </div>
      )}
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
  const [initial] = useState(() => classicInitial(catalog, params))
  const [values, setValues] = useState<V2Values>(initial.values)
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
      } catch (err) {
        if (request.current !== id) return
        setResult(null)
        setPredictionInput(null)
        if (err instanceof ApiError && err.fields.length > 0) {
          const mapped: Record<string, string> = {}
          let other: string | null = null
          for (const item of err.fields) {
            const field = fieldOfServerError(item.field)
            if (ESSENTIAL_FIELDS.includes(field)) mapped[field] = item.message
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
      body: { ...input, label: name.trim() || null },
    }),
    { invalidate: [keys.simulations] },
  )

  const handleValues = (next: V2Values, field?: string) => {
    invalidate()
    setValues(next)
    if (field) {
      setFieldErrors((old) => {
        if (!(field in old)) return old
        const rest: Record<string, string> = {}
        for (const [key, message] of Object.entries(old)) {
          if (key !== field) rest[key] = message
        }
        return rest
      })
    }
  }

  const onSubmit = (e: SyntheticEvent) => {
    e.preventDefault()
    void submitValues(values)
  }

  const onSave = async (next: 'list' | 'request') => {
    if (!predictionInput || !result) return
    try {
      const sim = await save.mutateAsync({ input: predictionInput, label })
      notify('Simulation enregistrée.')
      void navigate(next === 'list' ? `/simulations#${sim.id}` : `/demandes/nouvelle?simulation=${sim.id}`)
    } catch (err) {
      notify(errorMessage(err), 'error')
    }
  }

  return (
    <>
      {!ready ? <Alert tone="warning">Les modèles ne sont pas installés sur ce serveur.</Alert> : null}
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <form ref={formRef} noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
            <p className="text-footnote text-label-2">
              Les autres paramètres du modèle (année, sol, accès au chantier, équipements) reprennent les
              valeurs de la maison de référence. Vous pourrez les ajuster dans la simulation avancée.
            </p>
            {error ? (
              <div ref={errorRef} tabIndex={-1} className="scroll-mt-28 focus:outline-none">
                <Alert>{error}</Alert>
              </div>
            ) : null}
            {ESSENTIAL_SECTIONS.map((section) => (
              <V2FieldSection
                key={section.title}
                title={section.title}
                fields={section.fields}
                catalog={catalog}
                values={values}
                onChange={handleValues}
                errors={fieldErrors}
              />
            ))}
            <div className="estimate-actions flex-wrap">
              <Button
                variant="plain"
                onClick={() => {
                  handleValues(classicInitial(catalog, new URLSearchParams()).values)
                  setFieldErrors({})
                  setLabel('')
                }}
              >
                Réinitialiser
              </Button>
              <Link
                to={`/simulation/ia?${v2QueryString(values)}`}
                className="text-accent text-footnote font-medium hover:underline"
              >
                Saisir toutes les variables du modèle
              </Link>
              <Button type="submit" loading={busy} icon={<Calculator size={17} aria-hidden="true" />}>
                Estimer
              </Button>
            </div>
          </form>
        </Card>
        {result && predictionInput ? (
          <div ref={feedbackRef} tabIndex={-1} className="scroll-mt-28 focus:outline-none">
            <Card>
              <EstimateSummary result={result} surface={predictionInput.surface} />
              {canSave ? (
                <div className="border-separator mt-6 border-t pt-6">
                  <p className="text-footnote text-label-2 mb-3">
                    La sauvegarde conserve les caractéristiques de la simulation et les paramètres du modèle
                    utilisés. Vous pourrez la retrouver dans « Mes simulations ».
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
        ) : (
          <aside className="border-separator text-body text-label-2 rounded-xl border border-dashed p-6">
            <h2 className="text-headline text-label font-semibold">Votre estimation</h2>
            <p className="mt-2">
              Le budget et la durée apparaîtront ici après le calcul. Ces indications restent à valider par un
              ingénieur.
            </p>
          </aside>
        )}
      </div>
    </>
  )
}
