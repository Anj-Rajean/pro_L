import { Suspense, useEffect, useState } from 'react'
import { Outlet, ScrollRestoration } from 'react-router'

import { AppLoadingBar } from '@/components/ui/AppLoadingBar'
import { PageSkeleton } from '@/components/ui/Skeleton'

function LoadingFallback({ onLoadingChange }: { onLoadingChange: (loading: boolean) => void }) {
  useEffect(() => {
    onLoadingChange(true)
    return () => onLoadingChange(false)
  }, [onLoadingChange])

  return (
    <div className="mx-auto max-w-3xl p-10">
      <PageSkeleton />
    </div>
  )
}

export function RootLayout() {
  const [pageLoading, setPageLoading] = useState(false)

  return (
    <>
      <AppLoadingBar pageLoading={pageLoading} />
      <Suspense fallback={<LoadingFallback onLoadingChange={setPageLoading} />}>
        <Outlet />
      </Suspense>
      {/* Haut de page à chaque navigation, position retrouvée avec « Précédent ». */}
      <ScrollRestoration />
    </>
  )
}
