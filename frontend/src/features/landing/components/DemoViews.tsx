import { useState } from 'react'

import type { Task } from '../../business/types'
import { CalendarView } from '../../planning/CalendarView'
import { GanttView } from '../../planning/GanttView'
import { KanbanView } from '../../planning/KanbanView'
import type { Row } from '../../planning/model'
import { PertView } from '../../planning/PertView'
import { TableView } from '../../planning/TableView'
import { TaskSheet } from '../../planning/TaskSheet'
import { DEMO_PROJECT, DEMO_ROWS, DEMO_TODAY } from '../data/demo'
import { Play, TabPanel, Tabs } from './ui'

const VIEWS = {
  gantt: GanttView,
  tableau: TableView,
  calendrier: CalendarView,
  kanban: KanbanView,
  cpm: PertView,
}
type View = keyof typeof VIEWS
const OPTIONS: { value: View; label: string }[] = [
  { value: 'gantt', label: 'Gantt' },
  { value: 'tableau', label: 'Tableau' },
  { value: 'calendrier', label: 'Calendrier' },
  { value: 'kanban', label: 'Kanban' },
  { value: 'cpm', label: 'CPM' },
]

const ignore = () => undefined

/** Vues réelles du planning, en lecture seule sur le projet d'exemple : aucun appel au serveur. */
export default function DemoViews({ id, rows }: { id: string; rows: Row[] }) {
  const [view, setView] = useState<View>('gantt')
  const [open, setOpen] = useState<Task | null>(null)
  const row = open ? DEMO_ROWS.find((r) => r.task.id === open.id) : undefined
  const View = VIEWS[view]
  return (
    <>
      <Tabs
        id={id}
        label="Vue du planning"
        value={view}
        options={OPTIONS}
        onChange={setView}
        className="mb-5"
      />
      <TabPanel id={id} value={view}>
        <Play className="play-gantt">
          {rows.length ? (
            <View
              project={DEMO_PROJECT}
              rows={rows}
              today={DEMO_TODAY}
              fromStart
              onOpen={setOpen}
              onAction={ignore}
            />
          ) : (
            <p className="text-body text-label-2 py-10 text-center">
              Aucune tâche ne correspond aux filtres.
            </p>
          )}
        </Play>
      </TabPanel>
      {row ? (
        <TaskSheet project={DEMO_PROJECT} row={row} onAction={ignore} onClose={() => setOpen(null)} />
      ) : null}
    </>
  )
}
