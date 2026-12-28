import { FileText } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select, SelectControl } from '@/components/ui/Select'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { NoMatch, SearchInput } from '@/components/ui/Toolbar'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'
import { includesAll } from '@/lib/text'
import { useUrlParams } from '@/lib/useUrlParams'

import { formatQuoteAr } from './amounts'
import { QUOTE_STATUS, statusOf } from '../business/labels'
import { useQuotes } from '../business/queries'
import type { Quote } from '../business/types'
import { FILTERS, quoteStatus } from './versions'

const filters = {
  ...FILTERS,
  brouillons: { label: 'Brouillons', test: (quote: Quote) => quoteStatus(quote) === 'brouillon' },
  tous: { label: 'Tous', test: () => true },
}
type Filter = keyof typeof filters
type Group = { name: string; keys: Filter[] }
const outcomes: Group = { name: 'Décisions', keys: ['acceptes', 'refuses', 'archives'] }
const clientGroups: Group[] = [
  { name: 'Propositions', keys: ['tous', 'examiner', 'revision', 'transmis'] },
  outcomes,
]
const staffGroups: Group[] = [
  { name: 'Préparation', keys: ['tous', 'brouillons', 'verification', 'prets'] },
  { name: 'Échanges', keys: ['revision', 'examiner', 'transmis'] },
  outcomes,
]

function priority(q: Quote, client: boolean) {
  if (client) return FILTERS.examiner.test(q) ? 0 : 1
  if (FILTERS.revision.test(q)) return 0
  if (FILTERS.prets.test(q)) return 1
  if (q.status === 'brouillon') return 2
  if (FILTERS.examiner.test(q)) return 3
  return 4
}

/** Une ligne par devis : le projet, le montant, l’état. Le reste se lit dans le devis. */
function QuoteRow({ quote, returnTo }: { quote: Quote; returnTo: string }) {
  const { can } = useAuth()
  const isClient = can('quotes.respond')
  const waiting = FILTERS.examiner.test(quote)
  // Chacun connaît déjà son propre nom ; la supervision voit les deux.
  const people = isClient
    ? [quote.engineer_name]
    : can('quotes.manage_assigned')
      ? [quote.client_name]
      : [quote.client_name, quote.engineer_name]
  const link = { to: `/devis/${quote.id}`, state: { returnTo } }
  return (
    <article className="hover:bg-fill/40 relative -mx-4 flex flex-wrap items-center gap-x-8 gap-y-4 px-4 py-6 transition-colors motion-reduce:transition-none sm:rounded-xl">
      <div className="flex min-w-0 flex-1 items-baseline justify-between gap-6 max-sm:basis-full">
        <div className="min-w-0">
          <h2 className="text-headline font-semibold tracking-tight wrap-anywhere">
            <Link {...link} className="after:absolute after:inset-0">
              {quote.request_title}
            </Link>
          </h2>
          <p className="text-footnote text-label-2 mt-1">{[quote.reference, ...people].join(' · ')}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-headline font-semibold whitespace-nowrap tabular-nums">
            {formatQuoteAr(quote.revised_total_ttc ?? quote.total)}
          </p>
          <p className="text-footnote text-label-2 mt-1">
            {statusOf(QUOTE_STATUS, quoteStatus(quote)).label}
            {waiting && quote.status === 'envoye' && (
              <span className="block">jusqu’au {formatDate(quote.valid_until)}</span>
            )}
          </p>
        </div>
      </div>
      {isClient && waiting && (
        <Link {...link} className={buttonClass('primary', 'md', 'relative z-1 max-sm:w-full')}>
          {quote.can_answer_amendment ? 'Examiner l’avenant' : 'Examiner le devis'}
        </Link>
      )}
    </article>
  )
}

