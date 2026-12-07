import { zodResolver } from '@hookform/resolvers/zod'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { z } from 'zod'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate } from '@/lib/format'
import { applyApiErrors } from '@/lib/forms'

import { useApiMutation } from '../business/queries'
import { DOCUMENT_TYPES, nextVersion, VERSION_STATUS } from './labels'
import { legalKeys, useAdminDocuments, useLegalStatistics } from './queries'
import type { AdminDocument, AdminVersion, AdminVersionDetail, LegalStatistics } from './types'

const versionSchema = z.object({
  version: z
    .string()
    .trim()
    .regex(/^\d+(\.\d+){1,2}$/, 'Format attendu : 1.1 ou 1.1.2.'),
})

function NewVersionDialog({ document, onClose }: { document: AdminDocument; onClose: () => void }) {
  const navigate = useNavigate()
  const [general, setGeneral] = useState<string | null>(null)
  const source = document.versions.find((v) => v.is_current) ?? document.versions[0]
  const { register, handleSubmit, setError, formState } = useForm<z.infer<typeof versionSchema>>({
    resolver: zodResolver(versionSchema),
    defaultValues: { version: nextVersion(document.versions) },
  })
  const create = useApiMutation<AdminVersionDetail, object>(
    (body) => ({ path: `/admin/legal/documents/${document.id}/versions`, method: 'POST', body }),
    { invalidate: [legalKeys.adminDocuments] },
  )
  const submit = handleSubmit(async ({ version }) => {
    setGeneral(null)
    try {
      const base = source ? await api<AdminVersionDetail>(`/admin/legal/versions/${source.id}`) : null
      const created = await create.mutateAsync({
        version,
        content: base?.content ?? '## 1. Objet\n\nTexte à rédiger.',
        requires_acceptance: document.document_type === 'TERMS_OF_SERVICE',
      })
      await navigate(`/admin/documents-juridiques/${created.id}`)
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['version']))
    }
  })
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title="Nouvelle version"
      description={
        source
          ? `Le brouillon reprend le texte de la version ${source.version} de « ${document.title} ».`
          : document.title
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="version-form" loading={formState.isSubmitting}>
            Créer le brouillon
          </Button>
        </>
      }
    >
      <form id="version-form" noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        {general ? <Alert>{general}</Alert> : null}
        <Input
          label="Numéro de version"
          required
          inputMode="decimal"
          error={formState.errors.version?.message}
          {...register('version')}
        />
      </form>
    </Dialog>
  )
}

const documentSchema = z.object({
  title: z.string().trim().min(1, 'Ce champ est obligatoire.').max(255, '255 caractères au maximum.'),
  code: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9-]{1,48}$/, 'Lettres minuscules, chiffres et tirets.'),
  document_type: z.string(),
})

function NewDocumentDialog({ onClose }: { onClose: () => void }) {
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState } = useForm<z.infer<typeof documentSchema>>({
    resolver: zodResolver(documentSchema),
    defaultValues: { title: '', code: '', document_type: 'TERMS_OF_SERVICE' },
  })
  const create = useApiMutation<AdminDocument, object>(
    (body) => ({ path: '/admin/legal/documents', method: 'POST', body }),
    { invalidate: [legalKeys.adminDocuments] },
  )
  const submit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await create.mutateAsync(values)
      onClose()
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['title', 'code', 'document_type']))
    }
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title="Nouveau document"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="document-form" loading={formState.isSubmitting}>
            Créer le document
          </Button>
        </>
      }
    >
      <form id="document-form" noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        {general ? <Alert>{general}</Alert> : null}
        <Input label="Titre" required error={formState.errors.title?.message} {...register('title')} />
        <Input
          label="Code"
          required
          hint="Utilisé dans l’adresse : /legal/code"
          error={formState.errors.code?.message}
          {...register('code')}
        />
        <Select
          label="Type"
          options={Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label }))}
          error={formState.errors.document_type?.message}
          {...register('document_type')}
        />
      </form>
    </Dialog>
  )
}

const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 })

function Statistics({ rows }: { rows: LegalStatistics[] }) {
  return (
    <section aria-labelledby="stats-title">
      <h2 id="stats-title" className="text-headline mb-3 font-semibold">
        Acceptations
      </h2>
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((s) => (
          <Card key={s.code}>
            <p className="text-body font-medium">
              {s.title}
              {s.current_version ? `, version ${s.current_version}` : ''}
            </p>
            <p className="text-title2 mt-2 font-bold tabular-nums">{percent.format(s.rate)}</p>
            <p className="text-footnote text-label-2">
              Comptes à jour : {s.up_to_date} sur {s.active_users}. En attente : {s.pending}.
            </p>
          </Card>
        ))}
      </div>
    </section>
  )
}

const COLUMNS: Column<AdminVersion>[] = [
  {
    key: 'version',
    header: 'Version',
    cell: (v) => (
      <Link
        to={`/admin/documents-juridiques/${v.id}`}
        className="text-accent inline-flex min-h-8 items-center font-semibold hover:underline max-md:min-h-11"
        aria-label={`Ouvrir la version ${v.version}`}
      >
        {v.version}
      </Link>
    ),
  },
  {
    key: 'status',
    header: 'État',
    cell: (v) => <Badge tone={VERSION_STATUS[v.status].tone}>{VERSION_STATUS[v.status].label}</Badge>,
  },
  { key: 'effective', header: 'Entrée en vigueur', cell: (v) => formatDate(v.effective_at), hideBelow: 'sm' },
  {
    key: 'requires',
    header: 'Accord',
    cell: (v) => (v.requires_acceptance ? 'Demandé' : 'Non demandé'),
    hideBelow: 'md',
  },
  { key: 'count', header: 'Accords reçus', cell: (v) => v.acceptances, hideBelow: 'md' },
]

export function AdminLegalPage() {
  const { can } = useAuth()
  const documents = useAdminDocuments()
  const statistics = useLegalStatistics(can('legal.statistics.read'))
  const [creating, setCreating] = useState<AdminDocument | 'document' | null>(null)
  const canCreate = can('legal.documents.create')
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Documents juridiques"
        description="Une version publiée ne se modifie plus : chaque changement crée une nouvelle version."
        actions={
          canCreate ? (
            <Button variant="secondary" onClick={() => setCreating('document')}>
              Nouveau document
            </Button>
          ) : null
        }
      />
      {statistics.data?.length ? <Statistics rows={statistics.data} /> : null}
      {documents.isPending ? (
        <PageSkeleton />
      ) : documents.isError ? (
        <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />
      ) : (
        documents.data.map((d) => (
          <section key={d.id} aria-labelledby={`doc-${d.code}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 id={`doc-${d.code}`} className="text-headline font-semibold">
                {d.title}
              </h2>
              {canCreate ? (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Plus className="size-4" aria-hidden="true" />}
                  aria-label={`Nouvelle version de ${d.title}`}
                  onClick={() => setCreating(d)}
                >
                  Nouvelle version
                </Button>
              ) : null}
            </div>
            <DataTable
              caption={`Versions de ${d.title}`}
              columns={COLUMNS}
              rows={d.versions}
              rowKey={(v) => v.id}
            />
          </section>
        ))
      )}
      {creating === 'document' ? (
        <NewDocumentDialog onClose={() => setCreating(null)} />
      ) : creating ? (
        <NewVersionDialog document={creating} onClose={() => setCreating(null)} />
      ) : null}
    </div>
  )
}
