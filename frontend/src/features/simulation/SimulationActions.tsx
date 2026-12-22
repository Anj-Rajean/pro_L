import { zodResolver } from '@hookform/resolvers/zod'
import { Copy, Ellipsis, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Dropdown } from '@/components/ui/Dropdown'
import { Input } from '@/components/ui/Input'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { applyApiErrors, errorMessage } from '@/lib/forms'

import { CharacteristicsFields } from '../business/CharacteristicsFields'
import { keys, useApiMutation } from '../business/queries'
import { CHARACTERISTIC_FIELDS, characteristicsPayload, characteristicsSchema } from '../business/schemas'
import type { Simulation } from '../business/types'
import { simulationName } from './compare'

const schema = characteristicsSchema.extend({
  label: z.string().trim().max(120, '120 caractères au maximum.'),
})
type SimulationForm = z.infer<typeof schema>

const formOf = (sim: Simulation) =>
  ({
    label: sim.label ?? '',
    house_model: sim.house_model ?? undefined,
    surface: sim.surface,
    levels: sim.levels,
    rooms: sim.rooms,
    construction_type: sim.construction_type,
    roof_type: sim.roof_type,
    finish_level: sim.finish_level,
    region: sim.region ?? '',
  }) as SimulationForm

const payload = (values: SimulationForm) => ({
  ...characteristicsPayload(values),
  label: values.label || null,
})

function EditDialog({ sim, onClose }: { sim: Simulation; onClose: () => void }) {
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState, control, setValue } = useForm<SimulationForm>({
    resolver: zodResolver(schema),
    defaultValues: formOf(sim),
  })
  const [model, levels] = useWatch({ control, name: ['house_model', 'levels'] })
  const save = useApiMutation<Simulation, SimulationForm>(
    (values) => ({
      path: `/simulations/${sim.id}`,
      method: 'PUT',
      body: { ...payload(values), ai_parameters: sim.ai_parameters },
    }),
    { invalidate: [keys.simulations] },
  )
  const submit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await save.mutateAsync(values)
      notify('Simulation enregistrée.')
      onClose()
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, [...CHARACTERISTIC_FIELDS, 'label']))
    }
  })
  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title="Renommer ou modifier"
      description={
        sim.demands.length
          ? 'Les demandes déjà déposées gardent leurs propres caractéristiques.'
          : 'L’estimation est recalculée si les caractéristiques changent.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="simulation-form" loading={formState.isSubmitting}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="simulation-form" noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
        {general ? <Alert>{general}</Alert> : null}
        <Input
          label="Nom de la simulation"
          maxLength={120}
          error={formState.errors.label?.message}
          {...register('label')}
        />
        <CharacteristicsFields
          model={model}
          levels={levels}
          setLevels={(v) => setValue('levels', v, { shouldValidate: true })}
          legacyMixed={sim.construction_type === 'mixte'}
          register={register}
          errors={formState.errors}
        />
      </form>
    </Dialog>
  )
}

/** Menu « ••• » d'une simulation, commun à la liste et à la page de détail. */
export function SimulationActions({ sim, onDeleted }: { sim: Simulation; onDeleted?: () => void }) {
  const { notify } = useToast()
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const options = { invalidate: [keys.simulations] }
  const duplicate = useApiMutation<Simulation>(
    () => ({
      path: '/simulations',
      method: 'POST',
      body: {
        ...payload({ ...formOf(sim), label: `${simulationName(sim)} (copie)`.slice(0, 120) }),
        ai_parameters: sim.ai_parameters,
      },
    }),
    options,
  )
  const refresh = useApiMutation<Simulation>(
    () => ({ path: `/simulations/${sim.id}/estimate`, method: 'POST' }),
    options,
  )
  const remove = useApiMutation<undefined>(() => ({ path: `/simulations/${sim.id}`, method: 'DELETE' }), {
    // La page de détail est quittée d'abord : sinon elle redemanderait une simulation disparue.
    invalidate: onDeleted ? [] : [keys.simulations],
  })
  const run = (action: typeof refresh, done: string) =>
    action.mutate(undefined, {
      onSuccess: () => notify(done),
      onError: (e) => notify(errorMessage(e), 'error'),
    })
  const icon = 'size-4'
  return (
    <>
      <Dropdown
        label={`Actions pour ${simulationName(sim)}`}
        trigger={<Ellipsis className="size-5" aria-hidden="true" />}
        items={[
          {
            label: 'Renommer ou modifier',
            icon: <Pencil className={icon} aria-hidden="true" />,
            onSelect: () => setDialog('edit'),
          },
          {
            label: 'Dupliquer',
            icon: <Copy className={icon} aria-hidden="true" />,
            onSelect: () => run(duplicate, 'Simulation dupliquée.'),
          },
          {
            label: 'Relancer l’estimation',
            icon: <RefreshCw className={icon} aria-hidden="true" />,
            onSelect: () => run(refresh, 'Estimation actualisée.'),
          },
          {
            label: 'Supprimer',
            icon: <Trash2 className={icon} aria-hidden="true" />,
            destructive: true,
            separated: true,
            onSelect: () => setDialog('delete'),
          },
        ]}
      />
      {dialog === 'edit' ? <EditDialog sim={sim} onClose={() => setDialog(null)} /> : null}
      <ConfirmDialog
        open={dialog === 'delete'}
        title="Supprimer cette simulation ?"
        description="Les demandes déjà déposées à partir de cette simulation ne sont pas affectées."
        confirmLabel="Supprimer"
        destructive
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          try {
            await remove.mutateAsync(undefined)
            notify('Simulation supprimée.')
            setDialog(null)
            onDeleted?.()
          } catch (error) {
            notify(errorMessage(error), 'error')
          }
        }}
      />
    </>
  )
}
