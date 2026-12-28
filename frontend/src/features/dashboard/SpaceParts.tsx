import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { buttonClass } from '@/components/ui/Button'

import type { Todo } from '../business/journey'

/** Rubrique sans cadre : un titre, puis des lignes. */
export function SpaceSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="text-title3 mb-2 font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  )
}

/** Ligne entièrement cliquable : le sujet à gauche, la valeur à droite. */
export function SpaceRow({
  to,
  title,
  detail,
  value,
}: {
  to: string
  title: string
  detail: string
  value?: ReactNode
}) {
  return (
    <li className="border-separator border-t first:border-0">
      <Link
        to={to}
        className="hover:bg-fill/40 -mx-4 flex min-h-11 items-baseline justify-between gap-6 px-4 py-4 transition-colors motion-reduce:transition-none sm:rounded-xl"
      >
        <span className="min-w-0">
          <span className="text-body block font-semibold wrap-anywhere">{title}</span>{' '}
          <span className="text-footnote text-label-2 mt-0.5 block wrap-anywhere">{detail}</span>
        </span>
        {value ? <span className="text-body shrink-0 text-right tabular-nums">{value}</span> : null}
      </Link>
    </li>
  )
}

/** Ce que la personne doit faire ; un seul bouton plein, pour la première décision. */
export function TodoList({ todos }: { todos: Todo[] }) {
  if (!todos.length) return null
  return (
    <section aria-label="À faire">
      <ul className="divide-separator divide-y">
        {todos.map((todo, index) => (
          <li
            key={todo.key}
            className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 py-6 first:pt-0"
          >
            <div className="min-w-0 max-sm:basis-full">
              <h2 className="text-title3 font-semibold tracking-tight wrap-anywhere">{todo.title}</h2>
              <p className="text-body text-label-2 mt-1 wrap-anywhere">{todo.detail}</p>
            </div>
            <Link
              to={todo.to}
              className={buttonClass(index ? 'secondary' : 'primary', 'md', 'max-sm:w-full')}
            >
              {todo.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