export function QuotesPage() {
  const { can } = useAuth()
  const query = useQuotes()
  const [params, update] = useUrlParams()
  const isClient = can('quotes.respond')
  const all = query.data ?? []
  const groups = isClient ? clientGroups : staffGroups
  const active = groups.flatMap((g) => g.keys).find((k) => params.get('statut') === k) ?? 'tous'
  const { test } = filters[active]
  const q = params.get('q') ?? ''
  const from = params.get('du') ?? ''
  const until = params.get('au') ?? ''
  const setFilter = (key: string, value: string) =>
    update((next) => {
      next.delete('page')
      if (value) next.set(key, value)
      else next.delete(key)
    })
  // Un état sans aucun devis n’est pas proposé.
  const shown = groups
    .flatMap((g) => g.keys)
    .filter((key) => key === 'tous' || key === active || all.some(filters[key].test))
  const labelFor = (key: Filter) =>
    key === 'examiner' && !isClient ? 'En attente du client' : filters[key].label
  const countFor = (key: Filter) => all.filter(filters[key].test).length
  const filterLink = (key: Filter) => {
    const next = new URLSearchParams(params)
    next.delete('page')
    if (key === 'tous') next.delete('statut')
    else next.set('statut', key)
    return (
      <Link
        key={key}
        aria-current={active === key ? 'page' : undefined}
        preventScrollReset
        to={`?${next.toString()}`}
        className={cn(
          'text-body flex min-h-11 items-center gap-1.5',
          active === key ? 'text-label font-semibold' : 'text-label-2 hover:text-label',
        )}
      >
        {labelFor(key)}
        {key !== 'tous' && <span className="text-footnote tabular-nums">{countFor(key)}</span>}
      </Link>
    )
  }
  const rows = all.filter(
    (quote) =>
      test(quote) &&
      (!from || quote.created_at.slice(0, 10) >= from) &&
      (!until || quote.created_at.slice(0, 10) <= until) &&
      includesAll(
        q,
        quote.reference,
        quote.request_title,
        quote.engineer_name,
        quote.client_name,
        quote.request_reference,
      ),
  )
  const sort = params.get('tri') ?? 'priorite'
  const [options, setOptions] = useState(!!(from || until) || sort !== 'priorite')
  const filtered = !!(q || from || until) || active !== 'tous' || sort !== 'priorite'
  rows.sort((a, b) => {
    if (sort === 'reference') return a.reference.localeCompare(b.reference)
    if (sort === 'montant') return (b.revised_total_ttc ?? b.total) - (a.revised_total_ttc ?? a.total)
    const rank = sort === 'priorite' ? priority(a, isClient) - priority(b, isClient) : 0
    return rank || b.created_at.localeCompare(a.created_at)
  })
  const pageCount = Math.max(1, Math.ceil(rows.length / 20))
  const requestedPage = Number(params.get('page') ?? 1)
  const page = Math.min(pageCount, Math.max(1, Number.isInteger(requestedPage) ? requestedPage : 1))
  const visibleRows = rows.slice((page - 1) * 20, page * 20)
  const returnTo = '/devis' + (params.size ? '?' + params.toString() : '')
  const reset = () =>
    update((next) => ['q', 'statut', 'du', 'au', 'tri', 'page'].forEach((key) => next.delete(key)))
  return (
    <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-8 pb-10">
      <h1 className="text-title1 sm:text-large font-semibold tracking-tight">
        {isClient ? 'Mes devis' : 'Devis'}
      </h1>
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <PageSkeleton />
      ) : all.length === 0 ? (
        <EmptyState
          icon={<FileText className="size-8" aria-hidden="true" />}
          title="Aucun devis"
          description={
            isClient
              ? 'Votre ingénieur le prépare après avoir étudié votre demande.'
              : 'Ouvrez une demande faisable pour établir le premier.'
          }
          action={
            <Link to="/demandes" className={buttonClass('secondary')}>
              Voir les demandes
            </Link>
          }
        />
      ) : (
        <>
          <div className="grid gap-4">
            <div role="search" className="flex items-center gap-3">
              <SearchInput
                label="Rechercher un devis"
                value={q}
                onChange={(e) => setFilter('q', e.target.value)}
                className="flex-1"
              />
              <Button
                variant="secondary"
                aria-expanded={options}
                aria-controls="quote-options"
                onClick={() => setOptions(!options)}
              >
                Tri et dates
              </Button>
            </div>
            <div id="quote-options" hidden={!options}>
              <div className="grid gap-4 pb-2 sm:grid-cols-3">
                <Select
                  label="Trier les devis"
                  value={sort}
                  onChange={(e) => setFilter('tri', e.target.value === 'priorite' ? '' : e.target.value)}
                  options={[
                    { value: 'priorite', label: 'Par priorité' },
                    { value: 'recent', label: 'Les plus récents' },
                    { value: 'montant', label: 'Montant décroissant' },
                    { value: 'reference', label: 'Référence' },
                  ]}
                />
                <Input
                  label="Émis à partir du"
                  type="date"
                  value={from}
                  max={until || undefined}
                  onChange={(e) => setFilter('du', e.target.value)}
                />
                <Input
                  label="Émis jusqu’au"
                  type="date"
                  value={until}
                  min={from}
                  onChange={(e) => setFilter('au', e.target.value)}
                />
              </div>
            </div>
            {(all.length > 1 || active !== 'tous') && (
              <nav aria-label="Filtrer les devis">
                <SelectControl
                  aria-label="Statut du devis"
                  className="md:hidden"
                  value={active}
                  onChange={(e) => setFilter('statut', e.target.value === 'tous' ? '' : e.target.value)}
                >
                  {shown.map((key) => (
                    <option value={key} key={key}>
                      {labelFor(key)} ({countFor(key)})
                    </option>
                  ))}
                </SelectControl>
                <div className="hidden flex-wrap gap-x-6 md:flex">{shown.map(filterLink)}</div>
              </nav>
            )}
          </div>
          {from && until && from > until && (
            <p role="alert" className="text-danger">
              La date de fin est avant la date de début.
            </p>
          )}
          <div className={cn('flex items-center justify-between gap-3', !filtered && 'sr-only')}>
            <p role="status" className="text-footnote text-label-2">
              {rows.length} devis{rows.length !== all.length && ` sur ${all.length}`}
            </p>
            {filtered && rows.length > 0 && (
              <Button variant="plain" size="sm" className="-mr-3" onClick={reset}>
                Réinitialiser
              </Button>
            )}
          </div>
          {rows.length === 0 ? (
            <NoMatch onReset={reset} />
          ) : (
            <ul aria-label="Devis" className="divide-separator divide-y">
              {visibleRows.map((quote) => (
                <li key={quote.id}>
                  <QuoteRow quote={quote} returnTo={returnTo} />
                </li>
              ))}
            </ul>
          )}
          {pageCount > 1 && (
            <nav
              aria-label="Pagination des devis"
              className="flex flex-wrap items-center justify-center gap-3"
            >
              <Button
                variant="secondary"
                disabled={page === 1}
                onClick={() =>
                  update((next) => {
                    next.set('page', String(page - 1))
                  })
                }
              >
                Précédent
              </Button>
              <span>
                Page {page} sur {pageCount}
              </span>
              <Button
                variant="secondary"
                disabled={page === pageCount}
                onClick={() =>
                  update((next) => {
                    next.set('page', String(page + 1))
                  })
                }
              >
                Suivant
              </Button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
