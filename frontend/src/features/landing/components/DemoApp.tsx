import { RotateCcw } from 'lucide-react'
import { useState } from 'react'

import { BrandMark } from '@/components/layout/Brand'
import { Button } from '@/components/ui/Button'

import { PROJECT_STATUS } from '../../business/labels'
import { StatusBadge } from '../../business/StatusBadge'
import { matches, withAncestors } from '../../planning/model'
import { OverviewView } from '../../planning/OverviewView'
import { PlanningToolbar } from '../../planning/PlanningToolbar'
import { DEMO_PROJECT, DEMO_ROWS, DEMO_TODAY, DEMO_TOTAL_DAYS } from '../data/demo'
import DemoViews from './DemoViews'
import { MaterialsTable } from './MaterialsTable'
import { panelClass } from './styles'
import { Example, TabPanel, Tabs } from './ui'

const PAGES = [
  { value: 'planning', label: 'Planning' },
  { value: 'bord', label: 'Vue d’ensemble' },
  { value: 'materiaux', label: 'Matériaux' },
] as const
type Page = (typeof PAGES)[number]['value']

function Workspace() {
  const [page, setPage] = useState<Page>('planning')
  const [filters, setFilters] = useState(new URLSearchParams())
  const kept = DEMO_ROWS.filter((row) => matches(row, filters))
  const rows = withAncestors(DEMO_ROWS, kept)
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(filters)
    if (value) next.set(key, value)
    else next.delete(key)
    setFilters(next)
  }
  return (
    <>
      <div className="border-separator bg-surface flex items-center gap-4 border-b px-4 py-2.5">
        <BrandMark className="text-label h-4 w-auto shrink-0" />
        <Tabs id="demo" label="Pages de la démonstration" value={page} options={PAGES} onChange={setPage} />
      </div>
      <div className="p-4 sm:p-8">
        <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <h3 className="text-title2 font-semibold">{DEMO_PROJECT.name}</h3>
          <StatusBadge map={PROJECT_STATUS} status={DEMO_PROJECT.status} />
          <p className="text-footnote text-label-2 sm:ml-auto">
            {DEMO_PROJECT.progress} % réalisé · {DEMO_TOTAL_DAYS} jours ouvrés
          </p>
        </div>
        <TabPanel id="demo" value={page}>
          {page === 'bord' ? (
            <OverviewView
              project={DEMO_PROJECT}
              rows={DEMO_ROWS}
              today={DEMO_TODAY}
              onOpen={() => setPage('planning')}
              onAction={() => undefined}
            />
          ) : page === 'planning' ? (
            <div className="flex flex-col gap-5">
              <PlanningToolbar
                stages={DEMO_PROJECT.stages}
                params={filters}
                shown={kept.length}
                total={DEMO_ROWS.length}
                onChange={change}
                onReset={() => setFilters(new URLSearchParams())}
              />
              <div>
                <DemoViews id="demo-vue" rows={rows} />
              </div>
            </div>
          ) : (
            <div className="border-separator bg-surface rounded-card border p-5">
              <MaterialsTable />
            </div>
          )}
        </TabPanel>
      </div>
    </>
  )
}

/** Application miniature : tout reste dans la page, rien n'est envoyé ni enregistré. */
export default function DemoApp() {
  const [run, setRun] = useState(0)
  return (
    <>
      <div className={`${panelClass} bg-background overflow-hidden`}>
        <Workspace key={run} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-2">
        <Example>Projet fictif, situation au 26 juillet. Rien n’est enregistré.</Example>
        <Button
          variant="plain"
          icon={<RotateCcw className="size-4" aria-hidden="true" />}
          onClick={() => setRun(run + 1)}
        >
          Réinitialiser la démonstration
        </Button>
      </div>
    </>
  )
}
