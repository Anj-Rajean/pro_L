import { ChevronLeft, ChevronRight, Download, ImagePlus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { SettingsSection } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { NoMatch, ToolbarSelect } from '@/components/ui/Toolbar'
import { api, apiBlob } from '@/lib/api'
import { saveBlob } from '@/lib/download'
import { formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { keys, useApiMutation, usePhotos } from '../business/queries'
import type { Photo, ProjectDetail } from '../business/types'
import { photoPath } from './photoPath'
import { ProtectedImage } from './ProtectedImage'
import { useProjectContext } from './useProjectContext'

/** Photo en grand, avec navigation au clavier et téléchargement. */
function Lightbox({
  project,
  photos,
  index,
  onChange,
  onClose,
}: {
  project: ProjectDetail
  photos: Photo[]
  index: number
  onChange: (index: number) => void
  onClose: () => void
}) {
  const { notify } = useToast()
  const photo = photos[index]
  const last = photos.length - 1
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' && index > 0) onChange(index - 1)
      if (event.key === 'ArrowRight' && index < last) onChange(index + 1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [index, last, onChange])
  if (!photo) return null
  const task = project.tasks.find((t) => t.id === photo.task_id)
  const title = photo.caption ?? task?.name ?? 'Photo de chantier'
  const download = async () => {
    try {
      const blob = await apiBlob(photoPath(project.id, photo.id))
      const extension = blob.type.split('/')[1] ?? 'jpg'
      saveBlob(blob, `${project.reference}-${photo.created_at.slice(0, 10)}-${index + 1}.${extension}`)
    } catch (e) {
      notify(errorMessage(e), 'error')
    }
  }
  return (
    <Dialog
      open
      size="xl"
      onClose={onClose}
      title={title}
      description={`${task?.name ?? 'Tâche supprimée'} · ${formatDateTime(photo.created_at)} · ${index + 1} sur ${photos.length}`}
      footer={
        <>
          <Button
            variant="secondary"
            icon={<ChevronLeft className="size-4" aria-hidden="true" />}
            disabled={index === 0}
            onClick={() => onChange(index - 1)}
          >
            Précédente
          </Button>
          <Button
            variant="secondary"
            icon={<ChevronRight className="size-4" aria-hidden="true" />}
            disabled={index === last}
            onClick={() => onChange(index + 1)}
          >
            Suivante
          </Button>
          <Button icon={<Download className="size-4" aria-hidden="true" />} onClick={() => void download()}>
            Télécharger
          </Button>
        </>
      }
    >
      <ProtectedImage
        projectId={project.id}
        photoId={photo.id}
        alt={title}
        className="h-[60dvh] w-full object-contain"
      />
    </Dialog>
  )
}

export function PhotosPage() {
  const project = useProjectContext()
  const photos = usePhotos(project.id)
  const { notify } = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [params] = useSearchParams()
  const cache = useQueryClient()
  const initialTask = project.tasks.find((t) => t.id === params.get('tache'))?.id ?? ''
  const [taskId, setTaskId] = useState(initialTask)
  const [caption, setCaption] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const remove = useApiMutation<undefined, string>(
    (id) => ({ path: `/projects/${project.id}/photos/${id}`, method: 'DELETE' }),
    {
      invalidate: [keys.photos(project.id), keys.project(project.id), keys.projectHistory(project.id)],
    },
  )
  const tracked = new Set(
    project.tasks.filter((t) => t.actual_start_date || t.status !== 'a_faire').map((t) => t.id),
  )
  const taskNames = new Map(project.tasks.map((t) => [t.id, t.name]))
  const [stageFilter, setStageFilter] = useState('')
  const [taskFilter, setTaskFilter] = useState(initialTask)
  const [opened, setOpened] = useState<number | null>(null)
  const stageOf = new Map(project.tasks.map((t) => [t.id, t.stage_id]))
  const shown = (photos.data ?? [])
    .filter(
      (p) =>
        (!stageFilter || stageOf.get(p.task_id) === stageFilter) && (!taskFilter || p.task_id === taskFilter),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const days = [...new Set(shown.map((p) => formatDate(p.created_at)))]
  const leafTasks = project.tasks.map((t) => ({ value: t.id, label: t.name }))

  const upload = async (file: File) => {
    setError(null)
    if (!taskId) return setError('Choisissez la tâche concernée.')
    if (file.size > 8 * 1024 * 1024) return setError('Photo trop lourde (8 Mo au maximum).')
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
      void cache.invalidateQueries({ queryKey: keys.projectHistory(project.id) })
      void cache.invalidateQueries({ queryKey: keys.project(project.id) })
      await photos.refetch()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <SettingsSection flat padded title="Photos du chantier">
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
                variant="secondary"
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
        ) : photos.isError ? (
          <ErrorState error={photos.error} onRetry={() => void photos.refetch()} />
        ) : !photos.data.length ? (
          <p className="text-body text-label-2">Aucune photo pour l’instant.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              <ToolbarSelect
                label="Filtrer par étape"
                value={stageFilter}
                onChange={(value) => {
                  setStageFilter(value)
                  setTaskFilter('')
                }}
                options={[
                  { value: '', label: 'Toutes les étapes' },
                  ...project.stages.map((st) => ({ value: st.id, label: st.name })),
                ]}
              />
              <ToolbarSelect
                label="Filtrer par tâche"
                value={taskFilter}
                onChange={setTaskFilter}
                options={[
                  { value: '', label: 'Toutes les tâches' },
                  ...project.tasks
                    .filter((t) => !stageFilter || t.stage_id === stageFilter)
                    .map((t) => ({ value: t.id, label: t.name })),
                ]}
              />
            </div>
            {shown.length ? null : (
              <NoMatch
                onReset={() => {
                  setStageFilter('')
                  setTaskFilter('')
                }}
              />
            )}
            {days.map((day) => (
              <section key={day} aria-label={`Photos du ${day}`} className="flex flex-col gap-3">
                <h3 className="text-headline font-semibold">{day}</h3>
                <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {shown.map((photo, index) =>
                    formatDate(photo.created_at) === day ? (
                      <li key={photo.id} className="min-w-0">
                        <button
                          type="button"
                          className="rounded-card block w-full cursor-zoom-in overflow-hidden"
                          aria-label={`Agrandir : ${photo.caption ?? taskNames.get(photo.task_id) ?? 'photo'}`}
                          onClick={() => setOpened(index)}
                        >
                          <ProtectedImage
                            projectId={project.id}
                            photoId={photo.id}
                            alt={photo.caption ?? 'Photo de chantier'}
                          />
                        </button>
                        <div className="flex items-start justify-between gap-2 pt-2">
                          <div className="min-w-0">
                            {photo.caption ? (
                              <p className="text-body font-semibold break-words">{photo.caption}</p>
                            ) : null}
                            <p className="text-footnote text-label-2">{taskNames.get(photo.task_id)}</p>
                          </div>
                          {project.can_manage && !tracked.has(photo.task_id) ? (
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
                    ) : null,
                  )}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
      {opened !== null ? (
        <Lightbox
          project={project}
          photos={shown}
          index={opened}
          onChange={setOpened}
          onClose={() => setOpened(null)}
        />
      ) : null}
    </SettingsSection>
  )
}
