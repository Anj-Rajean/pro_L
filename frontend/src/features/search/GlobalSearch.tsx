import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useMatch } from 'react-router'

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
  return (
    <div className="flex min-h-64 flex-col gap-4">
      <input
        type="search"
        // Ouvrir la recherche, c'est vouloir écrire.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        aria-label="Rechercher"
        placeholder="Nom, référence ou ville"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="rounded-control border-control bg-surface text-body h-11 w-full border px-3"
      />
      <p role="status" className="sr-only">
        {q.trim() ? `${count} résultat${count > 1 ? 's' : ''}` : ''}
      </p>
      {failed ? (
        <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
      ) : queries.some((query) => query.isPending) ? (
        <Skeleton className="h-24 w-full" />
      ) : groups.length ? (
        groups.map((group) => (
          <section key={group.name} aria-label={group.name}>
            <h3 className="text-footnote text-label-2 font-semibold">{group.name}</h3>
            <ul>
              {group.items.slice(0, LIMIT).map((r) => (
                <li key={r.id}>
                  <Link
                    to={r.to}
                    onClick={onClose}
                    className="rounded-control hover:bg-fill -mx-2 flex min-h-11 flex-col justify-center px-2 py-1.5"
                  >
                    <span className="text-body font-semibold break-words">{r.title}</span>
                    <span className="text-footnote text-label-2">{r.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {group.items.length > LIMIT ? (
              <p className="text-footnote text-label-2">
                et {group.items.length - LIMIT} autres : précisez la recherche.
              </p>
            ) : null}
          </section>
        ))
      ) : (
        <p className="text-body text-label-2">
          {q.trim() ? 'Aucun résultat.' : 'Cherchez parmi les dossiers auxquels vous avez accès.'}
        </p>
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
        className="hover:bg-fill flex size-11 items-center justify-center rounded-full"
      >
        <Search className="size-5" aria-hidden="true" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Rechercher">
        <SearchResults onClose={() => setOpen(false)} />
      </Dialog>
    </>
  )
}
