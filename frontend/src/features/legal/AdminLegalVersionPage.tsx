import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useParams } from 'react-router'
import { z } from 'zod'

import { Badge } from '@/components/ui/Badge'
import { Button, buttonClass } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { DataTable } from '@/components/ui/DataTable'
import { Input, Textarea } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
import { formatDateTime, fromLocalInput, toLocalInput } from '@/lib/format'
import { applyApiErrors, errorMessage } from '@/lib/forms'

import { useApiMutation } from '../business/queries'
import { SOURCE_LABELS, VERSION_STATUS } from './labels'
import { LegalContent } from './LegalContent'
import { parseMarkdown } from './markdown'
import { legalKeys, useAdminVersion, useVersionAcceptances } from './queries'
import type { AdminVersionDetail } from './types'

const schema = z.object({
  version: z
    .string()
    .trim()
    .regex(/^\d+(\.\d+){1,2}$/, 'Format attendu : 1.1 ou 1.1.2.'),
  effective_at: z.string(),
  change_summary: z.string().max(4000, '4 000 caractères au maximum.'),
  requires_acceptance: z.boolean(),
  content: z.string().trim().min(1, 'Ce champ est obligatoire.').max(200_000, 'Texte trop long.'),
})
type Form = z.infer<typeof schema>

const toForm = (v: AdminVersionDetail): Form => ({
  version: v.version,
  effective_at: v.effective_at ? toLocalInput(v.effective_at) : '',
  change_summary: v.change_summary ?? '',
  requires_acceptance: v.requires_acceptance,
  content: v.content,
})

function PublishDialog({ version, onClose }: { version: AdminVersionDetail; onClose: () => void }) {
  const { notify } = useToast()
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const publish = useApiMutation<AdminVersionDetail>(
    () => ({
      path: `/admin/legal/versions/${version.id}/publish`,
      method: 'POST',
      body: { legal_review_confirmed: true, content_hash: version.content_hash },
    }),
    {
      setData: (data) => legalKeys.adminVersion(data.id),
      invalidate: [legalKeys.admin, legalKeys.all, legalKeys.status],
    },
  )
  const scheduled = version.effective_at !== null && new Date(version.effective_at) > new Date()
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title={scheduled ? 'Programmer cette version ?' : 'Publier cette version ?'}
      description={
        <>
          {scheduled
            ? `La version ${version.version} entrera en vigueur le ${formatDateTime(version.effective_at)}. `
            : `La version ${version.version} entre en vigueur immédiatement. `}
          Son texte ne pourra plus être modifié.
          {version.requires_acceptance
            ? ' Tous les utilisateurs recevront un email et devront l’accepter, vous compris.'
            : ''}
        </>
      }
      confirmLabel={scheduled ? 'Programmer' : 'Publier'}
      confirmDisabled={!confirmed}
      onConfirm={async () => {
        setError(null)
        try {
          await publish.mutateAsync(undefined)
          notify(scheduled ? 'Version programmée.' : 'Version publiée.')
          onClose()
        } catch (e) {
          setError(errorMessage(e))
        }
      }}
    >
      <div className="flex flex-col gap-3">
        {error ? <Alert>{error}</Alert> : null}
        <Checkbox
          label="Ce texte a été relu et validé juridiquement."
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
      </div>
    </ConfirmDialog>
  )
}

function ArchiveDialog({ version, onClose }: { version: AdminVersionDetail; onClose: () => void }) {
  const { notify } = useToast()
  const archive = useApiMutation<AdminVersionDetail>(
    () => ({ path: `/admin/legal/versions/${version.id}/archive`, method: 'POST' }),
    {
      setData: (data) => legalKeys.adminVersion(data.id),
      invalidate: [legalKeys.admin, legalKeys.all],
    },
  )
  return (
    <ConfirmDialog
      open
      destructive
      onClose={onClose}
      title={version.status === 'SCHEDULED' ? 'Annuler la programmation ?' : 'Archiver ce brouillon ?'}
      description={`La version ${version.version} ne pourra plus être publiée. Son texte reste consultable ici.`}
      confirmLabel="Archiver"
      cancelLabel="Retour"
      onConfirm={async () => {
        try {
          await archive.mutateAsync(undefined)
          notify('Version archivée.')
          onClose()
        } catch (e) {
          notify(errorMessage(e), 'error')
        }
      }}
    />
  )
}

