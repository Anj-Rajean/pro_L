import { lazy } from 'react'

import { Deferred } from './Deferred'
import { Section } from './ui'

const DemoApp = lazy(() => import('./DemoApp'))

export function InteractiveDemo() {
  return (
    <Section
      id="fonctionnalites"
      spy="fonctionnalites"
      title="Découvrez IOLTY en action."
      text="Planning, avancement et matériaux d’un projet fictif : changez de vue, filtrez les tâches et ouvrez-les pour voir leurs dépendances."
    >
      <Deferred className="mt-12 min-h-[48rem]">
        <DemoApp />
      </Deferred>
    </Section>
  )
}
