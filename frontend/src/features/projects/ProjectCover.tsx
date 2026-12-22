import { RecordHouse } from '../architecture/RecordHouse'

import type { ProjectSummary } from '../business/types'
import { ProtectedImage } from './ProtectedImage'

/** Dernière photo du chantier ; à défaut, une illustration annoncée comme telle. */
export function ProjectCover({
  project,
  className,
  interactive = false,
}: {
  project: ProjectSummary
  className: string
  interactive?: boolean
}) {
  return (
    <div className="relative">
      {project.cover_photo_id ? (
        <ProtectedImage
          projectId={project.id}
          photoId={project.cover_photo_id}
          alt={`Dernière photo du chantier ${project.name}`}
          className={`${className} object-cover`}
        />
      ) : (
        <>
          <RecordHouse
            card
            interactive={interactive}
            record={project}
            progress={project.progress}
            className={`atelier-cover ${className}`}
          />
          <span className="bg-surface/90 text-caption text-label-2 absolute top-3 left-3 rounded-full px-2 py-0.5">
            Illustration indicative <span aria-hidden="true">· {project.progress} %</span>
          </span>
        </>
      )}
    </div>
  )
}
