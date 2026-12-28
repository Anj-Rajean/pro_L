import { useState } from 'react'
import { Link } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { api } from '@/lib/api'
import { cn } from '@/lib/cn'

import { AI_DEFAULT_REGION, v2Initial, v2Payload } from '../ai/aiDetails'
import type { AiCatalog, AiProjectResult } from '../ai/types'
import { formatAr } from '../business/labels'
import { HouseThumbnail } from './HousePreview'
import { plans, preset, selectedPlan, singleStorey, type Plan } from './models'
import { RecordHouse } from './RecordHouse'

/** Présentation des maisons : une seule en grand, en 3D, et les autres à portée de main. */
export function Catalogue() {
  const [plan, choose] = useState(() => selectedPlan('Imerina'))
  const [changed, setChanged] = useState(false)
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [pending, setPending] = useState('')
  const [failed, setFailed] = useState('')
  const price = prices[plan.name]

  async function estimate(p: Plan) {
    setPending(p.name)
    setFailed('')
    try {
      const catalog = await api<AiCatalog>('/ai/catalog', { auth: false })
      const values = v2Initial(catalog, catalog.v2_detail_fields)
      if ('nb_chambres' in values) values.nb_chambres = String(p.beds)
      const result = await api<AiProjectResult>('/ai/simulation', {
        method: 'POST',
        auth: false,
        body: { ...preset(p, AI_DEFAULT_REGION), details: v2Payload(catalog, values) },
      })
      setPrices((old) => ({ ...old, [p.name]: result.cost_mga }))
    } catch {
      setFailed(p.name)
    } finally {
      setPending('')
    }
  }

  return (
    <section
      id="modeles"
      data-spy="modeles"
      aria-labelledby="catalogue-title"
      className="mx-auto max-w-6xl scroll-mt-14 px-5 pt-6 pb-20 sm:px-10 lg:pb-28"
    >
      <h2 id="catalogue-title" className="sr-only">
        Les cinq maisons
      </h2>
      <RecordHouse
        card
        interactive
        record={{ ...preset(plan, 'Analamanga'), house_model: plan.name }}
        className="h-72 w-full sm:h-[32rem]"
      />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-10 gap-y-5">
        <div className="min-w-0" aria-live="polite">
          <h3 key={plan.name} className={cn('text-title2 sm:text-title1 font-semibold', changed && 'unmask')}>
            {plan.style}
          </h3>
          <p className="text-body text-label-2 mt-1">
            {plan.surface} m² · {plan.beds} chambres ·{' '}
            {singleStorey(plan) ? 'plain-pied' : 'jusqu’à 4 niveaux'}
          </p>
          {price !== undefined ? (
            <p className="unmask text-body mt-1 tabular-nums">Environ {formatAr(price)}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {price === undefined ? (
            <Button
              variant="plain"
              size="lg"
              className="max-sm:w-full"
              disabled={!!pending}
              loading={pending === plan.name}
              onClick={() => void estimate(plan)}
            >
              Voir le prix
            </Button>
          ) : null}
          <Link
            to={`/simulation?modele=${plan.name}`}
            className={buttonClass('primary', 'lg', 'max-sm:order-first max-sm:w-full')}
          >
            Adapter cette maison
          </Link>
        </div>
      </div>
      {failed === plan.name ? (
        <p role="alert" className="text-danger text-footnote mt-3">
          Le prix ne s’affiche pas. Réessayez dans un instant.
        </p>
      ) : null}
      <fieldset className="mt-12">
        <legend className="sr-only">Maisons</legend>
        <div className="grid grid-cols-5 gap-2 sm:gap-6">
          {plans.map((p) => (
            <label key={p.name} className="house-choice">
              <input
                type="radio"
                name="maison"
                value={p.name}
                aria-label={p.style}
                checked={p === plan}
                onChange={() => {
                  choose(p)
                  setChanged(true)
                }}
                className="sr-only"
              />
              <HouseThumbnail plan={p} />
              <span aria-hidden="true" className="text-footnote mt-2 hidden text-center sm:block">
                {p.style}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-footnote text-label-2 mt-8">
        Images indicatives, pas des plans validés.
        {price !== undefined ? ' Prix estimé par IA, en Analamanga, finition standard.' : null}
      </p>
    </section>
  )
}
