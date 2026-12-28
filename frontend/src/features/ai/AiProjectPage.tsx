import { withLevels, levelOptions } from '../architecture/area'
import { defaultPlan, selectedPlan, singleStorey } from '../architecture/models'
import { HousePreview } from '../architecture/HousePreview'
import { HouseSelect, AreaField } from '../architecture/HouseFields'
import { Select } from '@/components/ui/Select'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { Link, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/Button'
import { Alert, ErrorState } from '@/components/ui/States'
import { api, ApiError } from '@/lib/api'
import { errorMessage } from '@/lib/forms'

import {
  V2_FIELDS,
  V2_SECTIONS,
  useInvalidFieldFocus,
  v2Errors,
  v2Initial,
  v2Payload,
  v2QueryString,
  v2ValuesFromQuery,
  type V2Values,
} from './aiDetails'
import { V2FieldSection } from './AiDetailsFields'
import { AiEstimateView, CompareV03, V03Comparison } from './AiResultParts'
import { useAiCatalog } from './queries'
import type { AiCatalog, AiProjectResult } from './types'

const SECTION_IDS = ['maison', 'terrain', 'construction'] as const
const SECTIONS = V2_SECTIONS.map((section, index) => ({ ...section, id: SECTION_IDS[index] ?? 'maison' }))

/** Estimation d'un projet par les modèles v2 : prix, durées et coût des matériaux. Publique, rien n'est enregistré. */
export function AiProjectPage() {
  const catalog = useAiCatalog()
  if (catalog.isError) return <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
  return (
    <div className="flex flex-col gap-7 pb-8">
      {catalog.data ? <AiProjectContent catalog={catalog.data} /> : <AiProjectIntro to="/simulation" />}
    </div>
  )
}

function AiProjectIntro({ to }: { to: string }) {
  return (
    <>
      <Link
        to={to}
        className="text-accent text-footnote flex w-fit items-center gap-1 font-semibold hover:underline max-md:min-h-11"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Simulation classique
      </Link>
      <div>
        <h1 className="text-title1 sm:text-large font-semibold">Simulation détaillée</h1>
        <p className="text-label-2 mt-2 max-w-3xl text-[1.0625rem] leading-relaxed">
          Tout est déjà rempli : changez ce qui ne convient pas. Le résultat est un ordre de grandeur, calculé
          par des modèles entraînés sur des données synthétiques. Faites-le vérifier par un ingénieur.
        </p>
      </div>
    </>
  )
}

function AiProjectContent({ catalog }: { catalog: AiCatalog }) {
  const [params] = useSearchParams()
  const [plan, setPlan] = useState(() => selectedPlan(params.get('modele')))
  const [values, setValues] = useState<V2Values>(() => {
    const initial = v2ValuesFromQuery(catalog, params)
    return singleStorey(plan) ? { ...initial, nb_niveaux: '1' } : initial
  })
  const [compare, setCompare] = useState(false)
  const [result, setResult] = useState<AiProjectResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const formRef = useInvalidFieldFocus(fieldErrors)
  const [busy, setBusy] = useState(false)
  const resultRef = useRef<HTMLElement>(null)
  const ready = catalog.models.filter((m) => !m.code.startsWith('ML')).every((m) => m.available)

  useEffect(() => {
    if (result) resultRef.current?.scrollIntoView({ block: 'start' })
  }, [result])

  const onSubmit = async (e: SyntheticEvent) => {
    e.preventDefault()
    setError(null)
    const errors = v2Errors(catalog, values)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      setResult(null)
      setError('Corrigez les champs signalés.')
      return
    }
    setBusy(true)
    try {
      setResult(
        await api<AiProjectResult>(compare ? '/ai/project?compare_v03=true' : '/ai/project', {
          method: 'POST',
          body: v2Payload(catalog, values),
          auth: false,
        }),
      )
    } catch (err) {
      setResult(null)
      // Erreurs du serveur rattachées à leur champ quand il est nommé.
      if (err instanceof ApiError && err.fields.length > 0) {
        setFieldErrors(Object.fromEntries(err.fields.map((f) => [f.field, f.message])))
        setError('Corrigez les champs signalés.')
      } else setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <AiProjectIntro to={`/simulation?${v2QueryString(values, plan.name)}`} />
      {!ready ? <Alert tone="warning">La simulation n’est pas disponible sur ce serveur.</Alert> : null}
      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <form ref={formRef} noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-5">
            {error ? <Alert>{error}</Alert> : null}
            <fieldset disabled={busy} className="grid min-w-0 gap-5">
              {SECTIONS.map((section) => (
                <section
                  key={section.title}
                  id={`prediction-${section.id}`}
                  className="border-label scroll-mt-20 border-t pt-5 pb-4"
                >
                  <V2FieldSection
                    title={section.title}
                    fields={section.fields.filter((f) => f !== 'surface_habitable_m2' && f !== 'nb_niveaux')}
                    catalog={catalog}
                    values={values}
                    onChange={(next) => {
                      setResult(null)
                      setValues(next)
                    }}
                    errors={fieldErrors}
                  >
                    {section.id === 'maison' ? (
                      <>
                        <HouseSelect
                          plan={plan}
                          onChange={(p) => {
                            setPlan(p)
                            if (singleStorey(p)) {
                              setValues(withLevels(values, '1'))
                              setResult(null)
                            }
                          }}
                        />
                        <AreaField
                          values={values}
                          error={fieldErrors.surface_habitable_m2}
                          onChange={(value) => {
                            setResult(null)
                            setValues({ ...values, surface_habitable_m2: value })
                          }}
                        />
                        <Select
                          label="Nombre de niveaux"
                          options={levelOptions}
                          value={values.nb_niveaux}
                          disabled={singleStorey(plan)}
                          onChange={(e) => {
                            setResult(null)
                            setValues(withLevels(values, e.target.value))
                          }}
                        />
                      </>
                    ) : null}
                  </V2FieldSection>
                </section>
              ))}
            </fieldset>
            <div className="border-label flex flex-wrap items-center gap-4 border-t pt-5">
              <div className="w-full min-w-0">
                <CompareV03
                  checked={compare}
                  onChange={(v) => {
                    setResult(null)
                    setCompare(v)
                    setError(null)
                  }}
                />
              </div>
              <Button type="submit" loading={busy}>
                Estimer
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setResult(null)
                  setFieldErrors({})
                  setError(null)
                  setCompare(false)
                  setPlan(defaultPlan)
                  setValues(v2Initial(catalog, V2_FIELDS))
                }}
              >
                Revenir aux valeurs proposées
              </Button>
            </div>
          </form>
        </div>
        <div className="order-first xl:sticky xl:top-20 xl:order-none">
          <HousePreview plan={plan} values={values} />
        </div>
      </div>
      {result ? (
        <section ref={resultRef} id="prediction-resultat" className="scroll-mt-24 space-y-5">
          <h2 className="text-title2 font-semibold">Résultat de l’estimation</h2>
          <V03Comparison result={result} />
          <AiEstimateView result={result} />
        </section>
      ) : null}
    </>
  )
}
