import { ArrowRight } from 'lucide-react'
import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router'

import { NavPill } from '@/components/layout/GlassHeader'
import { cn } from '@/lib/cn'

import { useInView } from '../hooks/useInView'
import { ctaClass, order } from './styles'

/** Bloc dont les animations (classes `a-…`) démarrent quand il devient visible. */
export function Play({ className, children }: { className?: string; children: ReactNode }) {
  const [ref, seen] = useInView<HTMLDivElement>()
  return (
    <div ref={ref} data-in={seen ? '' : undefined} className={cn('play', className)}>
      {children}
    </div>
  )
}

/** Section de l'accueil. `spy` : entrée du menu à marquer comme active. */
export function Section({
  id,
  spy = '',
  title,
  text,
  className,
  children,
}: {
  id: string
  spy?: string
  title: string
  text?: string
  className?: string
  children: ReactNode
}) {
  return (
    <section
      id={id}
      data-spy={spy}
      aria-labelledby={`${id}-titre`}
      className={cn('scroll-mt-16 py-16 lg:py-24', className)}
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-10">
        <Play className="max-w-3xl">
          <h2
            id={`${id}-titre`}
            className="a-rise text-[clamp(1.875rem,3.6vw,3rem)] leading-[1.12] font-semibold tracking-tight text-balance"
          >
            {title}
          </h2>
          {text ? (
            <p
              className="a-rise text-label-2 mt-4 max-w-2xl text-[1.0625rem] leading-relaxed"
              style={order(1)}
            >
              {text}
            </p>
          ) : null}
        </Play>
        {children}
      </div>
    </section>
  )
}

export const Arrow = () => (
  <ArrowRight className="size-4 transition-transform group-hover:translate-x-[3px]" aria-hidden="true" />
)

export function Cta({
  to,
  variant = 'primary',
  arrow,
  children,
}: {
  to: string
  variant?: keyof typeof ctaClass
  arrow?: boolean
  children: ReactNode
}) {
  return (
    <Link to={to} className={ctaClass[variant]}>
      {children}
      {arrow ? <Arrow /> : null}
    </Link>
  )
}

/** Mention obligatoire sur tout aperçu : les valeurs sont fictives. */
export const Example = ({ children = 'Données d’exemple' }: { children?: ReactNode }) => (
  <p className="text-caption text-label-2">{children}</p>
)

/** Onglets : flèches du clavier, pastille active qui glisse. Le contenu est rendu par `TabPanel`. */
export function Tabs<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  className,
}: {
  id: string
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const onKeyDown = (event: KeyboardEvent) => {
    const index = options.findIndex((o) => o.value === value)
    const last = options.length - 1
    const target = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key]
    const next = target === undefined ? undefined : options[target]
    if (!next) return
    event.preventDefault()
    onChange(next.value)
    ref.current?.querySelector<HTMLElement>(`[data-nav="${next.value}"]`)?.focus()
  }
  return (
    <div className={cn('max-w-full overflow-x-auto', className)}>
      <div
        ref={ref}
        role="tablist"
        tabIndex={-1}
        aria-label={label}
        onKeyDown={onKeyDown}
        className="border-separator bg-surface relative inline-flex rounded-full border"
      >
        <NavPill active={value} />
        {options.map((option) => {
          const selected = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              id={`${id}-${option.value}`}
              data-nav={option.value}
              aria-selected={selected}
              aria-controls={`${id}-panneau`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(option.value)}
              className={cn(
                'text-footnote relative min-h-11 rounded-full px-4 font-semibold whitespace-nowrap transition-colors sm:px-5',
                selected ? 'text-label' : 'text-label-2 hover:text-label',
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function TabPanel({
  id,
  value,
  className,
  children,
}: {
  id: string
  value: string
  className?: string
  children: ReactNode
}) {
  return (
    <div role="tabpanel" id={`${id}-panneau`} aria-labelledby={`${id}-${value}`} className={className}>
      {/* La clé rejoue la transition à chaque changement d'onglet. */}
      <div key={value} className="a-fade">
        {children}
      </div>
    </div>
  )
}
