import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import { useApiMutation } from '../business/queries'

type Settings = { default_tax_rate: number | null }
export function QuoteSettingsSection() {
  const q = useQuery({ queryKey: ['quote-settings'], queryFn: () => api<Settings>('/admin/quotes/settings') })
  const [edited, setEdited] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { notify } = useToast()
  const value = edited ?? (q.data?.default_tax_rate == null ? '' : String(q.data.default_tax_rate))
  const save = useApiMutation<Settings, number | null>(
    (rate) => ({ path: '/admin/quotes/settings', method: 'PUT', body: { default_tax_rate: rate } }),
    { invalidate: [['quote-settings']] },
  )
  return (
    <SettingsSection
      padded
      title="TVA proposée pour les nouveaux devis"
      description="Le taux est copié à la création du devis et reste ajustable par l’ingénieur. Les devis existants ne sont pas modifiés."
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Input
          label="Taux de TVA par défaut (%)"
          type="number"
          step="0.01"
          min={0}
          max={100}
          value={value}
          onChange={(e) => setEdited(e.target.value)}
          hint="Vide : l’ingénieur doit renseigner le taux avant transmission."
          disabled={q.isPending || q.isError}
        />
        <Button
          variant="secondary"
          disabled={q.isPending || q.isError || edited === null}
          loading={save.isPending}
          onClick={() => {
            const n = value.trim() === '' ? null : Number(value)
            if (n !== null && (!Number.isFinite(n) || n < 0 || n > 100)) {
              setError('Choisissez un taux entre 0 et 100 %.')
              return
            }
            setError(null)
            save.mutate(n, {
              onSuccess: () => {
                setEdited(null)
                notify('Taux proposé enregistré.')
              },
              onError: (e) => setError(errorMessage(e)),
            })
          }}
        >
          Enregistrer le taux
        </Button>
      </div>
      {error || q.isError ? (
        <Alert>{error ?? 'Les réglages des devis ne sont pas disponibles.'}</Alert>
      ) : null}
    </SettingsSection>
  )
}
