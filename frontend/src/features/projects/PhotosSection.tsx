import { ImagePlus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { SettingsSection } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api, apiBlob } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { keys, useApiMutation, usePhotos } from '../business/queries'
import type { Photo, ProjectDetail } from '../business/types'

/** Les photos sont protégées : téléchargées avec le jeton puis affichées depuis un blob local. */
function ProtectedImage({ projectId, photo }: { projectId: string; photo: Photo }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let objectUrl: string | null = null
    let active = true
    apiBlob(`/projects/${projectId}/photos/${photo.id}/file`)
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [projectId, photo.id])
  if (failed)
    return (
      <div className="bg-fill text-footnote text-label-2 flex aspect-[4/3] items-center justify-center">
        Image indisponible
      </div>
    )
  if (!url) return <Skeleton className="aspect-[4/3] w-full" />
  return (
    <img src={url} alt={photo.caption ?? 'Photo de chantier'} className="aspect-[4/3] w-full object-cover" />
  )
}

export function PhotosSection({ project }: { project: ProjectDetail }) {
  const photos = usePhotos(project.id)
  const { notify } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [taskId, setTaskId] = useState('')
  const [caption, setCaption] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const remove = useApiMutation<undefined, string>(
    (id) => ({ path: `/projects/${project.id}/photos/${id}`, method: 'DELETE' }),
    {
      invalidate: [keys.photos(project.id), keys.project(project.id)],
    },
  )
  const taskNames = new Map(project.tasks.map((t) => [t.id, t.name]))
  const leafTasks = project.tasks.map((t) => ({ value: t.id, label: t.name }))

  const upload = async (file: File) => {
    setError(null)
    if (!taskId) return setError('Choisissez la tâche concernée.')
    if (file.size > 8 * 1024 * 1024) return setError('Photo trop volumineuse (8 Mo maximum).')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
      return setError('Formats acceptés : JPEG, PNG ou WebP.')
    const form = new FormData()
    form.append('file', file)
    if (caption.trim()) form.append('caption', caption.trim())
    setUploading(true)
    try {
      await api<Photo>(`/tasks/${taskId}/photos`, { method: 'POST', formData: form })
      setCaption('')
      notify('Photo ajoutée.')
      await photos.refetch()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <SettingsSection padded title="Photos du chantier">
      <div className="flex flex-col gap-5">
        {project.can_manage && project.tasks.length ? (
          <div className="flex flex-col gap-3">
            {error ? <Alert>{error}</Alert> : null}
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Select
                label="Tâche"
                options={leafTasks}
                placeholder="Choisir une tâche"
                value={taskId}
                onChange={(e) => setTaskId(e.target.value)}
              />
              <Input
                label="Légende (facultatif)"
                maxLength={255}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
              />
              <Button
                icon={<ImagePlus className="size-4" aria-hidden="true" />}
                loading={uploading}
                onClick={() => fileRef.current?.click()}
              >
                Ajouter une photo
              </Button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void upload(file)
              }}
            />
          </div>
        ) : null}
        {photos.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : !photos.data?.length ? (
          <p className="text-body text-label-2">Aucune photo pour le moment.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {photos.data.map((photo) => (
              <li key={photo.id} className="rounded-card border-separator overflow-hidden border">
                <ProtectedImage projectId={project.id} photo={photo} />
                <div className="flex items-start justify-between gap-2 p-3">
                  <div>
                    <p className="text-body font-semibold">
                      {photo.caption ?? taskNames.get(photo.task_id) ?? 'Photo'}
                    </p>
                    <p className="text-footnote text-label-2">
                      {taskNames.get(photo.task_id)} · {formatDateTime(photo.created_at)}
                    </p>
                  </div>
                  {project.can_manage ? (
                    <Button
                      size="sm"
                      variant="destructive-plain"
                      icon={<Trash2 className="size-4" aria-hidden="true" />}
                      aria-label="Supprimer la photo"
                      onClick={() =>
                        remove.mutate(photo.id, {
                          onError: (e) => notify(errorMessage(e), 'error'),
                          onSuccess: () => notify('Photo supprimée.'),
                        })
                      }
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SettingsSection>
  )
}
