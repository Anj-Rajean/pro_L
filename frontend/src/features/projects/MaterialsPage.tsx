import { zodResolver } from '@hookform/resolvers/zod'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { NoMatch, Toolbar, ToolbarSelect } from '@/components/ui/Toolbar'
import { applyApiErrors, errorMessage } from '@/lib/forms'
import { includesAll } from '@/lib/text'

import { formatAr, formatNumber } from '../business/labels'
import type { Material, ProjectDetail } from '../business/types'
import { useProjectAction } from './useProjectAction'
import { useProjectContext } from './useProjectContext'

const qty = z.number({ error: 'Nombre attendu.' }).min(0, 'Valeur positive.').max(1e10, 'Trop grand.')
const materialSchema = z.object({
  name: z.string().trim().min(1, 'Ce champ est obligatoire.').max(120, '120 caractères au maximum.'),
  unit: z.string().trim().min(1, 'Ce champ est obligatoire.').max(20, '20 caractères au maximum.'),
  planned_quantity: qty,
  used_quantity: qty,
  unit_price: z.number({ error: 'Nombre attendu.' }).min(0, 'Valeur positive.').max(1e12, 'Trop grand.'),
  task_id: z.string(),
})
type MaterialForm = z.infer<typeof materialSchema>
const FIELDS = ['name', 'unit', 'planned_quantity', 'used_quantity', 'unit_price', 'task_id'] as const

export function MaterialDialog({
  taskId,
  project,
  material,
  onClose,
}: {
  project: ProjectDetail
  taskId?: string
  material: Material | null
  onClose: () => void
}) {
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState } = useForm<MaterialForm>({
    resolver: zodResolver(materialSchema),
    defaultValues: {
      name: material?.name ?? '',
      unit: material?.unit ?? '',
      planned_quantity: material?.planned_quantity ?? Number.NaN,
      used_quantity: material?.used_quantity ?? 0,
      unit_price: material?.unit_price ?? Number.NaN,
      task_id: material?.task_id ?? taskId ?? '',
    },
  })
  const action = useProjectAction<Record<string, unknown>>(project.id, (body) =>
    material
      ? { path: `/projects/${project.id}/materials/${material.id}`, method: 'PUT', body }
      : { path: `/projects/${project.id}/materials`, method: 'POST', body },
  )
  const recorded = !!material?.used_quantity
  const e = formState.errors
  const submit = handleSubmit(async (v) => {
    setGeneral(null)
    try {
      await action.mutateAsync({ ...v, task_id: v.task_id || null, note: material?.note ?? null })
      notify(material ? 'Matériau modifié.' : 'Matériau ajouté.')
      onClose()
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, FIELDS))
    }
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={material ? `Modifier « ${material.name} »` : 'Nouveau matériau'}
      size="side"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="material-form" loading={formState.isSubmitting}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="material-form" onSubmit={(ev) => void submit(ev)} noValidate className="flex flex-col gap-4">
        {general ? <Alert>{general}</Alert> : null}
        {recorded && <p className="text-footnote text-label-2">Consommation enregistrée · {material?.used_quantity} {material?.unit}. Le tarif reste fixe. Ajoutez une ligne en cas de changement de prix.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input readOnly={recorded} label="Matériau" required error={e.name?.message} {...register('name')} />
          <Input
            readOnly={recorded} label="Unité"
            required
            placeholder="sac, m³, kg…"
            error={e.unit?.message}
            {...register('unit')}
          />
          <Input
            label="Quantité prévue"
            type="number"
            step="0.001"
            error={e.planned_quantity?.message}
            {...register('planned_quantity', { valueAsNumber: true })}
          />
          <Input
            label="Quantité utilisée" min={material?.used_quantity??0}
            type="number"
            step="0.001"
            error={e.used_quantity?.message}
            {...register('used_quantity', { valueAsNumber: true })}
          />
          <Input
            readOnly={recorded} label="Prix unitaire (Ar)"
            type="number"
            step="0.01"
            error={e.unit_price?.message}
            {...register('unit_price', { valueAsNumber: true })}
          />
          <Select
            disabled={recorded} label="Tâche concernée"
            options={project.tasks.map((t) => ({ value: t.id, label: t.name }))}
            placeholder="Tout le projet"
            error={e.task_id?.message}
            {...register('task_id')}
          />
        </div>
      </form>
    </Dialog>
  )
}

