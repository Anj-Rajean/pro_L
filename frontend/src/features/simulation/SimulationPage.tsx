import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'

import { Brand } from '@/components/layout/Brand'
import { Button, buttonClass } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card } from '@/components/ui/Settings'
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
  characteristicsPayload,
  characteristicsSchema,
  type CharacteristicsForm,
} from '../business/schemas'
import type { Estimate, Simulation } from '../business/types'

/** Simulation publique (RG02) : visiteurs et clients. Rien n'est enregistré sans action explicite. */
export function SimulationPage() {
  const { user, can } = useAuth()
  const navigate = useNavigate()
  const { notify } = useToast()
  const [estimate, setEstimate] = useState<Estimate | null>(null)
  const [general, setGeneral] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const { register, handleSubmit, setError, getValues, formState } = useForm<CharacteristicsForm>({
    resolver: zodResolver(characteristicsSchema),
    defaultValues: CHARACTERISTICS_DEFAULTS,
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

  const onSave = async () => {
    try {
      const sim = await save.mutateAsync(undefined)
      notify('Simulation enregistrée.')
      void navigate(`/simulations#${sim.id}`)
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  return (
    <div className="min-h-dvh">
      <header className="border-separator bg-surface/85 sticky top-0 z-30 border-b backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <Brand />
          <nav aria-label="Compte" className="flex items-center gap-2">
            {user ? (
              <Link to={homePathFor(user)} className={buttonClass('primary', 'sm')}>
                Mon espace
              </Link>
            ) : (
              <>
                <Link to="/connexion" className={buttonClass('plain', 'sm')}>
                  Connexion
                </Link>
                <Link to="/inscription" className={buttonClass('primary', 'sm')}>
                  Créer un compte
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="contenu" className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-title1 font-bold">Simuler ma construction</h1>
          <p className="text-body text-label-2 mt-1">
            Décrivez votre future maison pour obtenir une première estimation du coût, de la durée et des
            matériaux.
          </p>
        </div>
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
            <div className="border-separator mt-6 flex flex-col gap-4 border-t pt-6">
              {canSave ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <Input
                    label="Nom de la simulation (facultatif)"
                    value={label}
                    maxLength={120}
                    onChange={(e) => setLabel(e.target.value)}
                    className="sm:min-w-72"
                  />
                  <Button variant="secondary" loading={save.isPending} onClick={() => void onSave()}>
                    Enregistrer
                  </Button>
                </div>
              ) : !user ? (
                <p className="text-body text-label-2">
                  <Link to="/inscription" className="text-accent font-semibold hover:underline">
                    Créez un compte
                  </Link>{' '}
                  pour enregistrer vos simulations et demander une étude à un ingénieur.
                </p>
              ) : null}
            </div>
          </Card>
        ) : null}
      </main>
    </div>
  )
}
