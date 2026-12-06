import { Download, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Card, PageHeader } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api, apiBlob, ApiError } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import { hardNavigate } from '@/lib/navigation'

import { useProfile } from './queries'
import { SetPasswordLink } from './SetPasswordLink'

const CONFIRMATION = 'SUPPRIMER'

function ExportCard() {
  const { notify } = useToast()
  const [busy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      const blob = await apiBlob('/users/me/export')
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `iolty-mes-donnees-${new Date().toISOString().slice(0, 10)}.json`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      notify('Vos données ont été téléchargées.')
    } catch (error) {
      notify(errorMessage(error), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <h2 className="text-headline mb-1 font-semibold">Exporter mes données</h2>
      <p className="text-body text-label-2 mb-5">
        Un fichier JSON avec votre profil, vos sessions et connexions, vos simulations, demandes, devis reçus,
        projets et votre activité. Il ne contient aucun mot de passe ni code de sécurité. Conservez-le en lieu
        sûr : il contient vos données personnelles.
      </p>
      <Button
        variant="secondary"
        loading={busy}
        icon={<Download className="size-4" aria-hidden="true" />}
        onClick={() => void download()}
      >
        Télécharger mes données
      </Button>
    </Card>
  )
}

function DeleteCard({ hasPassword, email }: { hasPassword: boolean; email: string }) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setOpen(false)
    setPassword('')
    setTyped('')
    setError(null)
  }
  const confirm = async () => {
    setError(null)
    try {
      await api('/users/me/delete', { method: 'POST', body: { password, confirmation: typed } })
    } catch (err) {
      setError(
        err instanceof ApiError && err.fields.length > 0
          ? (err.fields[0]?.message ?? err.message)
          : errorMessage(err),
      )
      return
    }
    // Le serveur a fermé toutes les sessions et effacé les cookies. Un chargement complet d'une
    // page publique vide aussi la mémoire du navigateur (jeton, cache), sans passer par les gardes.
    hardNavigate('/compte-supprime')
  }

  return (
    <Card className="border-danger/40">
      <h2 className="text-headline text-danger mb-1 font-semibold">Supprimer mon compte</h2>
      <div className="text-body text-label-2 mb-5 flex flex-col gap-2">
        <p>
          Vos données personnelles sont effacées définitivement : nom, adresse email, téléphone, photo,
          adresse, sessions, historique de connexion et simulations.
        </p>
        <p>
          Les demandes, devis et projets déjà engagés sont conservés sans votre nom, car ils concernent aussi
          l’ingénieur et l’entreprise. La suppression est impossible tant qu’un dossier est en cours.
        </p>
      </div>
      <Button
        variant="destructive"
        icon={<Trash2 className="size-4" aria-hidden="true" />}
        onClick={() => setOpen(true)}
      >
        Supprimer mon compte
      </Button>
      <ConfirmDialog
        open={open}
        title="Supprimer définitivement votre compte ?"
        description="Cette action est irréversible."
        confirmLabel="Supprimer mon compte"
        destructive
        confirmDisabled={!hasPassword || !password || typed.trim().toUpperCase() !== CONFIRMATION}
        onConfirm={confirm}
        onClose={close}
      >
        <div className="flex flex-col gap-4">
          {error ? <Alert>{error}</Alert> : null}
          {hasPassword ? (
            <>
              <PasswordInput
                label="Mot de passe"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Input
                label={`Saisissez ${CONFIRMATION} pour confirmer`}
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </>
          ) : (
            <Alert tone="warning">
              Votre compte a été créé avec Google et n’a pas de mot de passe. Définissez-en un d’abord, il
              vous sera demandé pour confirmer la suppression.
              <span className="mt-2 block">
                <SetPasswordLink email={email} />
              </span>
            </Alert>
          )}
        </div>
      </ConfirmDialog>
    </Card>
  )
}

export function DataPage() {
  const profile = useProfile()
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Mes données"
        description="Récupérez une copie de vos données ou supprimez votre compte."
      />
      <ExportCard />
      {profile.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : profile.isError ? (
        <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
      ) : (
        <DeleteCard hasPassword={profile.data.has_password} email={profile.data.email} />
      )}
    </div>
  )
}
