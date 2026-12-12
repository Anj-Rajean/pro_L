import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import type { AiProjectResult } from '../ai/types'
import type { CharacteristicsForm } from '../business/schemas'
import { constructionLabel, roofLabel, formatAr } from '../business/labels'

interface Snapshot {
  name: string
  form: CharacteristicsForm
  result: AiProjectResult
}
export function Compare({ current }: { current: Snapshot | null }) {
  const [items, set] = useState<Snapshot[]>([])
  if (!current && !items.length) return null
  return (
    <section aria-label="Comparaison temporaire" className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {current && (
          <Button
            variant="secondary"
            disabled={items.length >= 3 || items.some((s) => s.result === current.result)}
            onClick={() => set([...items, current])}
          >
            Ajouter au comparatif
          </Button>
        )}
        <p className="text-label-2 text-footnote">Jusqu’à trois estimations pendant cette visite.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {items.map(({ name, form, result }, i) => (
          <article key={i} className="border-separator border-t py-3 text-sm">
            <h3 className="text-headline font-semibold">
              {name} · {form.surface} m²
            </h3>
            <p>
              {form.region} · {form.rooms} pièces · {form.levels} niv.
            </p>
            <p>
              {constructionLabel(form.construction_type)} · {roofLabel(form.roof_type)}
            </p>
            <p className="my-2 font-semibold">
              {formatAr(result.cost_mga)} · {result.duration_total_days} jours
            </p>
            <Button variant="plain" size="sm" onClick={() => set(items.filter((_, index) => index !== i))}>
              Retirer {name}
            </Button>
          </article>
        ))}
      </div>
    </section>
  )
}
