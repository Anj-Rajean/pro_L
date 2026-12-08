import { useEffect, useState } from 'react'

import { Skeleton } from '@/components/ui/Skeleton'
import { apiBlob } from '@/lib/api'
import { cn } from '@/lib/cn'

import { photoPath } from './photoPath'

/** Les photos sont protégées : téléchargées avec le jeton puis affichées depuis un blob local. */
export function ProtectedImage({
  projectId,
  photoId,
  alt,
  className = 'aspect-[4/3] w-full object-cover',
}: {
  projectId: string
  photoId: string
  alt: string
  className?: string
}) {
  const [loaded, setLoaded] = useState<{ id: string; url: string | null } | null>(null)
  useEffect(() => {
    let objectUrl: string | null = null
    let active = true
    apiBlob(photoPath(projectId, photoId))
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setLoaded({ id: photoId, url: objectUrl })
      })
      .catch(() => {
        if (active) setLoaded({ id: photoId, url: null })
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [projectId, photoId])
  if (loaded?.id !== photoId) return <Skeleton className={className} />
  if (!loaded.url)
    return (
      <div className={cn('bg-fill text-footnote text-label-2 flex items-center justify-center', className)}>
        Image indisponible
      </div>
    )
  return <img src={loaded.url} alt={alt} className={className} />
}
