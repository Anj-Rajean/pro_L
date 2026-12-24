import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

import { LogoutDialog } from '@/components/layout/LogoutDialog'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { LegalContent } from './LegalContent'
import { parseMarkdown } from './markdown'
import { legalKeys, useLegalStatus } from './queries'
import type { Acceptance, PendingDocument } from './types'

function UpdateDialog({ document, onReadOnly }: { document: PendingDocument; onReadOnly: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const queryClient = useQueryClient()
  const accept = useMutation({
    mutationFn: () =>
      api<Acceptance>('/users/me/legal/acceptances', {
        method: 'POST',
        body: { version_id: document.version_id, source: 'TERMS_UPDATE' },
      }),
    // Aussi en cas d'erreur : une version plus récente a pu être publiée entre-temps.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: legalKeys.status }),
        queryClient.invalidateQueries({ queryKey: legalKeys.acceptances }),
      ]),
  })
  return (
    <Dialog
      open
      onClose={() => undefined}
      dismissible={false}
      title={
        document.code === 'terms'
          ? 'Mise à jour des conditions d’utilisation'
          : `Mise à jour : ${document.title}`
      }
      description={`Version ${document.version}, en vigueur depuis le ${formatDate(document.effective_at)}`}
      footer={
        <>
          <Button variant="secondary" disabled={accept.isPending} onClick={() => setConfirming(true)}>
            Refuser et se déconnecter
          </Button>
          {confirming && <LogoutDialog onClose={() => setConfirming(false)} />}
          <Button loading={accept.isPending} onClick={() => accept.mutate()}>
            Accepter et continuer
          </Button>
        </>
      }
    >
      <div className="text-body flex flex-col gap-4">
        {accept.isError ? <Alert>{errorMessage(accept.error)}</Alert> : null}
        {document.change_summary ? (
          <section aria-labelledby="ce-qui-change">
            <h3 id="ce-qui-change" className="mb-1 font-semibold">
              Ce qui change
            </h3>
            <LegalContent blocks={parseMarkdown(document.change_summary)} anchors={false} />
          </section>
        ) : null}
        <p>
          <Link
            to={`/legal/${document.code}/versions/${document.version}`}
            target="_blank"
            className="text-accent font-semibold underline"
          >
            Lire le document complet
          </Link>
        </p>
        <p className="text-label-2">
          Si vous refusez, votre compte et vos données sont conservés. Vous pouvez toujours consulter vos
          documents, exporter vos données ou contacter IOLTY.
        </p>
        <div>
          <Button variant="plain" className="-ml-4" disabled={accept.isPending} onClick={onReadOnly}>
            Continuer en consultation seule
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

/**
 * Demande d'acceptation dans l'application connectée. Le serveur applique la restriction :
 * cette fenêtre l'explique et permet d'y répondre.
 */
export function TermsGate() {
  const status = useLegalStatus()
  // Choix gardé en mémoire : la question est reposée à la prochaine ouverture de l'application.
  const [readOnly, setReadOnly] = useState<string | null>(null)
  const pending = status.data?.pending[0]
  if (!pending) return null
  if (readOnly !== pending.version_id)
    return (
      <UpdateDialog
        key={pending.version_id}
        document={pending}
        onReadOnly={() => setReadOnly(pending.version_id)}
      />
    )
  return (
    <div className="mb-6 print:hidden">
      <Alert tone="warning" title="Consultation seule">
        <p>Acceptez les nouvelles conditions pour créer ou modifier des éléments.</p>
        <button
          type="button"
          onClick={() => setReadOnly(null)}
          className="min-h-11 font-semibold underline md:min-h-8"
        >
          Revoir les conditions
        </button>
      </Alert>
    </div>
  )
}
