import { ArrowRight } from 'lucide-react'
import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router'

import { cn } from '@/lib/cn'

import { useInView } from '../hooks/useInView'
import { ctaClass } from './styles'

/** Bloc dont les animations (classes `a-…`) démarrent quand il devient visible. */
export function Play({ className, children }: { className?: string; children: ReactNode }) {
  const [ref, seen] = useInView<HTMLDivElement>()
  return (
    <div ref={ref} data-in={seen ? '' : undefined} className={cn('play', className)}>
      {children}
    </div>
  )
}

/**
 * Section de l'accueil. `spy` : entrée du menu à marquer comme active.
 * `aside` : titre à gauche, contenu à droite ; sinon le contenu prend toute la largeur.
 */
export function Section({
  id,
  spy = '',
  title,
  text,
  aside,
  children,
}: {
  id: string
  spy?: string
  title: string
  text?: string
  aside?: boolean
  children: ReactNode
}) {
  return (
    <section id={id} data-spy={spy} aria-labelledby={`${id}-titre`} className="scroll-mt-14">
      <div className="mx-auto max-w-6xl px-5 sm:px-10">
        <div
          className={cn(
            'border-label border-t pt-6 pb-20 lg:pb-28',
            aside && 'grid gap-x-12 gap-y-8 lg:grid-cols-[17rem_minmax(0,1fr)]',
          )}
        >
          <div>
            <h2 id={`${id}-titre`} className="text-title2 sm:text-title1 font-semibold">
              {title}
            </h2>
            {text ? (
              <p className="text-label-2 mt-3 max-w-2xl text-[1.0625rem] leading-relaxed">{text}</p>
            ) : null}
          </div>
          <div className={cn('min-w-0', !aside && 'mt-8')}>{children}</div>
        </div>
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

/** Onglets soulignés, parcourus aux flèches du clavier. Le contenu est rendu par `TabPanel`. */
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
    <div className={cn('max-w-full overflow-x-auto overflow-y-hidden', className)}>
      <div
        ref={ref}
        role="tablist"
        tabIndex={-1}
        aria-label={label}
        onKeyDown={onKeyDown}
        className="border-separator inline-flex min-w-full gap-6 border-b"
      >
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
                'text-body -mb-px min-h-11 border-b-2 font-medium whitespace-nowrap',
                selected ? 'border-label text-label' : 'text-label-2 hover:text-label border-transparent',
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
