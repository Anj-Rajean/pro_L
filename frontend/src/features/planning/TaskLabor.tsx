import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { errorMessage } from '@/lib/forms'
import type { Labor, ProjectDetail, Task } from '../business/types'
import { formatAr } from '../business/labels'
import { useProjectAction } from '../projects/useProjectAction'

export function TaskLabor({ project, task }: { project: ProjectDetail; task: Task }) {
  const [editing, setEditing] = useState<Labor | 'new' | null>(null)
  const [error, setError] = useState('')
  const assignments = (project.labor ?? []).filter((row) => row.task_id === task.id)
  const url = '/tasks/' + task.id + '/labor'
  const action = useProjectAction<Record<string, unknown> | string>(project.id, (body) =>
    typeof body === 'string'
      ? { path: url + '/' + body, method: 'DELETE' }
      : { path: url, method: 'PUT', body },
  )
  const save = async (body: Record<string, unknown> | string) => {
    setError('')
    try {
      await action.mutateAsync(body)
      setEditing(null)
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  const row = editing === 'new' ? null : editing
  const recorded = !!(row?.actual || row?.receipt)
  const editable = project.can_manage && !task.archive_reason
  return (
    <section className="grid gap-3" aria-label="Ouvriers">
      <h3 className="font-semibold">Ouvriers · {assignments.length}</h3>
      {assignments.map((item) => (
        <div key={item.id} className="border-separator border-b pb-2">
          <p>
            {item.worker} · {item.qualification} · {formatAr(item.rate)} / {item.unit}
          </p>
          <p className="text-footnote">
            Prévu · {item.planned} {item.unit}(s) · {formatAr(item.planned_cost)}
          </p>
          <p className="text-footnote">
            Réalisé ·{' '}
            {item.actual_cost == null || item.actual == null
              ? 'À renseigner'
              : String(item.actual) + ' ' + item.unit + '(s) · ' + formatAr(item.actual_cost)}{' '}
            {item.receipt ? ' · ' + item.receipt : ''}
          </p>
          {editable ? (
            <>
              <Button size="sm" variant="plain" onClick={() => setEditing(item)}>
                Modifier l’affectation
              </Button>
              {!item.receipt && !item.actual ? (
                <Button size="sm" variant="destructive-plain" onClick={() => void save(item.id)}>
                  Retirer
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ))}
      {error ? <Alert>{error}</Alert> : null}
      {editing ? (
        <form
          key={row?.id ?? 'new'}
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            void save({
              ...Object.fromEntries(data),
              ...(recorded && { unit: row.unit }),
              id: row?.id,
              actual: data.get('actual') || null,
              receipt: data.get('receipt') || null,
            })
          }}
        >
          <Input readOnly={recorded} label="Ouvrier" name="worker" defaultValue={row?.worker} required />
          <Input label="Qualification" name="qualification" defaultValue={row?.qualification} required />
          <Select
            disabled={recorded}
            label="Unité de temps"
            name="unit"
            defaultValue={row?.unit ?? 'jour'}
            options={[
              { value: 'jour', label: 'Jours' },
              { value: 'heure', label: 'Heures' },
            ]}
          />
          <Input
            readOnly={recorded}
            label="Tarif unitaire (Ar)"
            name="rate"
            type="number"
            min={0}
            step=".01"
            defaultValue={row?.rate}
            required
          />
          <Input
            label="Temps prévu"
            name="planned"
            type="number"
            min={0}
            step=".01"
            defaultValue={row?.planned}
            required
          />
          <Input
            label="Temps réel cumulé"
            name="actual"
            type="number"
            min={row?.actual ?? 0}
            step=".01"
            defaultValue={row?.actual ?? ''}
          />
          <Input
            readOnly={!!row?.receipt}
            label="Référence du justificatif"
            name="receipt"
            defaultValue={row?.receipt ?? ''}
          />
          <div className="flex flex-wrap items-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
              Annuler
            </Button>
            <Button type="submit" loading={action.isPending}>
              Enregistrer
            </Button>
          </div>
        </form>
      ) : editable ? (
        <Button variant="secondary" onClick={() => setEditing('new')}>
          Affecter un ouvrier
        </Button>
      ) : null}
    </section>
  )
}
