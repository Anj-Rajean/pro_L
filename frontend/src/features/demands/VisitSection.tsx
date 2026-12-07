import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { useToast } from '@/components/ui/Toast'
import { formatDateTime, fromLocalInput, toLocalInput } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { keys, useApiMutation } from '../business/queries'
import type { DemandDetail } from '../business/types'

/** Rendez-vous sur le terrain : fixé, reporté ou annulé par l'ingénieur, visible du client. */
export function VisitSection({ demand, editable }: { demand: DemandDetail; editable: boolean }) {
  const { notify } = useToast()
  const current = demand.visit_planned_at
  const [value, setValue] = useState(current ? toLocalInput(current) : '')
  const [error, setError] = useState<string | null>(null)
  const plan = useApiMutation<DemandDetail, string | null>(
    (planned_at) => ({ path: `/demands/${demand.id}/visit`, method: 'PUT', body: { planned_at } }),
    { setData: (d) => keys.demand(d.id), invalidate: [keys.demandLists] },
  )
  const send = (planned: string | null) => {
    setError(null)
    plan.mutate(planned, {
      onSuccess: (d) => {
        setValue(d.visit_planned_at ? toLocalInput(d.visit_planned_at) : '')
        notify(
          planned ? 'Visite enregistrée. Le client est prévenu.' : 'Visite annulée. Le client est prévenu.',
        )
      },
      onError: (e) => setError(errorMessage(e)),
    })
  }
  if (!editable && !current) return null
  return (
    <SettingsSection
      padded
      title="Visite technique"
      description={current ? `Rendez-vous le ${formatDateTime(current)}.` : 'Aucun rendez-vous fixé.'}
    >
      {editable ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="Date et heure de la visite"
              type="datetime-local"
              value={value}
              error={error ?? undefined}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <Button
            disabled={!value || (current !== null && value === toLocalInput(current))}
            loading={plan.isPending}
            onClick={() => send(fromLocalInput(value))}
          >
            {current ? 'Reporter la visite' : 'Planifier la visite'}
          </Button>
          {current ? (
            <Button variant="destructive-plain" disabled={plan.isPending} onClick={() => send(null)}>
              Annuler la visite
            </Button>
          ) : null}
        </div>
      ) : null}
    </SettingsSection>
  )
}
