import { Fragment } from 'react'
import { Link, useSearchParams } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
import { Breadcrumb } from '@/components/ui/Breadcrumb'
import { buttonClass } from '@/components/ui/Button'
import { cardClass } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { RecordHouse } from '../architecture/RecordHouse'

import { useSimulations } from '../business/queries'
import { compareSimulations, MAX_COMPARED, simulationName } from './compare'

export function CompareSimulationsPage() {
  const query = useSimulations()
  const { can } = useAuth()
  const [params] = useSearchParams()
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const ids = new Set((params.get('ids') ?? '').split(','))
  const sims = [...ids].flatMap((id) => query.data.filter((s) => s.id === id)).slice(0, MAX_COMPARED)
  return (
    <div className="flex flex-col gap-6">
      <GridBackground />
      <Breadcrumb
        items={[
          { label: 'Mon espace', to: '/espace' },
          { label: 'Mes simulations', to: '/simulations' },
          { label: 'Comparaison' },
        ]}
      />
      <PageHeader
        title="Comparer les simulations"
        description="Les lignes surlignées diffèrent. La moins chère n’est pas toujours la mieux adaptée à votre besoin."
      />
      {sims.length < 2 ? (
        <EmptyState
          title="Choisissez au moins deux simulations"
          description="Cochez « Comparer » sur les simulations de votre choix, trois au maximum."
          action={
            <Link to="/simulations" className={buttonClass()}>
              Mes simulations
            </Link>
          }
        />
      ) : (
        <>
          {/* Zone défilante sur petit écran : atteignable au clavier. */}
          <div
            role="region"
            aria-label="Tableau de comparaison"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            className={cn(cardClass, 'relative overflow-x-auto')}
          >
            <table
              className="text-body w-full table-fixed"
              style={{ minWidth: `${8 + sims.length * 11}rem` }}
            >
              <caption className="sr-only">Comparaison de {sims.length} simulations</caption>
              <thead>
                <tr className="align-bottom">
                  <td className="w-32 sm:w-56" />
                  {sims.map((s) => (
                    <th key={s.id} scope="col" className="p-4 text-left">
                      <RecordHouse
                        card
                        record={s}
                        className="bg-surface-2 mb-3 h-28 w-full rounded-xl max-sm:hidden"
                      />
                      <Link
                        to={`/simulations/${s.id}`}
                        className="text-accent font-semibold break-words hover:underline"
                      >
                        {simulationName(s)}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {compareSimulations(sims).map((group) => (
                  <Fragment key={group.title}>
                    <tr className="border-separator border-t">
                      <th
                        scope="colgroup"
                        colSpan={sims.length + 1}
                        className="bg-surface-2 text-footnote text-label-2 px-4 py-2 text-left font-semibold"
                      >
                        {group.title}
                      </th>
                    </tr>
                    {group.rows.map((row) => (
                      <tr
                        key={row.label}
                        className={cn('border-separator border-t', row.differs && 'bg-accent-soft')}
                      >
                        <th scope="row" className="text-label-2 px-4 py-3 text-left font-medium break-words">
                          {row.label}{' '}
                          {row.differs ? <span className="sr-only">(valeurs différentes)</span> : null}
                        </th>
                        {row.values.map((value, i) => (
                          <td
                            key={sims[i]?.id}
                            className={cn('px-4 py-3 tabular-nums', row.differs && 'font-semibold')}
                          >
                            {value}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
              {can('demands.create') ? (
                <tfoot>
                  <tr className="border-separator border-t">
                    <td />
                    {sims.map((s) => (
                      <td key={s.id} className="p-4">
                        <Link
                          to={`/demandes/nouvelle?simulation=${s.id}`}
                          aria-label={`Créer une demande avec ${simulationName(s)}`}
                          className={buttonClass('primary', 'sm')}
                        >
                          Créer une demande
                        </Link>
                      </td>
                    ))}
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          <p className="text-footnote text-label-2">{sims[0]?.estimate.disclaimer}</p>
        </>
      )}
    </div>
  )
}
