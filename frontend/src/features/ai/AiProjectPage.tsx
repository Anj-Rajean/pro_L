import { ArrowLeft } from 'lucide-react'
import { useState, type SyntheticEvent } from 'react'
import { Link } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Settings'
import { Alert, ErrorState } from '@/components/ui/States'
import { api, ApiError } from '@/lib/api'
import { errorMessage } from '@/lib/forms'

import { v2Errors, v2Initial, v2Payload, type V2Values } from './aiDetails'
import { V2Field } from './AiDetailsFields'
import { AiEstimateView } from './AiResultParts'
import { useAiCatalog } from './queries'
import type { AiCatalog, AiProjectResult } from './types'

/** Les 18 variables de ml_complet, groupées pour la saisie. */
const SECTIONS: { title: string; fields: string[] }[] = [
  {
    title: 'Maison',
    fields: [
      'surface_habitable_m2',
      'nb_niveaux',
      'nb_chambres',
      'nb_sdb_wc',
      'hauteur_sous_plafond_m',
      'standing',
    ],
  },
  {
    title: 'Terrain et chantier',
    fields: [
      'region',
      'zone_urbaine_rurale',
      'zone_cyclonique',
      'acces_chantier',
      'distance_route_carrossable_m',
      'distance_depot_materiaux_km',
      'nature_sol',
      'mur_soutenement_m2',
      'annee',
      'mois_demarrage',
    ],
  },
  {
    title: 'Construction et équipements',
    fields: ['materiau_mur_principal', 'type_toiture', 'installation_solaire', 'autonomie_eau'],
  },
]
const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields)

/** Estimation d'un projet par les modèles v2 : prix, durées et coût des matériaux. Publique, rien n'est enregistré. */
export function AiProjectPage() {
  const catalog = useAiCatalog()
  if (catalog.isError) return <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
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
          Prix, durées, quantités de matériaux et nombre d’ouvriers estimés par des modèles d’apprentissage
          automatique. Tous les champs sont préremplis avec la maison de référence du modèle : modifiez ceux
          que vous connaissez.
        </p>
      </div>
      <Alert tone="info" title="Fonction expérimentale">
        Les modèles ont été entraînés sur des données synthétiques. Les résultats donnent un ordre de grandeur
        et ne remplacent pas l’étude d’un ingénieur.
      </Alert>
      {catalog.data ? <AiProjectForm catalog={catalog.data} /> : null}
    </div>
  )
}

function AiProjectForm({ catalog }: { catalog: AiCatalog }) {
  const [values, setValues] = useState<V2Values>(() => v2Initial(catalog, ALL_FIELDS))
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
      {!ready ? <Alert tone="warning">Les modèles ne sont pas installés sur ce serveur.</Alert> : null}
      <Card>
        <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-6">
          {error ? <Alert>{error}</Alert> : null}
          {SECTIONS.map((section) => (
            <fieldset key={section.title} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <legend className="text-headline mb-3 font-semibold">{section.title}</legend>
              {section.fields.map((field) => (
                <V2Field
                  key={field}
                  catalog={catalog}
                  field={field}
                  values={values}
                  onChange={setValues}
                  error={fieldErrors[field]}
                />
              ))}
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={busy}>
              Estimer
            </Button>
            <Button variant="secondary" onClick={() => setValues(v2Initial(catalog, ALL_FIELDS))}>
              Revenir aux valeurs proposées
            </Button>
          </div>
        </form>
      </Card>
      {result ? (
        <Card>
          <AiEstimateView result={result} />
        </Card>
      ) : null}
    </>
  )
}
