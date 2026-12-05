import { Brand } from '@/components/layout/Brand'

export function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <Brand />
      <main id="contenu" className="text-body text-label-2 mt-8 flex flex-col gap-5 leading-relaxed">
        <h1 className="text-title1 text-label font-bold">Conditions d’utilisation</h1>
        <p>
          IOLTY met à disposition une plateforme de simulation, de gestion et de suivi de projets de
          construction de maisons individuelles. En créant un compte, vous acceptez les conditions ci-dessous.
        </p>
        <h2 className="text-title3 text-label font-semibold">Compte et sécurité</h2>
        <p>
          Vous êtes responsable de la confidentialité de votre mot de passe et de vos codes de récupération.
          IOLTY ne vous les demandera jamais par email ou téléphone. Signalez sans délai toute activité
          suspecte.
        </p>
        <h2 className="text-title3 text-label font-semibold">Données personnelles</h2>
        <p>
          Les données collectées (identité, coordonnées, projet) servent uniquement au traitement de vos
          demandes. Les journaux de connexion sont conservés 90 jours et le journal d’audit un an. Vous pouvez
          demander la consultation ou la suppression de vos données.
        </p>
        <h2 className="text-title3 text-label font-semibold">Estimations</h2>
        <p>
          Les simulations sont indicatives. Seul un devis établi et validé par un ingénieur engage les
          parties.
        </p>
      </main>
    </div>
  )
}
