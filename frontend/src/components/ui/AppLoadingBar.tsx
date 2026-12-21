import { useIsFetching, useIsMutating } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useNavigation } from 'react-router'

export function AppLoadingBar({ pageLoading }: { pageLoading: boolean }) {
  const navigation = useNavigation()
  const fetching = useIsFetching()
  const mutating = useIsMutating()
  const active = pageLoading || navigation.state !== 'idle' || fetching > 0 || mutating > 0
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    // Les requêtes très courtes ne provoquent pas de clignotement.
    const timer = window.setTimeout(() => setVisible(active), active ? 150 : 250)
    return () => window.clearTimeout(timer)
  }, [active])

  if (!visible) return null

  return (
    <div className="app-loading-bar" role="progressbar" aria-label="Chargement en cours">
      <span className="app-loading-bar__indicator" />
    </div>
  )
}
