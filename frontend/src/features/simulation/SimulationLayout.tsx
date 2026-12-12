import { Outlet } from 'react-router'

import { AppShell } from '@/components/layout/AppShell'
import { Footer } from '@/components/layout/Footer'
import { PublicHeader } from '@/components/layout/PublicHeader'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { useAuth } from '@/lib/auth'

/** Même adresse pour tous : page publique pour un visiteur, espace de l'application une fois connecté. */
export function SimulationLayout() {
  const { status } = useAuth()
  if (status === 'authenticated') return <AppShell />
  return (
    <div className="flex min-h-dvh flex-col">
      {/* Session en cours de restauration : pas de menu public affiché un instant par erreur. */}
      {status === 'loading' ? null : <PublicHeader />}
      <main id="contenu" className="mx-auto w-full max-w-[94rem] flex-1 px-4 pt-24 pb-8 sm:px-6 sm:pt-28">
        {status === 'loading' ? <PageSkeleton /> : <Outlet />}
      </main>
      <Footer />
    </div>
  )
}
