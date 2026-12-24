export function ConstructionHeader({
  category,
  title,
  description,
  metrics,
}: {
  category: string
  title: string
  description: string
  metrics: [string, string][]
}) {
  return (
    <div className="rounded-2xl bg-[#142c29] p-6 text-white shadow-md sm:p-8">
      <p className="text-xs font-bold tracking-[0.18em] text-[#79ddca] uppercase">IOLTY · {category}</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-white/75">{description}</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {metrics.map(([name, value]) => (
          <div key={name} className="rounded-xl border border-white/15 bg-white/10 px-4 py-3">
            <p className="text-xs text-white/65">{name}</p>
            <p className="mt-1 text-lg font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

export function ConstructionSection({
  number,
  title,
  children,
}: {
  number: string
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="border-separator bg-surface rounded-2xl border p-5 shadow-sm sm:p-6">
      <div className="border-separator mb-5 flex items-center gap-3 border-b pb-4">
        <span className="bg-accent-soft text-accent flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold">
          {number}
        </span>
        <h2 className="text-headline font-bold">{title}</h2>
      </div>
      {children}
    </section>
  )
}
