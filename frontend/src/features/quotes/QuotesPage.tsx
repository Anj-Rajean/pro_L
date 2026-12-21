import { Input } from '@/components/ui/Input'
import { FileText } from 'lucide-react'
import { Link, useNavigate, useLocation } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { cardClass, cardHover } from '@/components/ui/card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { paramTabs } from '@/components/ui/paramTabs'
import { TabNav } from '@/components/ui/TabNav'
import { NoMatch, Toolbar } from '@/components/ui/Toolbar'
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

const statusOfQuote = quoteStatus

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
        <StatusBadge map={QUOTE_STATUS} status={statusOfQuote(quote)} />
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
    cell: (q) => <StatusBadge map={QUOTE_STATUS} status={statusOfQuote(q)} />,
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
  const count = (key: keyof typeof FILTERS) => all.filter(FILTERS[key].test).length
  const { active, items } = paramTabs(params, 'statut', [
    { key: '', label: 'Tous' },
    ...(isClient ? [] : [{ key: 'brouillons', label: 'Brouillons' }]),
    ...Object.entries(FILTERS)
      .filter(([key]) => !isClient || !['verification', 'prets'].includes(key))
      .map(([key, { label }]) => ({
        key,
        label: key === 'examiner' && !isClient ? 'En attente du client' : label,
      })),
  ])
  const q = params.get('q') ?? ''
  const from = params.get('du') ?? ''
  const until = params.get('au') ?? ''
  const filters: Partial<Record<string, { test: (quote: Quote) => boolean }>> = {
    ...FILTERS,
    brouillons: { test: (quote) => quoteStatus(quote) === 'brouillon' },
  }
  const test = filters[active]?.test ?? (() => true)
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
  const sort = params.get('tri') ?? 'recent'
  rows.sort((a, b) =>
    sort === 'montant'
      ? b.total - a.total
      : sort === 'reference'
        ? a.reference.localeCompare(b.reference)
        : b.created_at.localeCompare(a.created_at),
  )
  const pageCount = Math.max(1, Math.ceil(rows.length / 20))
  const requestedPage = Number(params.get('page') ?? 1)
  const page = Math.min(pageCount, Math.max(1, Number.isInteger(requestedPage) ? requestedPage : 1))
  const visibleRows = rows.slice((page - 1) * 20, page * 20)
  const returnTo = '/devis' + (params.size ? '?' + params.toString() : '')
  const search = (value: string) =>
    update((next) => {
      next.delete('page')
      if (value) next.set('q', value)
      else next.delete('q')
    })
  const reset = () =>
    update((next) => {
      next.delete('q')
      next.delete('statut')
      next.delete('du')
      next.delete('au')
    })
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={isClient ? 'Mes devis' : 'Devis'}
        description={
          isClient
            ? 'Consultez les propositions financières relatives à vos projets de construction.'
            : 'Les devis de vos demandes attribuées.'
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
          {isClient ? (
            <MetricGrid label="Résumé des devis">
              <MetricCard label="À examiner" value={count('examiner')} />
              <MetricCard label="Acceptés" value={count('acceptes')} />
              <MetricCard label="En révision" value={count('revision')} />
              <MetricCard label="Expirés" value={all.filter((quote) => quote.is_expired).length} />
            </MetricGrid>
          ) : null}
          <TabNav label="Filtrer les devis" items={items} />
          <div className="flex flex-wrap gap-3">
            <Input
              label="Émis à partir du"
              type="date"
              value={from}
              onChange={(e) =>
                update((next) => {
                  if (e.target.value) next.set('du', e.target.value)
                  else next.delete('du')
                })
              }
            />
            <Input
              label="Émis jusqu’au"
              type="date"
              value={until}
              min={from}
              onChange={(e) =>
                update((next) => {
                  if (e.target.value) next.set('au', e.target.value)
                  else next.delete('au')
                })
              }
            />
          </div>
          <label className="text-body">
            Trier les devis
            <select
              className="border-separator ml-3 rounded border p-2"
              value={sort}
              onChange={(e) =>
                update((next) => {
                  next.set('tri', e.target.value)
                })
              }
            >
              <option value="recent">Les plus récents</option>
              <option value="montant">Montant décroissant</option>
              <option value="reference">Référence</option>
            </select>
          </label>
          <Toolbar search={q} onSearch={search} placeholder="Rechercher un devis" />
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
          {rows.length > 0 && (
            <nav aria-label="Pagination des devis" className="flex items-center gap-3">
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
