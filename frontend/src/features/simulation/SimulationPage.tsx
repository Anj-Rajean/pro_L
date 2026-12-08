import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card, PageHeader } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { homePathFor, useAuth } from '@/lib/auth'
import { applyApiErrors, errorMessage } from '@/lib/forms'

import { CharacteristicsFields } from '../business/CharacteristicsFields'
import { EstimateResult } from '../business/EstimateResult'
import { keys, useApiMutation } from '../business/queries'
import {
  CHARACTERISTIC_FIELDS,
  CHARACTERISTICS_DEFAULTS,
  characteristicsFromParams,
  characteristicsPayload,
  characteristicsSchema,
  type CharacteristicsForm,
} from '../business/schemas'
import type { Estimate, Simulation } from '../business/types'

/** Simulation (RG02), publique ou dans l'espace de l'utilisateur connecté (cf. SimulationLayout). Rien n'est enregistré sans action explicite. */
export function SimulationPage() {
  const { user, can } = useAuth()
  const navigate = useNavigate()
  const { notify } = useToast()
  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const [general, setGeneral] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [params] = useSearchParams()
  const [given] = useState(() => characteristicsFromParams(params))
  const { register, handleSubmit, setError, getValues, formState } = useForm<CharacteristicsForm>({
    resolver: zodResolver(characteristicsSchema),
    defaultValues: given ?? CHARACTERISTICS_DEFAULTS,
  })
  const save = useApiMutation<Simulation>(
    () => ({
      path: '/simulations',
      method: 'POST',
      body: { ...characteristicsPayload(getValues()), label: label.trim() || null },
    }),
    { invalidate: [keys.simulations] },
  )
  const canSave = can('simulations.run') && user?.role_kind === 'CLIENT'

  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      setEstimate(
        await api<Estimate>('/simulations/estimate', {
          method: 'POST',
          body: characteristicsPayload(values),
          auth: false,
        }),
      )
    } catch (error) {
      setEstimate(null)
      setGeneral(applyApiErrors(error, setError, CHARACTERISTIC_FIELDS))
    }
  })

  // Arrivée depuis l'accueil avec des valeurs déjà saisies : l'estimation est lancée tout de suite.
  const started = useRef(false)
  useEffect(() => {
    if (!given || started.current) return
    started.current = true
    void onSubmit()
  }, [given, onSubmit])

  const onSave = async (next: 'list' | 'request') => {
    try {
      const sim = await save.mutateAsync(undefined)
      notify('Simulation enregistrée.')
      void navigate(next === 'list' ? `/simulations#${sim.id}` : `/demandes/nouvelle?simulation=${sim.id}`)
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <GridBackground />
      {user ? (
        <>
          <Link
            to={canSave ? '/simulations' : homePathFor(user)}
            className="text-accent text-body flex items-center gap-1 hover:underline max-md:min-h-11"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {canSave ? 'Mes simulations' : 'Mon espace'}
          </Link>
          <PageHeader
            title="Nouvelle simulation"
            description={
              canSave
                ? 'Estimez votre projet, puis enregistrez-le ou demandez une étude à un ingénieur.'
                : 'Estimation rapide du coût, de la durée et des matériaux. Rien n’est enregistré.'
            }
          />
        </>
      ) : (
        <div>
          <h1 className="text-title3 sm:text-title2 font-bold">Simuler ma construction</h1>
          <p className="text-body text-label-2 mt-1">
            Décrivez votre future maison pour obtenir une première estimation du coût, de la durée et des
            matériaux.
          </p>
        </div>
      )}
      <Card>
        <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-6">
          {general ? <Alert>{general}</Alert> : null}
          <CharacteristicsFields register={register} errors={formState.errors} />
          <div>
            <Button type="submit" loading={formState.isSubmitting}>
              Estimer
            </Button>
          </div>
        </form>
      </Card>
      {estimate ? (
        <Card>
          <EstimateResult estimate={estimate} />
          {canSave ? (
            <div className="border-separator mt-6 border-t pt-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Input
                  label="Nom de la simulation (facultatif)"
                  value={label}
                  maxLength={120}
                  onChange={(e) => setLabel(e.target.value)}
                  className="sm:min-w-72"
                />
                <Button variant="secondary" disabled={save.isPending} onClick={() => void onSave('list')}>
                  Enregistrer
                </Button>
                {can('demands.create') ? (
                  <Button disabled={save.isPending} onClick={() => void onSave('request')}>
                    Enregistrer et demander une étude
                  </Button>
                ) : null}
              </div>
            </div>
          ) : !user ? (
            <div className="border-separator mt-6 border-t pt-6">
              <p className="text-body text-label-2">
                <Link to="/inscription" className="text-accent font-semibold hover:underline">
                  Créez un compte
                </Link>{' '}
                pour enregistrer vos simulations et demander une étude à un ingénieur.
              </p>
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  )
}
