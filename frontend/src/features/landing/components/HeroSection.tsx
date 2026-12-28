export function HeroSection() {
  return (
    <section id="accueil" data-spy="" aria-labelledby="accueil-titre" className="pt-28 sm:pt-36">
      <div className="mx-auto max-w-6xl px-5 sm:px-10">
        <h1
          id="accueil-titre"
          className="max-w-4xl text-[clamp(2.5rem,7vw,5.25rem)] leading-[1.02] font-semibold"
        >
          Combien coûtera votre maison ?
        </h1>
        <p className="mt-6 max-w-2xl text-[1.125rem] leading-relaxed">
          Partez d’une des cinq maisons ci-dessous et changez-la. Vous verrez son prix et la durée des
          travaux, sans créer de compte. Un ingénieur peut ensuite établir le devis et suivre le chantier.
        </p>
      </div>
    </section>
  )
}
