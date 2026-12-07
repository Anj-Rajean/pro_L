import { Footer } from '@/components/layout/Footer'
import { PublicHeader } from '@/components/layout/PublicHeader'

import { ContactDetails } from './ContactDetails'

export function ContactPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main id="contenu" className="mx-auto w-full max-w-3xl flex-1 px-4 pt-28 pb-16 sm:px-6 lg:pt-36">
        <h1 className="text-title2 sm:text-title1 font-bold">Contact et assistance</h1>
        <p className="text-body text-label-2 mt-3 mb-8 max-w-prose">
          Écrivez ou appelez IOLTY pour une question sur votre compte, votre projet, un document juridique ou
          vos données personnelles.
        </p>
        <ContactDetails />
      </main>
      <Footer />
    </div>
  )
}
