import { Camera, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import type { Profile } from '@/lib/types'

import { useApplyProfile } from './queries'

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 2 * 1024 * 1024

export function AvatarEditor({ profile }: { profile: Profile }) {
  const input = useRef<HTMLInputElement>(null)
  const apply = useApplyProfile()
  const { notify } = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const upload = async (file: File) => {
    setError(null)
    if (!ACCEPTED.includes(file.type)) return setError('Formats acceptés : JPEG, PNG ou WebP.')
    if (file.size > MAX_BYTES) return setError('La photo ne doit pas dépasser 2 Mo.')
    const form = new FormData()
    form.append('file', file)
    setBusy(true)
    try {
      apply(await api<Profile>('/users/me/avatar', { method: 'POST', formData: form }))
      notify('Photo mise à jour.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      apply(await api<Profile>('/users/me/avatar', { method: 'DELETE' }))
      notify('Photo supprimée.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <Avatar
        firstName={profile.first_name}
        lastName={profile.last_name}
        src={profile.avatar_url}
        size="lg"
      />
      <div className="flex flex-col items-center gap-2 sm:items-start">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={busy}
            icon={<Camera className="size-4" aria-hidden="true" />}
            onClick={() => input.current?.click()}
          >
            Changer la photo
          </Button>
          {profile.avatar_url ? (
            <Button
              variant="destructive-plain"
              size="sm"
              disabled={busy}
              icon={<Trash2 className="size-4" aria-hidden="true" />}
              onClick={() => void remove()}
            >
              Supprimer
            </Button>
          ) : null}
        </div>
        <p className="text-footnote text-label-3">JPEG, PNG ou WebP, 2 Mo maximum.</p>
        {error ? (
          <p role="alert" className="text-footnote text-danger">
            {error}
          </p>
        ) : null}
        <input
          ref={input}
          type="file"
          accept={ACCEPTED.join(',')}
          className="sr-only"
          tabIndex={-1}
          aria-label="Choisir une photo de profil"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void upload(file)
          }}
        />
      </div>
    </div>
  )
}
