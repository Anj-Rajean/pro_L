import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/inter'
import '@/styles/index.css'

import { HouseIllustration, type HouseSpec } from '@/components/house-illustration'

import { CONFIGS } from './configs'

/** Banc d'essai des illustrations, servi uniquement par Vite en développement (hors application). */
const byId = (id: string): HouseSpec => CONFIGS.find((c) => c.id === id) ?? CONFIGS[0]!
const C = byId('C')
const H = byId('H')

function Gallery() {
  const [live, setLive] = useState(C)
  return (
    <main className="p-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        {CONFIGS.map(({ id, ...spec }) => (
          <figure key={id} data-config={id} className="border-separator rounded-xl border p-2">
            <HouseIllustration {...spec} className="bg-surface-2 h-44 w-full rounded-lg" />
            <figcaption className="text-footnote mt-1 text-center">
              {id} · {spec.surface} m² · {spec.floorCount === 1 ? 'RDC' : `R+${spec.floorCount - 1}`}
            </figcaption>
          </figure>
        ))}
      </div>
      <section aria-label="Tailles" className="mt-6 flex items-end gap-4">
        <HouseIllustration {...H} size="small" className="h-24 w-32" />
        <HouseIllustration {...H} size="medium" className="h-44 w-60" />
        <HouseIllustration {...H} size="large" note className="h-80 w-96" />
      </section>
      <section aria-label="Saisie" className="mt-6">
        <label>
          Niveaux{' '}
          <input
            type="number"
            min={1}
            max={5}
            value={live.floorCount}
            onChange={(e) => setLive({ ...live, floorCount: Number(e.target.value) })}
          />
        </label>
        <div data-testid="live">
          <HouseIllustration {...live} size="large" />
        </div>
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<Gallery />)
