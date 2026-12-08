import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FactList } from '@/components/ui/FactList'
import { Input } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { useToast } from '@/components/ui/Toast'
import { formatDate, formatDateTime, fromLocalInput, toLocalInput } from '@/lib/format'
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
  const past = current !== null && new Date(current).getTime() < new Date().getTime()
  return (
    <SettingsSection
      padded
      title="Visite technique"
      description={
        current
          ? `Rendez-vous le ${formatDateTime(current)}.`
          : demand.engineer
            ? 'Aucun rendez-vous fixé.'
            : 'L’ingénieur fixera la visite après son affectation.'
      }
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
      ) : (
        <FactList
          facts={[
            ['État', current ? (past ? 'Date passée' : 'Programmée') : 'Non programmée'],
            ['Lieu', `${demand.address}, ${demand.city}`],
            [
              'Ingénieur',
              demand.engineer ? `${demand.engineer.first_name} ${demand.engineer.last_name}` : 'Non affecté',
            ],
            ...(demand.study?.visit_date
              ? [['Visite effectuée le', formatDate(demand.study.visit_date)] as [string, string]]
              : []),
          ]}
        />
      )}
    </SettingsSection>
  )
}
