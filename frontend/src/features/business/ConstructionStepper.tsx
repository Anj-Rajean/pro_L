import { Check, Minus, X } from 'lucide-react'

import { cn } from '@/lib/cn'

import type { Step, StepState } from './journey'

const STATE_TEXT: Record<StepState, string> = {
  done: 'terminée',
  current: 'en cours',
  todo: 'à venir',
  skipped: 'facultative, non utilisée',
  stopped: 'arrêtée',
}

const DOT: Record<StepState, string> = {
  done: 'bg-accent border-accent text-on-accent',
  current: 'border-accent bg-surface',
  todo: 'border-separator-strong bg-surface',
  skipped: 'border-separator-strong bg-surface text-label-3 border-dashed',
  stopped: 'bg-danger border-danger text-on-danger',
}

/** Parcours d'un dossier précis, de la simulation à la réception. */
export function ConstructionStepper({ steps, label }: { steps: Step[]; label: string }) {
  return (
    <ol aria-label={label} className="flex max-sm:flex-col">
      {steps.map(({ key, label: name, state }, index) => {
        const reached = state !== 'todo'
        return (
          <li
            key={key}
            aria-current={state === 'current' ? 'step' : undefined}
            className="relative flex flex-1 items-center gap-3 max-sm:pb-5 max-sm:last:pb-0 sm:flex-col sm:gap-2"
          >
            {index ? (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute transition-colors duration-500',
                  'max-sm:bottom-[calc(50%+0.625rem)] max-sm:left-[0.8125rem] max-sm:h-full max-sm:w-0.5',
                  'sm:top-[0.8125rem] sm:right-1/2 sm:h-0.5 sm:w-full',
                  reached ? 'bg-accent' : 'bg-separator-strong',
                )}
              />
            ) : null}
            <span
              aria-hidden="true"
              className={cn(
                'z-10 flex size-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors duration-200',
                DOT[state],
              )}
            >
              {state === 'done' ? <Check className="size-4" /> : null}
              {state === 'current' ? <span className="bg-accent size-2.5 rounded-full" /> : null}
              {state === 'skipped' ? <Minus className="size-3.5" /> : null}
              {state === 'stopped' ? <X className="size-4" /> : null}
            </span>
            <span
              className={cn(
                'text-footnote sm:text-center',
                state === 'current' ? 'font-semibold' : reached ? 'text-label' : 'text-label-2',
              )}
            >
              {name}
              <span className={state === 'skipped' ? 'text-label-3 block' : 'sr-only'}>
                {state === 'skipped' ? 'Facultative' : ` : ${STATE_TEXT[state]}`}
              </span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
