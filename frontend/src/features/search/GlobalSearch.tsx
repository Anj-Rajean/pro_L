import { Search } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Link, useMatch } from 'react-router'

import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Skeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'
import { includesAll } from '@/lib/text'

import { useDemands, useProject, useProjects, useQuotes, useSimulations } from '../business/queries'

const LIMIT = 5

interface Result {
  id: string
  to: string
  title: string
  detail: string
}

/** Filtre les listes que l'API accorde déjà à l'utilisateur : rien d'autre n'est consultable. */
function SearchResults({ onClose }: { onClose: () => void }) {
  const { user, can } = useAuth()
  const any = (...permissions: string[]) => permissions.some(can)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  // Seul un client possède des simulations enregistrées.
  const simulated = user?.role_kind === 'CLIENT' && can('simulations.run')
  const demanded = any('demands.read_own', 'demands.read_assigned', 'projects.read_all')
  const quoted = any('quotes.read_own', 'quotes.manage_assigned', 'projects.read_all')
  const built = any('projects.read_own', 'projects.read_assigned', 'projects.read_all')
  const simulations = useSimulations(simulated)
  const demands = useDemands('', demanded)
  const quotes = useQuotes(quoted)
  const projects = useProjects(built)
  const match = useMatch('/projets/:id/*')
  const project = useProject(built && match ? (match.params.id ?? null) : null).data
  const queries = [
    ...(simulated ? [simulations] : []),
    ...(demanded ? [demands] : []),
    ...(quoted ? [quotes] : []),
    ...(built ? [projects] : []),
  ]
  const failed = queries.find((query) => query.isError)

  const all: [string, Result[]][] = [
    [
      'Tâches du projet',
      project
        ? project.tasks.map((task) => ({
            id: task.id,
            title: task.name,
            detail: project.name,
            to: '/projets/' + project.id + '/planning?task=' + task.id,
          }))
        : [],
    ],
    [
      'Projets',
      (projects.data ?? []).map((p) => ({
        id: p.id,
        to: `/projets/${p.id}`,
        title: p.name,
        detail: `${p.reference} · ${p.city}`,
      })),
    ],
    [
      'Devis',
      (quotes.data ?? []).map((x) => ({
        id: x.id,
        to: `/devis/${x.id}`,
        title: x.reference,
        detail: x.request_title,
      })),
    ],
    [
      'Demandes',
      (demands.data ?? []).map((d) => ({
        id: d.id,
        to: `/demandes/${d.id}`,
        title: d.title,
        detail: `${d.reference} · ${d.city}`,
      })),
    ],
    [
      'Simulations',
      (simulations.data ?? []).map((s) => ({
        id: s.id,
        to: `/simulations/${s.id}`,
        title: s.label ?? 'Simulation sans nom',
        detail: `${s.surface} m²${s.region ? ` · ${s.region}` : ''}`,
      })),
    ],
  ]
  const groups = q.trim()
    ? all
        .map(([name, items]) => ({ name, items: items.filter((r) => includesAll(q, r.title, r.detail)) }))
        .filter((g) => g.items.length)
    : []
  const count = groups.reduce((n, g) => n + g.items.length, 0)
  const searching = Boolean(q.trim())
  const loading = queries.some((query) => query.isPending)

  /** Entrée ouvre le premier résultat ; les flèches passent d'un résultat à l'autre. */
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const input = box.current?.querySelector('input')
    const links = [...(box.current?.querySelectorAll('a') ?? [])]
    if (event.key === 'Enter' && event.target === input && !event.nativeEvent.isComposing) {
      event.preventDefault()
      links[0]?.click()
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const index = links.findIndex((link) => link === document.activeElement)
    const next = event.key === 'ArrowDown' ? Math.min(index + 1, links.length - 1) : index - 1
    ;(links[next] ?? input)?.focus()
  }
  return (
    <div ref={box} onKeyDown={onKeyDown} role="presentation" className="flex min-h-0 flex-col">
      <div className="flex min-h-16 items-center gap-3 pr-3 pl-5">
        <Search className="text-label-2 size-5 shrink-0" aria-hidden="true" />
        <input
          type="search"
          aria-label="Rechercher"
          // Ouvrir la recherche, c'est vouloir écrire.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          autoComplete="off"
          placeholder="Nom, référence ou ville"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="text-title3 placeholder:text-label-2 min-h-11 min-w-0 flex-1 bg-transparent outline-none focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        <Button variant="plain" size="sm" onClick={onClose}>
          Fermer
        </Button>
      </div>
      <p role="status" className="sr-only">
        {searching && !loading ? `${count} résultat${count > 1 ? 's' : ''}` : ''}
      </p>
      {failed ? (
        <div className="border-separator border-t p-5">
          <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
        </div>
      ) : !searching ? null : loading ? (
        <div className="border-separator border-t p-5">
          <Skeleton className="h-11 w-full" />
        </div>
      ) : groups.length ? (
        <div className="border-separator flex flex-col gap-5 overflow-y-auto border-t px-5 py-4">
          {groups.map((group) => (
            <section key={group.name} aria-label={group.name}>
              <h3 className="text-footnote text-label-2">{group.name}</h3>
              <ul className="divide-separator divide-y">
                {group.items.slice(0, LIMIT).map((r) => (
                  <li key={r.id}>
                    <Link
                      to={r.to}
                      onClick={onClose}
                      className="hover:bg-fill focus-visible:bg-fill -mx-2 flex min-h-12 flex-wrap items-center justify-between gap-x-6 rounded-lg px-2 py-2"
                    >
                      <span className="text-body min-w-0 font-medium break-words">{r.title}</span>
                      <span className="text-footnote text-label-2">{r.detail}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {group.items.length > LIMIT ? (
                <p className="text-footnote text-label-2 pt-2">
                  {group.items.length - LIMIT} de plus. Précisez la recherche.
                </p>
              ) : null}
            </section>
          ))}
        </div>
      ) : (
        <p className="border-separator text-body text-label-2 border-t px-5 py-5">Aucun résultat</p>
      )}
    </div>
  )
}

export function GlobalSearch() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        // Une autre fenêtre modale est ouverte : elle garde la main.
        if (document.querySelector('dialog[open]')) return
        event.preventDefault()
        setOpen(true)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Rechercher (Ctrl+K)"
        aria-label="Rechercher dans l’application"
        className="hover:bg-fill flex size-11 items-center justify-center rounded-lg"
      >
        <Search className="size-5" aria-hidden="true" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Rechercher" bare className="mt-[12dvh]">
        <SearchResults onClose={() => setOpen(false)} />
      </Dialog>
    </>
  )
}
