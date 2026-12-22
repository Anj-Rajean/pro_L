import { withLevels, levelOptions } from '../architecture/area'
import { defaultPlan, selectedPlan, singleStorey } from '../architecture/models'
import { HousePreview } from '../architecture/HousePreview'
import { HouseSelect, AreaField } from '../architecture/HouseFields'
import { Select } from '@/components/ui/Select'
import {
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  House,
  MapPin,
  RotateCcw,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { Link, useSearchParams } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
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

const SECTION_STYLE = [
  { id: 'maison', subtitle: 'Surface, pièces et standing', icon: House },
  { id: 'terrain', subtitle: 'Localisation et contraintes', icon: MapPin },
  { id: 'construction', subtitle: 'Matériaux et équipements', icon: Wrench },
] as const
const SECTIONS = V2_SECTIONS.map((section, index) => ({
  ...section,
  ...(SECTION_STYLE[index] ?? SECTION_STYLE[0]),
}))

/** Estimation d'un projet par les modèles v2 : prix, durées et coût des matériaux. Publique, rien n'est enregistré. */
export function AiProjectPage() {
  const catalog = useAiCatalog()
  if (catalog.isError) return <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
  return (
    <div className="flex flex-col gap-7 pb-8">
      <GridBackground />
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-accent text-footnote mb-2 font-bold tracking-[0.16em] uppercase">
            Construction / Prédiction
          </p>
          <h1 className="text-title2 sm:text-title1 font-bold tracking-tight">Configurez votre projet</h1>
          <p className="text-body text-label-2 mt-2 max-w-3xl leading-relaxed">
            Décrivez votre maison pour obtenir une estimation du budget, de la durée, des matériaux et de la
            main-d’œuvre. Les valeurs de référence sont déjà renseignées : adaptez-les à votre projet.
          </p>
        </div>
        <span className="border-accent/20 bg-accent-soft text-accent rounded-full border px-3 py-1.5 text-xs font-bold">
          Simulation par IA
        </span>
      </div>
      <Alert tone="info" title="Estimation indicative">
        Les modèles ont été entraînés sur des données synthétiques. Les résultats donnent un ordre de grandeur
        et doivent être vérifiés par un ingénieur.
      </Alert>
    </>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-separator flex min-w-0 items-baseline justify-between gap-4 border-b py-2.5 last:border-0">
      <span className="text-label-2 text-footnote">{label}</span>
      <strong className="text-label text-footnote max-w-[60%] text-right font-semibold break-words">
        {value}
      </strong>
    </div>
  )
}

function ProjectSummary({ catalog, values }: { catalog: AiCatalog; values: V2Values }) {
  const completed = V2_FIELDS.filter((field) => values[field]?.trim()).length
  const progress = Math.round((completed / V2_FIELDS.length) * 100)
  const choice = (field: string) => catalog.v2_choices[field]?.[values[field] ?? ''] ?? values[field] ?? '—'

  return (
    <aside className="flex flex-col gap-5">
      <div className="border-separator bg-surface rounded-2xl border p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-headline font-bold">Résumé du projet</h2>
          <span className="text-accent text-xs font-semibold">En direct</span>
        </div>
        <p className="text-label-2 text-footnote mt-1">Mis à jour pendant votre saisie.</p>
        <div className="mt-4">
          <SummaryRow label="Région" value={values.region || '—'} />
          <SummaryRow
            label="Surface totale"
            value={values.surface_habitable_m2 ? `${values.surface_habitable_m2} m²` : '—'}
          />
          <SummaryRow label="Niveaux" value={values.nb_niveaux || '—'} />
          <SummaryRow label="Standing" value={choice('standing')} />
          <SummaryRow label="Murs" value={choice('materiau_mur_principal')} />
          <SummaryRow label="Toiture" value={choice('type_toiture')} />
        </div>
        <div className="border-separator mt-4 border-t pt-4">
          <div className="text-footnote mb-2 flex items-center justify-between gap-2">
            <span className="text-label-2">Paramètres renseignés</span>
            <strong className="text-label tabular-nums">
              {completed} / {V2_FIELDS.length}
            </strong>
          </div>
          <div
            className="bg-accent-soft h-2 overflow-hidden rounded-full"
            role="progressbar"
            aria-label="Paramètres renseignés"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="bg-accent h-full rounded-full transition-[width] duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
      <div className="rounded-2xl bg-[#142c29] p-5 text-white shadow-sm">
        <div className="flex items-center gap-2 font-bold">
          <Sparkles className="size-4 text-[#79ddca]" aria-hidden="true" /> Comment fonctionne IOLTY ?
        </div>
        <ol className="mt-5 space-y-4">
          {[
            ['01', 'Configuration', 'Renseignez les caractéristiques de la maison.'],
            ['02', 'Prédiction', 'Les modèles calculent des estimations à partir de vos données.'],
            ['03', 'Résultats', 'Consultez le budget, la durée et les ressources estimés.'],
          ].map(([number, title, description]) => (
            <li key={number} className="flex gap-3">
              <span className="text-footnote font-bold text-[#79ddca]">{number}</span>
              <div>
                <p className="text-footnote font-semibold">{title}</p>
                <p className="mt-1 text-xs leading-5 text-white/65">{description}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </aside>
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
  const [activeSection, setActiveSection] = useState(0)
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
      {!ready ? <Alert tone="warning">Les modèles ne sont pas installés sur ce serveur.</Alert> : null}
      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <nav aria-label="Sections du formulaire" className="mb-5 grid gap-2 sm:grid-cols-3">
            {SECTIONS.map((section, index) => {
              const Icon = section.icon
              return (
                <a
                  key={section.title}
                  href={`#prediction-${section.id}`}
                  onClick={() => setActiveSection(index)}
                  aria-current={activeSection === index ? 'step' : undefined}
                  className={`rounded-2xl border p-4 text-left transition-colors ${
                    activeSection === index
                      ? 'border-accent bg-accent text-on-accent shadow-md'
                      : 'border-separator bg-surface text-label hover:border-accent/50'
                  }`}
                >
                  <Icon className="size-5" aria-hidden="true" />
                  <span className="mt-3 block font-bold">{section.title}</span>
                  <span
                    className={`mt-1 block text-xs ${activeSection === index ? 'text-on-accent/80' : 'text-label-2'}`}
                  >
                    {section.subtitle}
                  </span>
                  <span className="mt-3 block text-[0.65rem] font-semibold tracking-widest opacity-70">
                    ÉTAPE 0{index + 1}
                  </span>
                </a>
              )
            })}
          </nav>
          <form ref={formRef} noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-5">
            {error ? <Alert>{error}</Alert> : null}
            <fieldset disabled={busy} className="grid min-w-0 gap-5">
              {SECTIONS.map((section, index) => {
                const next = SECTIONS[index + 1]
                return (
                  <section
                    key={section.title}
                    id={`prediction-${section.id}`}
                    className="border-separator bg-surface scroll-mt-28 rounded-2xl border p-5 shadow-sm sm:p-7"
                  >
                    <div className="border-separator mb-5 flex items-start justify-between gap-3 border-b pb-4">
                      <div>
                        <p className="text-accent text-xs font-bold tracking-widest uppercase">
                          Étape 0{index + 1}
                        </p>
                        <p className="text-label-2 text-footnote mt-1">{section.subtitle}</p>
                      </div>
                      <span className="bg-accent-soft text-accent flex size-9 shrink-0 items-center justify-center rounded-xl">
                        <span className="text-footnote font-bold">0{index + 1}</span>
                      </span>
                    </div>
                    {section.id === 'maison' && (
                      <div className="mb-5 grid gap-4 sm:grid-cols-3">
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
                      </div>
                    )}
                    <V2FieldSection
                      title={section.title}
                      fields={section.fields.filter(
                        (f) => f !== 'surface_habitable_m2' && f !== 'nb_niveaux',
                      )}
                      catalog={catalog}
                      values={values}
                      onChange={(next) => {
                        setResult(null)
                        setValues(next)
                      }}
                      errors={fieldErrors}
                    />
                    {next ? (
                      <a
                        href={`#prediction-${next.id}`}
                        onClick={() => setActiveSection(index + 1)}
                        className="text-accent text-footnote mt-6 inline-flex min-h-11 items-center gap-2 font-semibold hover:underline"
                      >
                        Continuer vers {next.title.toLowerCase()}{' '}
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </a>
                    ) : null}
                  </section>
                )
              })}
            </fieldset>
            <div className="border-separator bg-surface flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 shadow-sm">
              <div className="min-w-0">
                <CompareV03
                  checked={compare}
                  onChange={(v) => {
                    setResult(null)
                    setCompare(v)
                    setError(null)
                  }}
                />
              </div>
              <Button type="submit" loading={busy} icon={<Sparkles className="size-4" aria-hidden="true" />}>
                Estimer
              </Button>
              <Button
                variant="secondary"
                icon={<RotateCcw className="size-4" aria-hidden="true" />}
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
        <div className="contents xl:sticky xl:top-24 xl:grid xl:gap-5">
          <div className="order-first xl:order-none">
            <HousePreview plan={plan} values={values} />
          </div>
          <ProjectSummary catalog={catalog} values={values} />
        </div>
      </div>
      {result ? (
        <section ref={resultRef} id="prediction-resultat" className="scroll-mt-24 space-y-5">
          <div className="border-separator bg-surface flex flex-wrap items-start justify-between gap-4 rounded-2xl border p-5 shadow-sm sm:p-7">
            <div>
              <p className="text-accent text-xs font-bold tracking-widest uppercase">Prédiction terminée</p>
              <h2 className="text-title3 mt-2 font-bold">Résultat de l’estimation</h2>
              <p className="text-label-2 text-footnote mt-1">
                Budget, durée et ressources prévisionnelles pour votre projet.
              </p>
            </div>
            <span className="bg-accent-soft text-accent inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs font-bold">
              <ClipboardList className="size-4" aria-hidden="true" /> Résultats disponibles
            </span>
          </div>
          <V03Comparison result={result} />
          <AiEstimateView result={result} />
        </section>
      ) : null}
    </>
  )
}