/** RG14 : matériaux du projet ou d'une tâche, quantités prévue et utilisée, prix. */
export function MaterialsPage() {
  const project = useProjectContext()
  const { notify } = useToast()
  const [editing, setEditing] = useState<Material | null | 'new'>(null)
  const [toDelete, setToDelete] = useState<Material | null>(null)
  const del = useProjectAction<string>(project.id, (id) => ({
    path: `/projects/${project.id}/materials/${id}`,
    method: 'DELETE',
  }))
  const taskNames = new Map(project.tasks.map((t) => [t.id, t.name]))
  const manage = project.can_manage
  const [search, setSearch] = useState('')
  const [stage, setStage] = useState('')
  const [task, setTask] = useState('')
  const [over, setOver] = useState(false)
  const stageOf = new Map(project.tasks.map((t) => [t.id, t.stage_id]))
  const shown = project.materials.filter(
    (m) =>
      includesAll(search, m.name, m.task_id ? taskNames.get(m.task_id) : null) &&
      (!stage || (m.task_id !== null && stageOf.get(m.task_id) === stage)) &&
      (!task || m.task_id === task) &&
      (!over || m.used_quantity > m.planned_quantity),
  )
  const sum = (read: (m: Material) => number) => shown.reduce((total, m) => total + read(m), 0)
  const reset = () => {
    setSearch('')
    setStage('')
    setTask('')
    setOver(false)
  }
  return (
    <SettingsSection
      padded
      title="Matériaux"
      description="Quantités et coûts prévus, puis réellement utilisés sur le chantier."
    >
      <div className="flex flex-col gap-4">
        {project.materials_used_cost > project.budget ? (
          <Alert tone="warning">Le coût des matériaux utilisés dépasse le budget du projet.</Alert>
        ) : null}
        {project.materials.length ? (
          <Toolbar search={search} onSearch={setSearch} placeholder="Rechercher un matériau">
            <ToolbarSelect
              label="Filtrer par étape"
              value={stage}
              onChange={(value) => {
                setStage(value)
                setTask('')
              }}
              options={[
                { value: '', label: 'Toutes les étapes' },
                ...project.stages.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <ToolbarSelect
              label="Filtrer par tâche"
              value={task}
              onChange={setTask}
              options={[
                { value: '', label: 'Toutes les tâches' },
                ...project.tasks
                  .filter((t) => !stage || t.stage_id === stage)
                  .map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
            <Checkbox label="Dépassements" checked={over} onChange={(e) => setOver(e.target.checked)} />
          </Toolbar>
        ) : null}
        {project.materials.length && !shown.length ? (
          <NoMatch onReset={reset} />
        ) : project.materials.length ? (
          <div className="relative overflow-x-auto">
            <table className="text-body w-full">
              <caption className="sr-only">Matériaux du projet</caption>
              <thead>
                <tr className="text-footnote text-label-2 text-left">
                  <th scope="col" className="py-2 font-medium">
                    Matériau
                  </th>
                  <th scope="col" className="hidden py-2 pl-4 text-right font-medium md:table-cell">
                    Prévu
                  </th>
                  <th scope="col" className="hidden py-2 pl-4 text-right font-medium md:table-cell">
                    Utilisé
                  </th>
                  <th scope="col" className="hidden py-2 pl-4 text-right font-medium md:table-cell">
                    Écart
                  </th>
                  <th scope="col" className="hidden py-2 pl-4 text-right font-medium md:table-cell">
                    Coût prévu
                  </th>
                  <th scope="col" className="py-2 pl-4 text-right font-medium">
                    Coût réel
                  </th>
                  {manage ? (
                    <th scope="col" className="py-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {shown.map((m) => (
                  <tr key={m.id} className="border-separator border-t">
                    <td className="py-2">
                      {m.name}
                      {m.task_id ? (
                        <span className="text-footnote text-label-2 block">{taskNames.get(m.task_id)}</span>
                      ) : null}
                      <span className="text-footnote text-label-2 block tabular-nums md:hidden">
                        {`${formatNumber(m.used_quantity)} / ${formatNumber(m.planned_quantity)} ${m.unit}`}
                      </span>
                      {m.used_quantity > m.planned_quantity ? (
                        <span className="text-footnote text-danger block font-semibold">
                          Quantité prévue dépassée
                        </span>
                      ) : null}
                    </td>
                    <td className="hidden py-2 pl-4 text-right whitespace-nowrap tabular-nums md:table-cell">
                      {formatNumber(m.planned_quantity)} {m.unit}
                    </td>
                    <td
                      className={`hidden py-2 pl-4 text-right whitespace-nowrap tabular-nums md:table-cell ${m.used_quantity > m.planned_quantity ? 'text-danger font-semibold' : ''}`}
                    >
                      {formatNumber(m.used_quantity)} {m.unit}
                    </td>
                    <td className="hidden py-2 pl-4 text-right whitespace-nowrap tabular-nums md:table-cell">
                      {m.used_quantity > m.planned_quantity ? '+' : ''}
                      {formatNumber(m.used_quantity - m.planned_quantity)} {m.unit}
                    </td>
                    <td className="hidden py-2 pl-4 text-right whitespace-nowrap tabular-nums md:table-cell">
                      {formatAr(m.planned_cost)}
                    </td>
                    <td className="py-2 pl-4 text-right whitespace-nowrap tabular-nums">
                      {formatAr(m.used_cost)}
                    </td>
                    {manage ? (
                      <td className="py-2 text-right whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="plain"
                          icon={<Pencil className="size-4" aria-hidden="true" />}
                          aria-label={`Modifier ${m.name}`}
                          onClick={() => setEditing(m)}
                        />
                        <Button
                          size="sm"
                          variant="destructive-plain"
                          icon={<Trash2 className="size-4" aria-hidden="true" />}
                          aria-label={`Supprimer ${m.name}`}
                          onClick={() => setToDelete(m)}
                        />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-separator border-t-2 font-semibold">
                  <th scope="row" className="py-2 text-left">
                    {shown.length < project.materials.length ? 'Total affiché' : 'Total'}
                  </th>
                  <td colSpan={3} className="hidden md:table-cell" />
                  <td className="hidden py-2 pl-4 text-right whitespace-nowrap tabular-nums md:table-cell">
                    {formatAr(sum((m) => m.planned_cost))}
                  </td>
                  <td className="py-2 pl-4 text-right whitespace-nowrap tabular-nums">
                    {formatAr(sum((m) => m.used_cost))}
                  </td>
                  {manage ? <td /> : null}
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="text-body text-label-2">Aucun matériau enregistré.</p>
        )}
        {manage ? (
          <div>
            <Button
              variant="secondary"
              icon={<Plus className="size-4" aria-hidden="true" />}
              onClick={() => setEditing('new')}
            >
              Ajouter un matériau
            </Button>
          </div>
        ) : null}
      </div>
      {editing ? (
        <MaterialDialog
          project={project}
          material={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
      <ConfirmDialog
        open={toDelete !== null}
        title={`Supprimer « ${toDelete?.name ?? ''} » ?`}
        description="Un matériau déjà consommé ne peut pas être supprimé."
        confirmLabel="Supprimer"
        destructive
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return
          try {
            await del.mutateAsync(toDelete.id)
            notify('Matériau supprimé.')
          } catch (e) {
            notify(errorMessage(e), 'error')
          }
          setToDelete(null)
        }}
      />
    </SettingsSection>
  )
}