function Editor({ version }: { version: AdminVersionDetail }) {
  const { can } = useAuth()
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const [preview, setPreview] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const { register, handleSubmit, setError, reset, control, formState } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: toForm(version),
  })
  const content = useWatch({ control, name: 'content' })
  const save = useApiMutation<AdminVersionDetail, object>(
    (body) => ({ path: `/admin/legal/versions/${version.id}`, method: 'PATCH', body }),
    { setData: (data) => legalKeys.adminVersion(data.id), invalidate: [legalKeys.adminDocuments] },
  )
  const submit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      const saved = await save.mutateAsync({
        ...values,
        change_summary: values.change_summary.trim() || null,
        effective_at: values.effective_at ? fromLocalInput(values.effective_at) : null,
      })
      reset(toForm(saved))
      notify('Brouillon enregistré.')
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, Object.keys(schema.shape)))
    }
  })
  const e = formState.errors
  const incomplete = content.includes('À COMPLÉTER')
  return (
    <form noValidate onSubmit={(ev) => void submit(ev)} className="flex flex-col gap-5">
      {general ? <Alert>{general}</Alert> : null}
      {incomplete ? (
        <Alert tone="warning">
          Ce texte contient des passages « À COMPLÉTER ». Il ne peut pas être publié en l’état.
        </Alert>
      ) : null}
      <div className="grid gap-5 sm:grid-cols-2">
        <Input label="Numéro de version" required error={e.version?.message} {...register('version')} />
        <Input
          label="Entrée en vigueur"
          type="datetime-local"
          hint="Heure de Madagascar. Vide : dès la publication."
          error={e.effective_at?.message}
          {...register('effective_at')}
        />
      </div>
      <Textarea
        label="Résumé des modifications"
        rows={3}
        hint="Affiché aux utilisateurs quand leur accord est demandé."
        error={e.change_summary?.message}
        {...register('change_summary')}
      />
      <Checkbox
        label="Demander l’accord des utilisateurs"
        description="À cocher pour un changement important. Une correction mineure n’en a pas besoin."
        {...register('requires_acceptance')}
      />
      <div className={preview ? 'hidden' : undefined}>
        <Textarea
          label="Texte du document"
          required
          rows={24}
          hint="Markdown : ## titre, - liste, **gras**, [lien](https://…). Le HTML est refusé."
          error={e.content?.message}
          {...register('content')}
        />
      </div>
      {preview ? (
        <section aria-label="Aperçu du document">
          <Card>
            <LegalContent blocks={parseMarkdown(content)} anchors={false} />
          </Card>
        </section>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" loading={formState.isSubmitting} disabled={!formState.isDirty}>
          Enregistrer le brouillon
        </Button>
        <Button variant="secondary" aria-pressed={preview} onClick={() => setPreview((v) => !v)}>
          {preview ? 'Modifier le texte' : 'Aperçu'}
        </Button>
        {can('legal.documents.publish') ? (
          <Button
            variant="secondary"
            disabled={formState.isDirty || incomplete}
            onClick={() => setPublishing(true)}
          >
            Publier…
          </Button>
        ) : null}
        {formState.isDirty ? (
          <p className="text-footnote text-label-2">Enregistrez vos modifications avant de publier.</p>
        ) : null}
      </div>
      {publishing ? <PublishDialog version={version} onClose={() => setPublishing(false)} /> : null}
    </form>
  )
}

function Acceptances({ versionId }: { versionId: string }) {
  const [page, setPage] = useState(1)
  const query = useVersionAcceptances(versionId, page, true)
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  return (
    <section aria-labelledby="acceptations" className="flex flex-col gap-3">
      <h2 id="acceptations" className="text-headline font-semibold">
        Acceptations de cette version
      </h2>
      <DataTable
        caption="Acceptations de cette version"
        loading={query.isPending}
        rows={query.data?.items}
        rowKey={(a) => a.user_id}
        columns={[
          { key: 'user', header: 'Utilisateur', cell: (a) => a.user_name },
          { key: 'email', header: 'Email', cell: (a) => a.email, hideBelow: 'md' },
          { key: 'date', header: 'Date', cell: (a) => formatDateTime(a.accepted_at) },
          {
            key: 'source',
            header: 'Origine',
            cell: (a) => SOURCE_LABELS[a.acceptance_source] ?? a.acceptance_source,
            hideBelow: 'sm',
          },
        ]}
      />
      {query.data && query.data.total > query.data.page_size ? (
        <Pagination
          page={page}
          pageSize={query.data.page_size}
          total={query.data.total}
          onPageChange={setPage}
        />
      ) : null}
    </section>
  )
}

function VersionView({ version }: { version: AdminVersionDetail }) {
  const { can } = useAuth()
  const [archiving, setArchiving] = useState(false)
  const status = VERSION_STATUS[version.status]
  const open = version.status === 'DRAFT' || version.status === 'SCHEDULED'
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${version.title}, version ${version.version}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            {version.effective_at ? <span>Effet : {formatDateTime(version.effective_at)}</span> : null}
            {version.created_by_name ? <span>Créée par {version.created_by_name}</span> : null}
          </span>
        }
        actions={
          <>
            {version.published_at ? (
              <Link
                to={`/legal/${version.code}/versions/${version.version}`}
                className={buttonClass('secondary')}
              >
                Page publique
              </Link>
            ) : null}
            {open && can('legal.documents.archive') ? (
              <Button variant="destructive-plain" onClick={() => setArchiving(true)}>
                {version.status === 'SCHEDULED' ? 'Annuler la programmation' : 'Archiver'}
              </Button>
            ) : null}
          </>
        }
      />
      {version.status === 'DRAFT' && can('legal.documents.update') ? (
        <Editor key={version.id} version={version} />
      ) : (
        <>
          {version.change_summary ? (
            <Alert tone="info" title="Résumé des modifications">
              {version.change_summary}
            </Alert>
          ) : null}
          <Card>
            <LegalContent blocks={parseMarkdown(version.content)} anchors={false} />
          </Card>
        </>
      )}
      <p className="text-footnote text-label-2 break-all">Empreinte SHA-256 : {version.content_hash}</p>
      {version.published_at && can('legal.acceptances.read_all') ? (
        <Acceptances versionId={version.id} />
      ) : null}
      {archiving ? <ArchiveDialog version={version} onClose={() => setArchiving(false)} /> : null}
    </div>
  )
}

export function AdminLegalVersionPage() {
  const { id = '' } = useParams()
  const query = useAdminVersion(id)
  return (
    <div className="flex flex-col gap-4">
      <Link
        to="/admin/documents-juridiques"
        className="text-accent text-body inline-flex items-center gap-1 self-start font-medium hover:underline max-md:min-h-11"
      >
        <ChevronLeft className="size-4.5" aria-hidden="true" />
        Documents juridiques
      </Link>
      {query.isPending ? (
        <PageSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <VersionView version={query.data} />
      )}
    </div>
  )
}
