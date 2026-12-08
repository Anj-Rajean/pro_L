import { useOutletContext } from 'react-router'

import type { ProjectDetail } from '../business/types'

/** Projet déjà chargé par `ProjectLayout`. */
export const useProjectContext = () => useOutletContext<ProjectDetail>()
