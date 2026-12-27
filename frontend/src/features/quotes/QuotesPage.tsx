import { Input } from '@/components/ui/Input'
import { useState } from 'react'
import { FileText, CalendarRange } from 'lucide-react'
import { Link, useNavigate, useLocation } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { cardClass, cardHover } from '@/components/ui/card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { NoMatch, Toolbar, ToolbarSelect } from '@/components/ui/Toolbar'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'
import { includesAll } from '@/lib/text'
import { useUrlParams } from '@/lib/useUrlParams'

import { formatQuoteAr } from './amounts'
import { QUOTE_STATUS } from '../business/labels'
import { useQuotes } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import type { Quote } from '../business/types'
import { PdfButton } from './PdfButton'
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

function QuoteCard({ quote }: { quote: Quote }) {
  const location = useLocation()
  const returnTo = location.pathname + location.search
  const pending = FILTERS.examiner.test(quote)
  return (
    <article className={cn(cardClass, cardHover, 'flex h-full flex-col gap-4 p-5')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-footnote text-label-2 tabular-nums">
          {quote.reference} · version {quote.version}
        </span>
        <StatusBadge map={QUOTE_STATUS} status={quoteStatus(quote)} />
      </div>
      <div className="min-w-0">
        <h2 className="text-headline font-semibold break-words">
          <Link to={`/devis/${quote.id}`} state={{ returnTo }} className="hover:text-accent">
            {quote.request_title}
          </Link>
        </h2>
        <p className="text-footnote text-label-2">
          Demande{' '}
          <Link to={`/demandes/${quote.request_id}`} className="text-accent underline">
            {quote.request_reference}
          </Link>{' '}
          · {quote.engineer_name}
        </p>
      </div>
      <p className="text-title2 font-semibold tabular-nums">
        {formatQuoteAr(quote.revised_total_ttc ?? quote.total)}
      </p>
      <dl className="text-footnote text-label-2 grid grid-cols-2 gap-2">
        <div>
          <dt>Transmis le</dt>
          <dd className="text-label">{formatDate(quote.sent_at)}</dd>
        </div>
        <div>
          <dt>Valable jusqu’au</dt>
          <dd className="text-label">{formatDate(quote.valid_until)}</dd>
        </div>
      </dl>
      <div className="mt-auto flex flex-wrap gap-2">
        <Link
          to={`/devis/${quote.id}`}
          state={{ returnTo }}
          className={buttonClass(pending ? 'primary' : 'secondary', 'sm')}
        >
          {quote.can_answer_amendment
            ? 'Examiner l’avenant'
            : pending
              ? 'Examiner le devis'
              : 'Consulter le devis'}
        </Link>
        <PdfButton quote={quote} size="sm" />
        {quote.project_id ? (
          <Link to={`/projets/${quote.project_id}`} className={buttonClass('plain', 'sm')}>
            Accéder au projet
          </Link>
        ) : null}
      </div>
    </article>
  )
}

function QuoteLink({ quote }: { quote: Quote }) {
  const location = useLocation()
  return (
    <Link
      to={`/devis/${quote.id}`}
      state={{ returnTo: location.pathname + location.search }}
      className="text-accent font-semibold whitespace-nowrap hover:underline"
    >
      {quote.reference}
    </Link>
  )
}

const COLUMNS: Column<Quote>[] = [
  {
    key: 'reference',
    header: 'Devis',
    cell: (q) => (
      <>
        <QuoteLink quote={q} />
        <span className="text-label-2 text-footnote block wrap-anywhere md:hidden">{q.request_title}</span>
        <span className="block whitespace-nowrap tabular-nums sm:hidden">
          {formatQuoteAr(q.revised_total_ttc ?? q.total)}
        </span>
      </>
    ),
  },
  { key: 'request', header: 'Demande', cell: (q) => q.request_title, hideBelow: 'md' },
  { key: 'engineer', header: 'Ingénieur', cell: (q) => q.engineer_name, hideBelow: 'lg' },
  { key: 'created', header: 'Émis le', cell: (q) => formatDate(q.created_at), hideBelow: 'md' },
  { key: 'client', header: 'Client', cell: (q) => q.client_name, hideBelow: 'lg' },
  {
    key: 'total',
    header: 'Montant',
    cell: (q) => (
      <span className="whitespace-nowrap tabular-nums">{formatQuoteAr(q.revised_total_ttc ?? q.total)}</span>
    ),
    hideBelow: 'sm',
  },
  {
    key: 'status',
    header: 'Statut',
    cell: (q) => <StatusBadge map={QUOTE_STATUS} status={quoteStatus(q)} />,
  },
  { key: 'valid', header: 'Valable jusqu’au', cell: (q) => formatDate(q.valid_until), hideBelow: 'md' },
]

export function QuotesPage() {
  const { can } = useAuth()
  const navigate = useNavigate()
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
  const [dates, setDates] = useState(!!(from || until))
  const setFilter = (key: string, value: string) =>
    update((next) => {
      next.delete('page')
      if (value) next.set(key, value)
      else next.delete(key)
    })
  const labelFor = (key: Filter) =>
    key === 'examiner' && !isClient ? 'En attente du client' : filters[key].label
  const countFor = (key: Filter) => all.filter(filters[key].test).length
  const filterLink = (key: Filter) => {
    const next = new URLSearchParams(params)
    next.delete('page')
    if (key === 'tous') next.delete('statut')
    else next.set('statut', key)
    const label = labelFor(key)
    const count = countFor(key)
    return (
      <Link
        key={key}
        aria-label={label}
        aria-current={active === key ? 'page' : undefined}
        preventScrollReset
        to={`?${next.toString()}`}
        className={cn(
          'text-footnote flex min-h-9 items-center justify-between gap-2 rounded-lg px-2.5 font-medium max-md:min-h-11',
          active === key
            ? 'bg-accent-soft text-accent-hover font-semibold'
            : 'text-label-2 hover:bg-fill hover:text-label',
        )}
      >
        {label}
        <span
          className={cn(
            'text-caption rounded-md px-1.5 py-0.5 tabular-nums',
            count > 0 && (isClient ? key === 'examiner' : key === 'revision')
              ? 'bg-warning-soft text-warning'
              : 'bg-fill',
          )}
        >
          {count}
        </span>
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
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title={isClient ? 'Mes devis' : 'Devis'}
        description={
          sort !== 'priorite'
            ? undefined
            : isClient
              ? 'Les devis et avenants à examiner apparaissent en premier.'
              : 'Les demandes de révision et les devis prêts à transmettre apparaissent en premier.'
        }
      />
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
              ? 'Votre ingénieur établit le devis après l’étude technique de votre demande.'
              : 'Un devis s’établit depuis une demande déclarée faisable.'
          }
          action={
            <Link to="/demandes" className={buttonClass('secondary')}>
              Voir les demandes
            </Link>
          }
        />
      ) : (
        <>
          <nav
            aria-label="Filtrer les devis"
            className="bg-surface border-separator rounded-card grid gap-3 border p-3 md:flex md:flex-wrap md:gap-5"
          >
            <select
              aria-label="Statut du devis"
              className="text-body w-full min-w-0 bg-transparent py-2 md:hidden"
              value={active}
              onChange={(e) => setFilter('statut', e.target.value === 'tous' ? '' : e.target.value)}
            >
              {groups.map((g) => (
                <optgroup label={g.name} key={g.name}>
                  {g.keys.map((key) => (
                    <option value={key} key={key}>
                      {labelFor(key)} ({countFor(key)})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {groups.map((group) => (
              <div
                key={group.name}
                role="group"
                aria-label={group.name}
                className="hidden min-w-0 md:block md:flex-1"
              >
                <p className="text-caption text-label-2 mb-1 px-2.5 font-medium">{group.name}</p>
                <div className="grid grid-cols-2 gap-1 md:flex md:flex-wrap">
                  {group.keys.map(filterLink)}
                </div>
              </div>
            ))}
          </nav>
          <Toolbar search={q} onSearch={(value) => setFilter('q', value)} placeholder="Rechercher un devis">
            <ToolbarSelect
              label="Trier les devis"
              value={sort}
              onChange={(value) => setFilter('tri', value)}
              options={[
                { value: 'priorite', label: 'Par priorité' },
                { value: 'recent', label: 'Les plus récents' },
                { value: 'montant', label: 'Montant décroissant' },
                { value: 'reference', label: 'Référence' },
              ]}
            />
            <Button
              icon={<CalendarRange className="size-4" aria-hidden="true" />}
              variant={from || until ? 'primary' : 'secondary'}
              aria-expanded={dates}
              onClick={() => setDates(!dates)}
            >
              {from || until ? 'Dates filtrées' : 'Dates'}
            </Button>
            {rows.length > 0 && (q || from || until || active !== 'tous' || sort !== 'priorite') && (
              <Button variant="plain" size="sm" onClick={reset}>
                Réinitialiser
              </Button>
            )}
          </Toolbar>
          {dates && (
            <div className="bg-surface border-separator rounded-card grid gap-3 border p-4 sm:grid-cols-2">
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
          )}
          {from && until && from > until && (
            <p role="alert" className="text-danger">
              La fin de la période précède son début.
            </p>
          )}
          <p role="status" className="text-footnote text-label-2">
            {rows.length} devis{rows.length !== all.length && ` sur ${all.length}`}
          </p>
          {rows.length === 0 ? (
            <NoMatch onReset={reset} />
          ) : isClient ? (
            <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {visibleRows.map((quote) => (
                <li key={quote.id} className="min-w-0">
                  <QuoteCard quote={quote} />
                </li>
              ))}
            </ul>
          ) : (
            <DataTable
              caption="Devis"
              columns={COLUMNS}
              rows={visibleRows}
              rowKey={(quote) => quote.id}
              onRowClick={(quote) => void navigate(`/devis/${quote.id}`, { state: { returnTo } })}
            />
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
                Page {page} sur {pageCount} · {rows.length} devis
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
