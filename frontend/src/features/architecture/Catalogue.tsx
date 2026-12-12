import { Footprint } from './Footprint'
import { SlidersHorizontal, ArrowUpRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { AI_DEFAULT_REGION, v2Initial, v2Payload } from '../ai/aiDetails'
import type { AiCatalog, AiProjectResult } from '../ai/types'
import { constructionLabel, roofLabel, levelsLabel, formatAr } from '../business/labels'
import { plans, preset } from './models'

const empty = { style: '', surface: '', beds: '', levels: '', budget: '' }
export function Catalogue() {
  const [filters, set] = useState(empty)
  const [limit, show] = useState(6)
  const [expanded, toggle] = useState(false)
  const count = Object.values(filters).filter(Boolean).length
  const [order, sort] = useState('default')
  const [prices, save] = useState<Record<string, number>>({})
  const [pending, wait] = useState('')
  const [error, fail] = useState('')
  const field = (key: keyof typeof filters) => ({
    value: filters[key],
    onChange: (e: { target: { value: string } }) => {
      show(6)
      set({ ...filters, [key]: e.target.value })
    },
  })
  async function estimate(p: (typeof plans)[number]) {
    wait(p.name)
    fail('')
    try {
      const catalog = await api<AiCatalog>('/ai/catalog', { auth: false })
      const values = v2Initial(catalog, catalog.v2_detail_fields)
      if ('nb_chambres' in values) values.nb_chambres = String(p.beds)
      const result = await api<AiProjectResult>('/ai/simulation', {
        method: 'POST',
        auth: false,
        body: { ...preset(p, AI_DEFAULT_REGION), details: v2Payload(catalog, values) },
      })
      save((old) => ({ ...old, [p.name]: result.cost_mga }))
    } catch {
      fail(p.name)
    } finally {
      wait('')
    }
  }
  const visible = plans.filter(
    (p) =>
      (!filters.style || p.style === filters.style) &&
      (!filters.surface || p.surface <= +filters.surface) &&
      p.beds >= +filters.beds &&
      (!filters.levels || p.levels === +filters.levels) &&
      (!filters.budget || (prices[p.name] ?? Infinity) <= +filters.budget),
  )
  if (order === 'small') visible.sort((a, b) => a.surface - b.surface)
  if (order === 'large') visible.sort((a, b) => b.surface - a.surface)
  if (order === 'budget') visible.sort((a, b) => (prices[a.name] ?? Infinity) - (prices[b.name] ?? Infinity))
  return (
    <section
      id="modeles"
      data-spy="modeles"
      aria-labelledby="catalogue-title"
      className="mx-auto max-w-7xl scroll-mt-24 px-5 py-12 sm:py-16"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="atelier-index mb-3">Collection · Madagascar</p>
          <h2 id="catalogue-title" className="atelier-heading">
            Maisons à personnaliser
          </h2>
          <p className="text-label-2 mt-2">
            Ouvrez une maison en 3D pour adapter ses dimensions et ses matériaux.
          </p>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Button
            variant="secondary"
            className="lg:hidden"
            aria-controls="model-filters"
            aria-expanded={expanded}
            onClick={() => toggle(!expanded)}
          >
            <SlidersHorizontal size={16} />
            Filtres{count > 0 && ' (' + String(count) + ')'}
          </Button>
          <Select
            label="Trier les maisons"
            className="min-w-0 flex-1"
            hideLabel
            value={order}
            onChange={(e) => sort(e.target.value)}
            options={[
              { value: 'default', label: 'Sélection IOLTY' },
              { value: 'small', label: 'Surface croissante' },
              { value: 'large', label: 'Surface décroissante' },
              { value: 'budget', label: 'Prix croissant' },
            ]}
          />
        </div>
      </div>
      <div
        id="model-filters"
        className={`mt-5 gap-3 sm:grid-cols-2 lg:grid lg:grid-cols-5 ${expanded ? 'grid' : 'hidden'}`}
      >
        <Select
          label="Style"
          placeholder="Tous les styles"
          options={plans.map((p) => ({ label: p.style, value: p.style }))}
          {...field('style')}
        />
        <Input type="number" min={0} label="Surface maximale (m²)" {...field('surface')} />
        <Input type="number" min={0} label="Chambres minimum" {...field('beds')} />
        <Select
          label="Niveaux"
          placeholder="Tous"
          options={['1', '2'].map((value) => ({ value, label: value }))}
          {...field('levels')}
        />
        <Input type="number" min={0} label="Budget maximal (Ar)" {...field('budget')} />
      </div>
      <div className="my-5 flex flex-wrap items-center gap-x-4 gap-y-1">
        <strong role="status" className="text-sm">
          {visible.length} modèle{visible.length !== 1 ? 's' : ''} sur {plans.length}
        </strong>
        {count > 0 && (
          <Button
            variant="plain"
            size="sm"
            onClick={() => {
              set(empty)
              show(6)
            }}
          >
            Effacer les filtres
          </Button>
        )}
        <p className="text-label-2 text-footnote">
          Prix indicatifs par IA · Analamanga, finition standard. Le budget filtre les maisons déjà chiffrées.
        </p>
      </div>
      {!visible.length && (
        <div className="bg-surface-2 rounded-card px-5 py-8 text-center">
          <h3 className="text-headline font-semibold">Aucune maison pour ces critères</h3>
          <p className="text-label-2 mt-2">
            {filters.budget
              ? 'Retirez le plafond de budget pour découvrir et chiffrer d’autres maisons.'
              : 'Essayez une surface plus grande ou moins de chambres.'}
          </p>
          {filters.budget && (
            <Button className="mt-4" variant="secondary" onClick={() => set({ ...filters, budget: '' })}>
              Retirer le budget
            </Button>
          )}
        </div>
      )}
      <div className="grid gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
        {visible.slice(0, limit).map((p) => (
          <article key={p.name} className="model-plate relative flex min-w-0 flex-col">
            <div className="relative">
              <img
                loading="lazy"
                width="720"
                height="480"
                className="rounded-card w-full"
                src={'/maisons/' + String(plans.indexOf(p)) + '.webp'}
                alt={'Perspective de ' + p.name}
              />
              <span className="bg-surface text-label rounded-control absolute bottom-3 left-3 px-3 py-1.5 text-sm font-semibold tabular-nums">
                {p.surface} m²
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <h3 className="text-title3 flex items-center gap-2 font-semibold">
                <Footprint plan={p} />
                {p.name}
              </h3>
              <span className="text-label-2 text-sm">
                {levelsLabel(p.levels)} · {p.beds} ch.
              </span>
            </div>
            <p>{p.style}</p>
            <p className="text-label-2 text-footnote my-2">
              {constructionLabel(p.construction_type)} · {roofLabel(p.roof_type)}
            </p>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
              <Link
                className="text-accent after:rounded-card inline-flex min-h-11 items-center gap-1 font-semibold after:absolute after:inset-0 hover:underline focus-visible:after:ring-2"
                to={'/simulation?modele=' + p.name}
              >
                Personnaliser <span className="sr-only">{p.name}</span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
              {prices[p.name] !== undefined ? (
                <strong role="status" className="tabular-nums">
                  {formatAr(prices[p.name])}
                </strong>
              ) : (
                <Button
                  className="relative"
                  variant="secondary"
                  size="sm"
                  disabled={!!pending}
                  loading={pending === p.name}
                  onClick={() => void estimate(p)}
                >
                  Chiffrer
                </Button>
              )}
            </div>
            {error === p.name && (
              <p role="alert" className="text-danger text-sm">
                Estimation indisponible. Réessayez dans un instant.
              </p>
            )}
          </article>
        ))}
      </div>
      {visible.length > limit && (
        <div className="mt-8 text-center">
          <Button variant="secondary" onClick={() => show(limit + 6)}>
            Voir {Math.min(6, visible.length - limit)} autres maisons
          </Button>
        </div>
      )}
    </section>
  )
}
