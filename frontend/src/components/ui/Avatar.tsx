import { cn } from '@/lib/cn'
import { initials } from '@/lib/format'

const sizes = {
  sm: 'size-8 text-caption',
  md: 'size-10 text-footnote',
  lg: 'size-16 text-title3',
  xl: 'size-24 text-title1',
}

export function Avatar({
  firstName,
  lastName,
  src,
  size = 'md',
  className,
}: {
  firstName: string
  lastName: string
  src?: string | null | undefined
  size?: keyof typeof sizes
  className?: string
}) {
  const base = cn(
    'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full',
    sizes[size],
    className,
  )
  if (src) return <img src={src} alt={`${firstName} ${lastName}`} className={cn(base, 'object-cover')} />
  return (
    // Initiales décoratives, hors du texte : le bouton qui les contient garde son propre nom.
    <span
      className={cn(
        base,
        'bg-accent-soft text-accent-hover font-semibold before:content-[attr(data-initials)]',
      )}
      data-initials={initials(firstName, lastName)}
      aria-hidden="true"
    />
  )
}
