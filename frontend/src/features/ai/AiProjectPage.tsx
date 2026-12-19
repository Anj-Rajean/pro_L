import { ArrowLeft } from 'lucide-react'
import { useState, type SyntheticEvent } from 'react'
import { Link, useSearchParams } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Settings'
import { Alert, ErrorState } from '@/components/ui/States'
import { api, ApiError } from '@/lib/api'
import { errorMessage } from '@/lib/forms'

import {
  V2_FIELDS,
  V2_SECTIONS,
  v2Errors,
  v2Initial,
  v2Payload,
  v2QueryString,
  v2ValuesFromQuery,
  type V2Values,
} from './aiDetails'
import { V2FieldSection } from './AiDetailsFields'
import { AiEstimateView } from './AiResultParts'
import { useAiCatalog } from './queries'
import type { AiCatalog, AiProjectResult } from './types'

/** Estimation d'un projet par les modèles v2 : prix, durées et coût des matériaux. Publique, rien n'est enregistré. */
export function AiProjectPage() {
  const catalog = useAiCatalog()
  if (catalog.isError) return <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
  return (
    <div className="flex flex-col gap-6">
      <GridBackground />
      {catalog.data ? <AiProjectContent catalog={catalog.data} /> : <AiProjectIntro to="/simulation" />}
    </div>
  )
}

function AiProjectIntro({ to }: { to: string }) {
  return (
    <>
      <Link to={to} className="text-accent text-body flex items-center gap-1 hover:underline max-md:min-h-11">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Simulation classique
      </Link>
      <div>
        <h1 className="text-title3 sm:text-title2 font-bold">Estimation par intelligence artificielle</h1>
        <p className="text-body text-label-2 mt-1">
          Prix, durées, quantités de matériaux et nombre d’ouvriers estimés par des modèles d’apprentissage
          automatique. Tous les champs sont préremplis avec la maison de référence du modèle : modifiez ceux
          que vous connaissez.
        </p>
      </div>
      <Alert tone="info" title="Fonction expérimentale">
        Les modèles ont été entraînés sur des données synthétiques. Les résultats donnent un ordre de grandeur
        et ne remplacent pas l’étude d’un ingénieur.
      </Alert>
    </>
  )
}

function AiProjectContent({ catalog }: { catalog: AiCatalog }) {
  const [params] = useSearchParams()
  const [values, setValues] = useState<V2Values>(() => v2ValuesFromQuery(catalog, params))
  const [result, setResult] = useState<AiProjectResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const ready = catalog.models.filter((m) => !m.code.startsWith('ML')).every((m) => m.available)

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
        await api<AiProjectResult>('/ai/project', {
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
      <AiProjectIntro to={`/simulation?${v2QueryString(values)}`} />
      {!ready ? <Alert tone="warning">Les modèles ne sont pas installés sur ce serveur.</Alert> : null}
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-6">
            {error ? <Alert>{error}</Alert> : null}
            <fieldset disabled={busy} className="grid min-w-0 gap-5">
              {V2_SECTIONS.map((section) => (
                <V2FieldSection
                  key={section.title}
                  title={section.title}
                  fields={section.fields}
                  catalog={catalog}
                  values={values}
                  onChange={(next) => {
                    setResult(null)
                    setValues(next)
                  }}
                  errors={fieldErrors}
                />
              ))}
            </fieldset>
            <div className="flex flex-wrap gap-3">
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
                  setValues(v2Initial(catalog, V2_FIELDS))
                }}
              >
                Revenir aux valeurs proposées
              </Button>
            </div>
          </form>
        </Card>
        {result ? (
          <Card>
            <AiEstimateView result={result} />
          </Card>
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
