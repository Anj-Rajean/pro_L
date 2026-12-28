import {
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'

import { cn } from '@/lib/cn'

export interface DropdownItem {
  label: string
  onSelect: () => void
  icon?: ReactNode
  destructive?: boolean
  disabled?: boolean
  /** Trait de séparation au-dessus de l'élément. */
  separated?: boolean
}

/** Menu déroulant accessible (bouton + role="menu", navigation au clavier). */
export function Dropdown({
  trigger,
  label,
  items,
  align = 'end',
  header,
  triggerClassName,
  floating = false,
}: {
  trigger: ReactNode
  label: string
  items: DropdownItem[]
  align?: 'start' | 'end'
  /** Contenu non interactif affiché en tête du menu (identité, contexte). */
  header?: ReactNode
  triggerClassName?: string
  floating?: boolean
}) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const containerRef = useRef<HTMLDivElement>(null)

  const menuRef = useRef<HTMLDivElement>(null)
  // Le menu reste visible même dans une table défilante ou sur la dernière ligne.
  useLayoutEffect(() => {
    const menu = menuRef.current
    const trigger = buttonRef.current
    if (!open || !floating || !menu || !trigger) return
    const place = () => {
      const rect = trigger.getBoundingClientRect()
      const left = align === 'end' ? rect.right - menu.offsetWidth : rect.left
      const below = window.innerHeight - rect.bottom
      const top =
        below < menu.offsetHeight + 8 && rect.top > below ? rect.top - menu.offsetHeight - 4 : rect.bottom + 4
      menu.style.left = String(Math.max(8, Math.min(left, window.innerWidth - menu.offsetWidth - 8))) + 'px'
      menu.style.top = String(Math.max(8, Math.min(top, window.innerHeight - menu.offsetHeight - 8))) + 'px'
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, floating, align])

  useEffect(() => {
    if (!open) return
    itemRefs.current.find((el) => el && !el.disabled)?.focus()
    const onPointer = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [open])

  const close = () => {
    setOpen(false)
    buttonRef.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const enabled = itemRefs.current.filter((el): el is HTMLButtonElement => !!el && !el.disabled)
    const index = enabled.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      enabled[(index + 1) % enabled.length]?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      enabled[(index - 1 + enabled.length) % enabled.length]?.focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className={
          triggerClassName ?? 'text-label-2 hover:bg-fill hover:text-label rounded-lg p-2 max-md:p-3'
        }
      >
        {trigger}
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          onKeyDown={onKeyDown}
          className={cn(
            'animate-sheet-in bg-surface border-separator shadow-raised rounded-card min-w-56 border p-1.5',
            floating
              ? 'fixed z-50 max-h-[calc(100dvh-1rem)] overflow-y-auto whitespace-normal'
              : cn(
                  'absolute z-40 mt-2',
                  align === 'end' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
                ),
          )}
        >
          {header ? <div className="border-separator mb-1 border-b px-3 pt-2 pb-3">{header}</div> : null}
          {items.map((item, index) => (
            <button
              key={item.label}
              ref={(el) => {
                itemRefs.current[index] = el
              }}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                close()
                item.onSelect()
              }}
              className={cn(
                'text-body hover:bg-fill focus:bg-fill flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left focus:outline-none max-md:py-3',
                'disabled:cursor-not-allowed disabled:opacity-40',
                item.separated && 'border-separator mt-1 rounded-t-none border-t pt-2.5',
                item.destructive ? 'text-danger' : 'text-label',
              )}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
