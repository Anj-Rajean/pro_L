import { ListFilter, Search } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'

import { PRIORITY_OPTIONS, TASK_STATUS } from '../business/labels'
import type { Stage } from '../business/types'
import { FILTER_KEYS } from './model'
import { MoreOptions } from './MoreOptions'

const STATUSES = Object.entries(TASK_STATUS).map(([value, { label }]) => ({ value, label }))

/** Filtres peu utilisés, rangés sous « Plus de filtres ». */
const RARE = ['priorite', 'du', 'au', 'critiques', 'sous', 'finies']

export function PlanningToolbar({
  stages,
  params,
  shown,
  total,
  onChange,
  onReset,
  exportMenu,
}: {
  stages: Stage[]
  params: URLSearchParams
  shown: number
  total: number
  onChange: (key: string, value: string) => void
  onReset: () => void
  exportMenu?: ReactNode
}) {
  const panelId = useId()
  const active = FILTER_KEYS.filter((key) => key !== 'q' && params.get(key)).length
  const [open, setOpen] = useState(false)
  // Un filtre actif n'est jamais caché.
  const [more, setMore] = useState(() => RARE.some((key) => params.has(key)))
  const value = (key: string) => params.get(key) ?? ''
  return (
    <div className="flex flex-col gap-3 print:hidden">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:flex sm:flex-wrap">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search
            aria-hidden="true"
            className="text-label-2 pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            label="Rechercher une tâche"
            hideLabel
            type="search"
            data-task-search
            placeholder="Rechercher une tâche"
            maxLength={100}
            value={value('q')}
            onChange={(e) => onChange('q', e.target.value)}
            className="[&_input]:pl-9"
          />
        </div>
        <Button
          icon={<ListFilter className="size-4" aria-hidden="true" />}
          variant={active ? 'primary' : 'secondary'}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => setOpen(!open)}
        >
          {active ? `Filtres (${active})` : 'Filtres'}
        </Button>
        {exportMenu && <div className="sm:order-last">{exportMenu}</div>}
        {active || value('q') ? (
          <Button variant="plain" onClick={onReset}>
            Réinitialiser
          </Button>
        ) : null}
        <p
          role="status"
          className="text-footnote text-label-2 ml-auto tabular-nums max-sm:col-span-2 max-sm:col-start-2"
        >
          {shown !== total && `${shown} sur `}
          {total} {total > 1 ? 'tâches' : 'tâche'}
        </p>
      </div>
      {open ? (
        <div id={panelId} className="expand">
          <div className="border-separator grid gap-4 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3">
            <Select
              label="Étape"
              placeholder="Toutes"
              options={stages.map((s) => ({ value: s.id, label: s.name }))}
              value={value('etape')}
              onChange={(e) => onChange('etape', e.target.value)}
            />
            <Select
              label="Statut"
              placeholder="Tous"
              options={STATUSES}
              value={value('statut')}
              onChange={(e) => onChange('statut', e.target.value)}
            />
            <div className="flex items-end pb-2.5">
              <Checkbox
                label="Échéances dépassées uniquement"
                checked={value('retard') === '1'}
                onChange={(e) => onChange('retard', e.target.checked ? '1' : '')}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <MoreOptions title="Plus de filtres" open={more} onToggle={() => setMore(!more)}>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Select
                    label="Priorité"
                    placeholder="Toutes"
                    options={PRIORITY_OPTIONS}
                    value={value('priorite')}
                    onChange={(e) => onChange('priorite', e.target.value)}
                  />
                  <Input
                    label="À partir du"
                    type="date"
                    value={value('du')}
                    onChange={(e) => onChange('du', e.target.value)}
                  />
                  <Input
                    label="Jusqu’au"
                    type="date"
                    value={value('au')}
                    onChange={(e) => onChange('au', e.target.value)}
                  />
                  <div className="flex flex-wrap gap-x-6 gap-y-3 sm:col-span-3">
                    <Checkbox
                      label="Critiques uniquement"
                      checked={value('critiques') === '1'}
                      onChange={(e) => onChange('critiques', e.target.checked ? '1' : '')}
                    />
                    <Checkbox
                      label="Masquer les sous-tâches"
                      checked={value('sous') === '0'}
                      onChange={(e) => onChange('sous', e.target.checked ? '0' : '')}
                    />
                    <Checkbox
                      label="Masquer les tâches terminées"
                      checked={value('finies') === '0'}
                      onChange={(e) => onChange('finies', e.target.checked ? '0' : '')}
                    />
                  </div>
                </div>
              </MoreOptions>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
