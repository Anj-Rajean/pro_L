import { Download } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/Button'
import { SettingsSection } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { saveBlob } from '@/lib/download'
import { formatDate } from '@/lib/format'

import { QUOTE_STATUS } from '../business/labels'
import { useCriticalPath, useQuotes } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import { buildRows, toCsv } from '../planning/model'
import { PdfButton } from '../quotes/PdfButton'
import { useProjectContext } from './useProjectContext'

const row = 'flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5'

/** Documents produits par l'application ; aucun dépôt de fichier n'existe. */
export function DocumentsPage() {
  const project = useProjectContext()
  const quotes = useQuotes()
  const path = useCriticalPath(project.id, project.tasks.length > 0)
  const versions = (quotes.data ?? [])
    .filter((q) => q.request_id === project.request_id && q.status !== 'brouillon')
    .sort((a, b) => b.version - a.version)
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <SettingsSection title="Devis">
        {quotes.isPending ? (
          <Skeleton className="m-5 h-16" />
        ) : quotes.isError ? (
          <ErrorState error={quotes.error} onRetry={() => void quotes.refetch()} />
        ) : versions.length ? (
          <ul className="divide-separator divide-y">
            {versions.map((q) => (
              <li key={q.id} className={row}>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <Link to={`/devis/${q.id}`} className="text-accent font-semibold hover:underline">
                      {q.reference}
                    </Link>
                    <StatusBadge map={QUOTE_STATUS} status={q.is_expired ? 'expire' : q.status} />
                  </span>
                  <span className="text-footnote text-label-2 block">
                    Version {q.version} · transmis le {formatDate(q.sent_at)}
                  </span>
                </span>
                <PdfButton quote={q} size="sm" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body text-label-2 p-5">Aucun devis consultable.</p>
        )}
      </SettingsSection>
      <SettingsSection title="Planning">
        {project.tasks.length ? (
          <div className={row}>
            <span>
              <span className="text-body block font-semibold">Planning des travaux</span>
              <span className="text-footnote text-label-2">
                Tableur (CSV), à jour au moment du téléchargement
              </span>
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={path.isPending}
              icon={<Download className="size-4" aria-hidden="true" />}
              onClick={() =>
                saveBlob(
                  new Blob([toCsv(project, buildRows(project, path.data?.tasks ?? []))], {
                    type: 'text/csv;charset=utf-8',
                  }),
                  `planning-${project.reference}.csv`,
                )
              }
            >
              CSV
            </Button>
          </div>
        ) : (
          <p className="text-body text-label-2 p-5">Le planning n’est pas encore établi.</p>
        )}
      </SettingsSection>
    </div>
  )
}
