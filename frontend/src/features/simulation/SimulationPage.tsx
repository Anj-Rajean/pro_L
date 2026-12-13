import { Compare } from '../architecture/Compare'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, Calculator, ArrowDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card, PageHeader } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { homePathFor, useAuth } from '@/lib/auth'
import { applyApiErrors, errorMessage } from '@/lib/forms'

import {
  AI_DEFAULT_REGION,
  V2_OVERRIDES,
  v2Errors,
  v2Initial,
  v2Payload,
  type V2Values,
} from '../ai/aiDetails'
import { ApiError } from '@/lib/api'
import { AiDetailsFields } from '../ai/AiDetailsFields'
import { EstimateSummary } from './EstimateSummary'
import { useAiCatalog } from '../ai/queries'
import type { AiProjectResult } from '../ai/types'
import { CharacteristicsFields } from '../business/CharacteristicsFields'
import { Studio } from '../architecture/Studio'
import { plans, preset, defaultPlan } from '../architecture/models'
import { keys, useApiMutation } from '../business/queries'
import {
  CHARACTERISTIC_FIELDS,
  CHARACTERISTICS_DEFAULTS,
  characteristicsFromParams,
  characteristicsPayload,
  characteristicsSchema,
  type CharacteristicsForm,
} from '../business/schemas'
import type { Simulation } from '../business/types'

