import { Link } from 'react-router'

import { cn } from '@/lib/cn'

/** Logo IOLTY : pictogramme maison repris de l'identité existante. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3.5 10.8 12 3.7l8.5 7.1" />
      <path d="M5.8 9.4v10.4h12.4V9.4" />
      <path d="M9.6 19.8v-5.6h4.8v5.6" />
    </svg>
  )
}

export function Brand({
  to = '/',
  className,
  compact,
}: {
  to?: string
  className?: string
  compact?: boolean
}) {
  return (
    <Link
      to={to}
      className={cn('inline-flex items-center gap-2.5 rounded-lg', className)}
      aria-label="IOLTY — accueil"
    >
      <span className="bg-accent text-on-accent shadow-card flex size-9 items-center justify-center rounded-[0.7rem]">
        <BrandMark className="size-5" />
      </span>
      {compact ? null : <span className="text-title3 font-bold tracking-tight">IOLTY</span>}
    </Link>
  )
}
