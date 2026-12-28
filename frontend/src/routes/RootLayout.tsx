import { Suspense, useEffect, useState } from 'react'
import { Outlet, ScrollRestoration } from 'react-router'

import { BrandMark } from '@/components/layout/Brand'
import { AppLoadingBar } from '@/components/ui/AppLoadingBar'

import { DocumentTitle } from './DocumentTitle'

function LoadingFallback({ onLoadingChange }: { onLoadingChange: (loading: boolean) => void }) {
  useEffect(() => {
    onLoadingChange(true)
    return () => onLoadingChange(false)
  }, [onLoadingChange])

  return (
    <div className="grid min-h-dvh place-items-center" role="status" aria-label="Chargement">
      <BrandMark variant="loading" className="size-16" />
    </div>
  )
}

export function RootLayout() {
  const [pageLoading, setPageLoading] = useState(false)

  return (
    <>
      <DocumentTitle />
      <AppLoadingBar pageLoading={pageLoading} />
      <Suspense fallback={<LoadingFallback onLoadingChange={setPageLoading} />}>
        <Outlet />
      </Suspense>
      {/* Haut de page à chaque navigation, position retrouvée avec « Précédent ». */}
      <ScrollRestoration />
    </>
  )
}