/** Simulation (RG02), publique ou dans l'espace de l'utilisateur connecté (cf. SimulationLayout). Rien n'est enregistré sans action explicite. */
export function SimulationPage() {
  const { user, can } = useAuth()
  const navigate = useNavigate()
  const { notify } = useToast()
  const [result, setResult] = useState<AiProjectResult | null>(null)
  const aiCatalog = useAiCatalog()
  // « Détails du projet » pour l'IA : préremplis dès que le catalogue est chargé, puis modifiés.
  const [editedDetails, setDetails] = useState<V2Values | null>(null)
  const [params] = useSearchParams()
  const initial = plans.find((p) => p.name === params.get('modele'))
  const [plan, setPlan] = useState(initial ?? defaultPlan)
  const [selected, mark] = useState(!!initial)
  const defaults =
    editedDetails ??
    (aiCatalog.data
      ? v2Initial(aiCatalog.data, [...aiCatalog.data.v2_detail_fields, ...V2_OVERRIDES], V2_OVERRIDES)
      : null)
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({})
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [general, setGeneral] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const details =
    selected && !editedDetails && defaults && 'nb_chambres' in defaults
      ? { ...defaults, nb_chambres: String(plan.beds) }
      : defaults
  const [revision, renew] = useState(() => new AbortController())
  function invalidate() {
    revision.abort()
    renew(new AbortController())
    setResult(null)
  }
  const [given] = useState(() => characteristicsFromParams(params))
  const { reset, register, handleSubmit, setError, getValues, formState, control } =
    useForm<CharacteristicsForm>({
      resolver: zodResolver(characteristicsSchema),
      // Le modèle d'IA exige une région : celle de la maison de référence est proposée, modifiable.
      defaultValues: initial
        ? preset(initial, AI_DEFAULT_REGION)
        : {
            ...(given ?? CHARACTERISTICS_DEFAULTS),
            region: (given ?? CHARACTERISTICS_DEFAULTS).region || AI_DEFAULT_REGION,
          },
    })
  const save = useApiMutation<Simulation>(
    () => ({
      path: '/simulations',
      method: 'POST',
      body: { ...characteristicsPayload(getValues()), label: label.trim() || null },
    }),
    { invalidate: [keys.simulations] },
  )
  const canSave = can('simulations.run') && user?.role_kind === 'CLIENT'

  // Estimation par les modèles v2 seulement : caractéristiques + « Détails du projet ».
  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    if (!aiCatalog.data || !details) {
      setResult(null)
      setGeneral('L’estimation est indisponible pour le moment. Réessayez dans un instant.')
      return
    }
    const errors = v2Errors(aiCatalog.data, details)
    if (values.construction_type === 'bois' && !details.materiau_mur_principal) {
      errors.materiau_mur_principal =
        'Choisissez un matériau de remplissage. L’IA ne chiffre pas l’ossature bois.'
    }
    setDetailErrors(errors)
    if (Object.keys(errors).length > 0) {
      setResult(null)
      setDetailsOpen(true)
      setGeneral('Corrigez les champs signalés dans « Détails du projet ».')
      return
    }
    const overrides: Record<string, string | number | boolean> = {}
    const rest: Record<string, string | number | boolean> = {}
    for (const [k, v] of Object.entries(v2Payload(aiCatalog.data, details))) {
      ;(V2_OVERRIDES.includes(k) ? overrides : rest)[k] = v
    }

    try {
      const prediction = await api<AiProjectResult>('/ai/simulation', {
        method: 'POST',
        body: { ...characteristicsPayload(values), ...overrides, details: rest },
        auth: false,
      })
      if (!revision.signal.aborted) setResult(prediction)
    } catch (error) {
      if (revision.signal.aborted) return
      setResult(null)
      // Erreur sur un détail (details.x) ou une précision : rattachée à son champ, section ouverte.
      const onDetails =
        error instanceof ApiError
          ? error.fields.filter((f) => f.field.startsWith('details.') || V2_OVERRIDES.includes(f.field))
          : []
      if (onDetails.length > 0) {
        setDetailErrors(
          Object.fromEntries(onDetails.map((f) => [f.field.replace('details.', ''), f.message])),
        )
        setDetailsOpen(true)
        setGeneral('Corrigez les champs signalés dans « Détails du projet ».')
      } else setGeneral(applyApiErrors(error, setError, CHARACTERISTIC_FIELDS))
    }
  })

  // Arrivée depuis l'accueil avec des valeurs déjà saisies : estimation lancée dès que le catalogue est là.
  const started = useRef(false)
  const catalogReady = aiCatalog.data !== undefined
  useEffect(() => {
    if (!given || started.current || !catalogReady) return
    started.current = true
    void onSubmit()
  }, [given, onSubmit, catalogReady])

  const feedback = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (formState.isSubmitting) return
    const invalid = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (invalid) {
      const panel = invalid.closest('details')
      if (panel) panel.open = true
      invalid.focus({ preventScroll: true })
      invalid.scrollIntoView({ block: 'center' })
    } else if (general || result) {
      feedback.current?.focus({ preventScroll: true })
      feedback.current?.scrollIntoView({ block: 'start' })
    }
  }, [formState.isSubmitting, formState.submitCount, general, result])
  const onSave = async (next: 'list' | 'request') => {
    try {
      const sim = await save.mutateAsync(undefined)
      notify('Simulation enregistrée.')
      void navigate(next === 'list' ? `/simulations#${sim.id}` : `/demandes/nouvelle?simulation=${sim.id}`)
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  return (
    <div className="flex flex-col gap-4">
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
          <h1 className="text-title3 sm:text-title2 font-bold">Simuler ma construction</h1>
          <p className="text-body text-label-2 mt-1">
            Ajustez votre maison, puis estimez le budget, les délais et les matériaux.
          </p>
        </div>
      )}
      <Card>
        <form
          ref={form}
          onChange={(e) => {
            const field = e.target.getAttribute('name')
            if (field) invalidate()
            if (field === 'construction_type') {
              if (details?.materiau_mur_principal) setDetails({ ...details, materiau_mur_principal: '' })
              setDetailErrors((old) => ({ ...old, materiau_mur_principal: '' }))
              setGeneral(null)
            }
          }}
          onSubmit={(e) => void onSubmit(e)}
          noValidate
          className="flex flex-col gap-6"
        >
          <Studio
            plan={plan}
            control={control}
            details={details}
            result={result}
            choose={(p) => {
              setPlan(p)
              mark(true)
              reset(preset(p, getValues('region')))
              setDetails(null)
              setDetailErrors({})
              setGeneral(null)
              invalidate()
            }}
          >
            <CharacteristicsFields register={register} errors={formState.errors} />
          </Studio>
          {aiCatalog.data && details ? (
            <AiDetailsFields
              catalog={aiCatalog.data}
              values={details}
              onChange={(v) => {
                invalidate()
                setDetails(v)
              }}
              errors={detailErrors}
              open={detailsOpen}
              onToggle={setDetailsOpen}
            />
          ) : null}
          <div className="estimate-actions">
            <div className="min-w-0">
              <Link to="/simulation/ia" className="text-accent text-footnote font-medium hover:underline">
                Simulation avancée
              </Link>
            </div>
            {result ? (
              <Button onClick={() => feedback.current?.scrollIntoView({ block: 'start' })}>
                Voir le résultat <ArrowDown size={16} />
              </Button>
            ) : (
              <Button
                type="submit"
                loading={formState.isSubmitting}
                icon={<Calculator size={17} aria-hidden="true" />}
              >
                Estimer
              </Button>
            )}
          </div>
        </form>
      </Card>
      <div
        ref={feedback}
        tabIndex={-1}
        className="flex scroll-mt-28 flex-col gap-4 empty:hidden focus:outline-none"
      >
        {general ? <Alert>{general}</Alert> : null}
        {result ? (
          <Card>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Badge tone="info">Simulation expérimentale</Badge>
              <p className="text-footnote text-label-2">
                Budget indicatif. Après étude du terrain, l’ingénieur vous proposera un devis.
              </p>
            </div>
            <EstimateSummary result={result} surface={getValues('surface')} />
            <details className="text-label-2 mt-3 text-sm">
              <summary className="cursor-pointer font-medium">Comment lire ces chiffres ?</summary>
              <p className="mt-2 break-words">
                Le modèle {result.model_version} prévoit le prix au m² et la durée de chaque phase. Les
                dépenses finales dépendent des travaux et des achats réalisés.
              </p>
              {result.labour && <p className="mt-2">Calcul de l’effectif moyen. {result.labour.basis}</p>}
            </details>
            {canSave ? (
              <div className="border-separator mt-6 border-t pt-6">
                <p className="text-footnote text-label-2 mb-3">
                  <strong>À l’enregistrement, le budget et la durée sont recalculés.</strong> Votre dossier
                  utilise le référentiel ou le modèle actif, sans les détails IA. Les montants peuvent donc
                  changer. Le style et les options visuelles restent sur cette page.
                </p>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <Input
                    label="Nom de la simulation (facultatif)"
                    value={label}
                    maxLength={120}
                    onChange={(e) => setLabel(e.target.value)}
                    className="sm:min-w-72"
                  />
                  <Button variant="secondary" disabled={save.isPending} onClick={() => void onSave('list')}>
                    Enregistrer
                  </Button>
                  {can('demands.create') ? (
                    <Button disabled={save.isPending} onClick={() => void onSave('request')}>
                      Enregistrer et demander une étude
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : !user ? (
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
        ) : null}
        <Compare current={result ? { name: plan.style, form: getValues(), result } : null} />
      </div>
    </div>
  )
}
