import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Card } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { useApiMutation } from '../business/queries'

type Demand = { id: string; title: string; reference: string; matching_mode: string }
type Requirements = { qualification: string; specialization: string }
type Candidate = {
  id: string
  name: string
  score: number
  experience: number
  load: number
  capacity: number
  region: string | null
  qualification: string | null
  specialization: string | null
}
type Scenario = {
  id: string
  created_at: string
  applied_at: string | null
  result: {
    optimal: boolean
    selected: string[]
    proposals: { id: string; title: string; candidate: Candidate | null; reason: string }[]
  }
}
const path = '/admin/matching/scenarios'
const key = ['admin', 'matching', 'scenarios']

export function AssignmentOptimizer({ demands }: { demands: Demand[] }) {
  const available = demands.filter((d) => d.matching_mode === 'assisted')
  const [inputs, setInputs] = useState<Record<string, Requirements>>({})
  const [current, setCurrent] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [confirm, setConfirm] = useState(false)
  const history = useQuery({ queryKey: key, queryFn: () => api<Scenario[]>(path) })
  const simulate = useApiMutation<Scenario, Record<string, Requirements>>(
    (requests) => ({ path, method: 'POST', body: { requests } }),
    { invalidate: [key] },
  )
  const apply = useApiMutation<Scenario, string[]>(
    (requests) => ({ path: path + '/' + current + '/apply', method: 'POST', body: { requests } }),
    { invalidate: [key] },
  )
  const scenario =
    history.data?.find((s) => s.id === current) ?? (simulate.data?.id === current ? simulate.data : undefined)
  const proposals = scenario?.result.proposals ?? []
  const checked = scenario?.applied_at ? scenario.result.selected : selected
  const batch = Object.fromEntries(
    Object.entries(inputs).filter(([id]) => available.some((d) => d.id === id)),
  )
  const failure = history.error ?? simulate.error ?? apply.error
  function choose(s?: Scenario) {
    setCurrent(s?.id ?? '')
    setSelected(s?.result.proposals.filter((p) => p.candidate).map((p) => p.id) ?? [])
    apply.reset()
  }
  return (
    <Card>
      <h2 className="font-semibold">Optimisation des affectations</h2>
      <p className="text-label-2 text-footnote">
        Recherche assistée uniquement. Le client choisit son ingénieur et celui-ci confirme sa disponibilité.
      </p>
      <Select
        label="Historique des affectations"
        placeholder="Nouvelle simulation"
        value={current}
        disabled={simulate.isPending || apply.isPending}
        options={(history.data ?? []).map((s) => ({
          value: s.id,
          label: formatDateTime(s.created_at) + (s.applied_at ? ' · Validée' : ' · Simulée'),
        }))}
        onChange={(e) => choose(history.data?.find((s) => s.id === e.target.value))}
      />
      {!scenario ? (
        <>
          {!available.length && <p>Aucune demande en recherche assistée.</p>}
          {available.map((d) => {
            const need = inputs[d.id]
            return (
              <div className="border-separator border-b py-3" key={d.id}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!!need}
                    onChange={(e) => {
                      const next = { ...inputs }
                      if (e.target.checked) next[d.id] = { qualification: '', specialization: '' }
                      else
                        return setInputs(
                          Object.fromEntries(Object.entries(next).filter(([id]) => id !== d.id)),
                        )
                      setInputs(next)
                    }}
                  />
                  {d.reference} · {d.title}
                </label>
                {need && (
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    <Input
                      label="Qualification requise (facultatif)"
                      maxLength={120}
                      value={need.qualification}
                      onChange={(e) =>
                        setInputs({ ...inputs, [d.id]: { ...need, qualification: e.target.value } })
                      }
                    />
                    <Input
                      label="Spécialité requise (facultatif)"
                      maxLength={120}
                      value={need.specialization}
                      onChange={(e) =>
                        setInputs({ ...inputs, [d.id]: { ...need, specialization: e.target.value } })
                      }
                    />
                  </div>
                )}
              </div>
            )
          })}
          <Button
            disabled={!Object.keys(batch).length}
            loading={simulate.isPending}
            onClick={() => simulate.mutate(batch, { onSuccess: choose })}
          >
            Optimiser les affectations
          </Button>
        </>
      ) : (
        <>
          <p className="font-semibold">
            {checked.length} sur {proposals.length} sélectionnées ·{' '}
            {scenario.result.optimal ? 'Optimum démontré' : 'Solution réalisable, optimum non démontré'}
          </p>
          {proposals.map(({ id, title, candidate: c, reason }) => {
            const count = proposals.filter((p) => p.candidate?.id === c?.id && checked.includes(p.id)).length
            return (
              <div key={id} className="border-separator border-b py-3">
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={checked.includes(id)}
                    disabled={!c || !!scenario.applied_at || apply.isPending}
                    onChange={(e) =>
                      setSelected(e.target.checked ? [...selected, id] : selected.filter((i) => i !== id))
                    }
                  />
                  {title}
                </label>
                {c && (
                  <>
                    <p>
                      {c.name} · {c.score} % · Charge {c.load} → {c.load + count} / {c.capacity}
                    </p>
                    <p className="text-label-2 text-footnote">
                      {[
                        c.qualification,
                        c.specialization,
                        c.region,
                        String(c.experience) + ' ans d’expérience',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </>
                )}
                <p className="text-footnote">{reason}</p>
              </div>
            )
          })}
          {scenario.applied_at ? (
            <Alert tone="info">Recommandations validées le {formatDateTime(scenario.applied_at)}.</Alert>
          ) : (
            <Button disabled={!selected.length} loading={apply.isPending} onClick={() => setConfirm(true)}>
              Valider la sélection
            </Button>
          )}
          <Button variant="plain" onClick={() => choose()}>
            Nouvelle simulation
          </Button>
        </>
      )}
      {failure && <Alert>{errorMessage(failure)}</Alert>}
      <ConfirmDialog
        open={confirm}
        title="Transmettre les recommandations ?"
        description="Les clients sélectionnés recevront une recommandation. La validation clôt cette simulation."
        confirmLabel="Transmettre"
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          try {
            await apply.mutateAsync(selected)
          } catch {
            return
          } finally {
            setConfirm(false)
          }
        }}
      />
    </Card>
  )
}
