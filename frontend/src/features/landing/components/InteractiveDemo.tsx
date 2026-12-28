import { lazy } from 'react'

import { Deferred } from './Deferred'
import { Section } from './ui'

const DemoApp = lazy(() => import('./DemoApp'))

export function InteractiveDemo() {
  return (
    <Section
      id="fonctionnalites"
      spy="fonctionnalites"
      title="Le planning, comme dans l’application"
      text="Un chantier inventé, à manipuler librement. Ouvrez une tâche pour voir ce qu’elle attend."
    >
      <Deferred className="min-h-[48rem]">
        <DemoApp />
      </Deferred>
    </Section>
  )
}
