import { Brain, Download, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Input'
import { PageHeader, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { constructionLabel, finishLabel, formatAr, formatNumber, roofLabel } from '../business/labels'
import { keys, useApiMutation, useModels, useReferenceProjects, useReferences } from '../business/queries'
import type { CostReference, PredictionModel } from '../business/types'

const CATEGORY_LABELS: Record<string, string> = {
  cout_m2: 'Coût de base au m²',
  toiture: 'Coefficients de toiture',
  finition: 'Coefficients de finition',
  structure: 'Majorations',
  duree: 'Durée des travaux',
  main_oeuvre: 'Main-d’œuvre',
  materiaux: 'Ratios de matériaux',
  prix_materiaux: 'Prix des matériaux',
}

function ReferencesSection({ references }: { references: CostReference[] }) {
  const { notify } = useToast()
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(references.map((r) => [r.code, String(r.value)])),
  )
  const [error, setError] = useState<string | null>(null)
  const save = useApiMutation<CostReference[], { code: string; value: number }[]>(
    (items) => ({ path: '/admin/estimation/references', method: 'PUT', body: { items } }),
    { setData: () => keys.references },
  )
  const changed = references.filter((r) => values[r.code] !== String(r.value))
  const categories = [...new Set(references.map((r) => r.category))]
  const submit = () => {
    setError(null)
    if (changed.some((r) => !values[r.code]?.trim())) return setError('Complétez les valeurs manquantes.')
    const items = changed.map((r) => ({ code: r.code, value: Number(values[r.code]) }))
    const invalid = items.find((i) => !Number.isFinite(i.value) || i.value < 0)
    if (invalid) return setError('Toutes les valeurs doivent être des nombres positifs.')
    save.mutate(items, {
      onSuccess: () => notify('Référentiel enregistré. Les nouvelles simulations l’utilisent.'),
      onError: (e) => setError(errorMessage(e)),
    })
  }
  return (
    <SettingsSection
      padded
      title="Référentiel d’estimation"
      description="Les tarifs et ratios initiaux servent à la démonstration. Vérifiez les unités, les prix et les coefficients auprès de professionnels locaux avant de les utiliser."
    >
      <div className="flex flex-col gap-6">
        {error ? <Alert>{error}</Alert> : null}
        {categories.map((cat) => (
          <fieldset key={cat} className="flex flex-col gap-3">
            <legend className="text-headline mb-2 font-semibold">{CATEGORY_LABELS[cat] ?? cat}</legend>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {references
                .filter((r) => r.category === cat)
                .map((r) => (
                  <Input
                    key={r.code}
                    label={`${r.label} (${r.unit})`}
                    type="number"
                    min={0}
                    step="any"
                    value={values[r.code] ?? ''}
                    hint={r.updated_at ? `Modifié le ${formatDateTime(r.updated_at)}` : undefined}
                    onChange={(e) => setValues({ ...values, [r.code]: e.target.value })}
                  />
                ))}
            </div>
          </fieldset>
        ))}
        <div className="flex items-center gap-3">
          <Button disabled={!changed.length} loading={save.isPending} onClick={submit}>
            Enregistrer {changed.length ? `(${changed.length})` : ''}
          </Button>
        </div>
      </div>
    </SettingsSection>
  )
}

const CSV_TEMPLATE =
  'surface;levels;rooms;construction_type;roof_type;finish_level;region;cost;duration_months;year;note\n' +
  '120;1;6;maconnerie_briques;tole;standard;Analamanga;115000000;5,5;2025;Exemple à remplacer\n'

function ReferenceDataSection() {
  const query = useReferenceProjects()
  const { notify } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [importing, setImporting] = useState(false)
  const remove = useApiMutation<undefined, string>(
    (id) => ({ path: `/admin/estimation/reference-projects/${id}`, method: 'DELETE' }),
    {
      invalidate: [keys.referenceProjects],
    },
  )
  const upload = async (file: File) => {
    setErrors([])
    if (file.size > 1024 * 1024) return setErrors(['Fichier trop volumineux (1 Mo maximum).'])
    const form = new FormData()
    form.append('file', file)
    setImporting(true)
    try {
      const result = await api<{ imported: number; errors: string[] }>(
        '/admin/estimation/reference-projects/import',
        {
          method: 'POST',
          formData: form,
        },
      )
      if (result.errors.length) setErrors(result.errors)
      else notify(`${result.imported} chantier(s) importé(s).`)
      await query.refetch()
    } catch (e) {
      setErrors([errorMessage(e)])
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }
  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`
  return (
    <SettingsSection
      padded
      title="Chantiers de référence"
      description="Pour un projet clôturé, le montant de référence correspond au devis accepté. Les dépenses finales ne sont pas enregistrées. Seuls les projets dont le client a donné son accord sont retenus lors de l’entraînement."
    >
      <div className="flex flex-col gap-4">
        {errors.length ? (
          <Alert title="Import refusé">
            <ul className="list-disc pl-5">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button
            icon={<Upload className="size-4" aria-hidden="true" />}
            loading={importing}
            onClick={() => fileRef.current?.click()}
          >
            Importer un CSV
          </Button>
          <a
            href={templateHref}
            download="chantiers-reference.csv"
            className="text-accent text-body inline-flex items-center gap-1 hover:underline"
          >
            <Download className="size-4" aria-hidden="true" />
            Modèle de fichier
          </a>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void upload(file)
            }}
          />
        </div>
        {query.isPending ? (
          <PageSkeleton />
        ) : query.isError ? (
          <ErrorState error={query.error} />
        ) : query.data.length === 0 ? (
          <p className="text-body text-label-2">
            Aucune donnée. 15 chantiers au minimum sont nécessaires pour entraîner le modèle.
          </p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="text-body w-full [&_td+td]:pl-4 [&_th+th]:pl-4">
              <caption className="text-footnote text-label-2 mb-2 text-left">
                {query.data.length} chantier(s)
              </caption>
              <thead>
                <tr className="text-footnote text-label-2 text-left">
                  <th scope="col" className="py-2 font-medium">
                    Caractéristiques
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Montant de référence
                  </th>
                  <th scope="col" className="hidden py-2 text-right font-medium sm:table-cell">
                    Durée
                  </th>
                  <th scope="col" className="hidden py-2 font-medium sm:table-cell">
                    Source
                  </th>
                  <th scope="col" className="py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {query.data.map((r) => (
                  <tr key={r.id} className="border-separator border-t">
                    <td className="py-2">
                      {formatNumber(r.surface)} m², {r.levels} niv., {constructionLabel(r.construction_type)},{' '}
                      {roofLabel(r.roof_type).toLowerCase()}, {finishLabel(r.finish_level).toLowerCase()} (
                      {r.year})
                    </td>
                    <td className="py-2 text-right whitespace-nowrap tabular-nums">{formatAr(r.cost)}</td>
                    <td className="hidden py-2 text-right whitespace-nowrap sm:table-cell">
                      {formatNumber(r.duration_months)} mois
                    </td>
                    <td className="hidden py-2 sm:table-cell">
                      <Badge>
                        {r.source === 'projet'
                          ? 'Projet clôturé'
                          : r.source === 'import'
                            ? 'Import'
                            : 'Saisie'}
                      </Badge>
                    </td>
                    <td className="py-2 text-right">
                      <Button
                        size="sm"
                        variant="destructive-plain"
                        icon={<Trash2 className="size-4" aria-hidden="true" />}
                        aria-label="Supprimer ce chantier de référence"
                        onClick={() =>
                          remove.mutate(r.id, { onError: (e) => notify(errorMessage(e), 'error') })
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </SettingsSection>
  )
}

// Des versions historiques peuvent manquer de mesures pour l’une des deux cibles.
type Scores = Partial<PredictionModel['metrics']['baseline_rules']>
type HistoricalMetrics = Scores & { baseline_rules?: Scores }

function validMape(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function activationReason(m: HistoricalMetrics) {
  const cost = m.cost?.mape
  const duration = m.duration?.mape
  const ruleCost = m.baseline_rules?.cost?.mape
  const ruleDuration = m.baseline_rules?.duration?.mape
  if (!validMape(cost) || !validMape(duration) || !validMape(ruleCost) || !validMape(ruleDuration)) {
    return 'Mesures incomplètes. La comparaison avec les règles est indisponible pour cette version.'
  }
  return [
    cost >= ruleCost && 'L’erreur sur le coût ne diminue pas.',
    duration > ruleDuration && 'L’erreur sur la durée augmente.',
  ]
    .filter(Boolean)
    .join(' ')
}

function Metrics({ model }: { model: PredictionModel }) {
  const m: HistoricalMetrics = model.metrics
  const row = (label: string, key: 'cost' | 'duration') => {
    const score = m[key]?.mape
    const r2 = m[key]?.r2
    const baseline = m.baseline_rules?.[key]?.mape
    return (
      <tr className="border-separator border-t">
        <th scope="row" className="py-1.5 text-left font-medium">
          {label}
        </th>
        <td className="py-1.5 text-right tabular-nums">
          {validMape(score) ? `${formatNumber(score)} %` : '—'}
        </td>
        <td className="py-1.5 text-right tabular-nums">{Number.isFinite(r2) ? formatNumber(r2) : '—'}</td>
        <td className="py-1.5 text-right tabular-nums">
          {validMape(baseline) ? `${formatNumber(baseline)} %` : '—'}
        </td>
      </tr>
    )
  }
  return (
    <table className="text-footnote w-full [&_tr>*+*]:pl-3">
      <caption className="sr-only">Métriques de validation croisée du modèle v{model.version}</caption>
      <thead>
        <tr className="text-label-2">
          <th scope="col" className="py-1 text-left font-medium">
            Cible
          </th>
          <th scope="col" className="py-1 text-right font-medium">
            MAPE du modèle
          </th>
          <th scope="col" className="py-1 text-right font-medium">
            R²
          </th>
          <th scope="col" className="py-1 text-right font-medium">
            MAPE des règles
          </th>
        </tr>
      </thead>
      <tbody>
        {row('Coût', 'cost')}
        {row('Durée', 'duration')}
      </tbody>
    </table>
  )
}

function ModelsSection() {
  const query = useModels()
  const { notify } = useToast()
  const [alpha, setAlpha] = useState('1')
  const [automatic, setAutomatic] = useState(true)
  const [manualModel, setManualModel] = useState<PredictionModel | null>(null)
  const [error, setError] = useState<string | null>(null)
  const train = useApiMutation<PredictionModel, { alpha: number; activate_if_better: boolean }>(
    (body) => ({ path: '/admin/estimation/models/train', method: 'POST', body }),
    {
      invalidate: [keys.models],
    },
  )
  const activate = useApiMutation<PredictionModel, string>(
    (id) => ({ path: `/admin/estimation/models/${id}/activate`, method: 'POST' }),
    {
      invalidate: [keys.models],
    },
  )
  const deactivate = useApiMutation<undefined>(
    () => ({ path: '/admin/estimation/models/deactivate', method: 'POST' }),
    {
      invalidate: [keys.models],
    },
  )
  const active = query.data?.find((m) => m.active)
  const busy = train.isPending || activate.isPending || deactivate.isPending
  const activateVersion = async (m: PredictionModel) => {
    try {
      await activate.mutateAsync(m.id)
      notify(`Modèle v${m.version} activé.`)
      setManualModel(null)
    } catch (e) {
      notify(errorMessage(e), 'error')
    }
  }
  return (
    <SettingsSection
      padded
      title="Modèle de prédiction"
      description="La régression ridge s’applique aux simulations enregistrées. Elle nécessite au moins 15 chantiers utilisables. Le simulateur public utilise des modèles expérimentaux distincts."
    >
      <div className="flex flex-col gap-5">
        {error ? <Alert>{error}</Alert> : null}
        {query.isSuccess && (
          <p className="text-body">
            Méthode en service :{' '}
            <strong>{active ? `modèle v${active.version}` : 'calcul par référentiel (règles)'}</strong>
          </p>
        )}
        <Checkbox
          label="Activer automatiquement si les deux critères sont remplis"
          description="En validation croisée, l’erreur moyenne en pourcentage (MAPE) doit diminuer pour le coût et rester stable ou diminuer pour la durée, par rapport aux règles."
          checked={automatic}
          disabled={busy}
          onChange={(e) => setAutomatic(e.target.checked)}
        />
        <div className="flex flex-wrap items-end gap-3">
          <Input
            label="Régularisation (alpha)"
            type="number"
            min={0.001}
            max={1000}
            step="any"
            value={alpha}
            onChange={(e) => setAlpha(e.target.value)}
            className="w-40"
          />
          <Button
            icon={<Brain className="size-4" aria-hidden="true" />}
            loading={train.isPending}
            disabled={busy || !query.isSuccess}
            onClick={() => {
              setError(null)
              const a = Number(alpha)
              if (!Number.isFinite(a) || a < 0.001 || a > 1000)
                return setError('Alpha doit être compris entre 0,001 et 1 000.')
              train.mutate(
                { alpha: a, activate_if_better: automatic },
                {
                  onSuccess: (m) =>
                    notify(
                      m.active
                        ? `Modèle v${m.version} entraîné et activé.`
                        : `Modèle v${m.version} entraîné, non activé.`,
                    ),
                  onError: (e) => setError(errorMessage(e)),
                },
              )
            }}
          >
            Entraîner
          </Button>
          {active ? (
            <Button
              variant="secondary"
              loading={deactivate.isPending}
              disabled={busy}
              onClick={() =>
                deactivate.mutate(undefined, {
                  onSuccess: () => notify('Retour au calcul par règles.'),
                  onError: (e) => notify(errorMessage(e), 'error'),
                })
              }
            >
              Revenir aux règles
            </Button>
          ) : null}
        </div>
        {query.isPending ? (
          <PageSkeleton />
        ) : query.isError ? (
          <ErrorState error={query.error} />
        ) : (
          <ul className="flex flex-col gap-3">
            {query.data.map((m) => (
              <li key={m.id} className="rounded-card border-separator flex flex-col gap-3 border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-headline font-semibold">
                    Version {m.version} {m.active ? <Badge tone="success">Active</Badge> : null}{' '}
                    {m.metrics.better_than_rules ? (
                      <Badge tone="accent">Deux critères remplis</Badge>
                    ) : (
                      <Badge tone="warning">Critères non remplis</Badge>
                    )}
                  </p>
                  {!m.active ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        m.metrics.better_than_rules ? void activateVersion(m) : setManualModel(m)
                      }
                    >
                      Activer
                    </Button>
                  ) : null}
                </div>
                <p className="text-footnote text-label-2">
                  {m.sample_count} chantiers
                  {Number.isFinite(m.metrics.folds) && ` · validation croisée en ${m.metrics.folds} blocs`}
                  {Number.isFinite(m.metrics.alpha) && ` · alpha ${formatNumber(m.metrics.alpha)}`}
                  {' · '}
                  {formatDateTime(m.created_at)}
                </p>
                <Metrics model={m} />
                {!m.metrics.better_than_rules && (
                  <p className="text-footnote text-label-2">{activationReason(m.metrics)}</p>
                )}
              </li>
            ))}
          </ul>
        )}
        {manualModel && (
          <ConfirmDialog
            open
            title={`Activer la version ${manualModel.version} malgré ses résultats ?`}
            description="Cette version ne remplit pas les critères d’activation automatique. Elle remplacera la méthode actuelle pour les prochaines estimations enregistrées."
            confirmLabel="Activer manuellement"
            onConfirm={() => activateVersion(manualModel)}
            onClose={() => setManualModel(null)}
          >
            <Metrics model={manualModel} />
          </ConfirmDialog>
        )}
      </div>
    </SettingsSection>
  )
}

export function EstimationPage() {
  const references = useReferences()
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Estimation et prédiction"
        description="Référentiel de coûts, données d’apprentissage et modèle de prédiction."
      />
      <ModelsSection />
      {references.isPending ? (
        <PageSkeleton />
      ) : references.isError ? (
        <ErrorState error={references.error} onRetry={() => void references.refetch()} />
      ) : (
        <ReferencesSection key={references.dataUpdatedAt} references={references.data} />
      )}
      <ReferenceDataSection />
    </div>
  )
}
