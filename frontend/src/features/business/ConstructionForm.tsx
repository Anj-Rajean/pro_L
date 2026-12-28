export function ConstructionHeader({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-3">
      <h1 className="text-title1 sm:text-large font-semibold">{title}</h1>
      <p className="text-label-2 mt-2 max-w-2xl text-[1.0625rem] leading-relaxed">{description}</p>
    </div>
  )
}

export function ConstructionSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-label border-t pt-5 pb-8">
      <h2 className="text-title3 mb-5 font-semibold">{title}</h2>
      {children}
    </section>
  )
}
