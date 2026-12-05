import { Copy } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { OTPInput } from '@/components/ui/OTPInput'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'
import type { MfaSetup } from '@/lib/types'

/** QR code + clé manuelle + saisie du premier code (partagé : enrôlement à la connexion et réglages). */
export function MfaSetupSteps({
  setup,
  onConfirm,
}: {
  setup: MfaSetup
  onConfirm: (code: string) => Promise<void>
}) {
  const { notify } = useToast()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const grouped = setup.secret.match(/.{1,4}/g)?.join(' ') ?? setup.secret

  const submit = async (value: string) => {
    if (busy || value.length !== 6) return
    setBusy(true)
    setError(null)
    try {
      await onConfirm(value)
    } catch (err) {
      setError(errorMessage(err))
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <ol className="text-body flex flex-col gap-5">
        <li>
          <p className="font-semibold">1. Scannez ce QR code</p>
          <p className="text-label-2">
            Avec Google Authenticator, Microsoft Authenticator, 1Password, Aegis…
          </p>
          <div className="mt-3 flex justify-center">
            <div className="rounded-card shadow-card bg-white p-3">
              <QRCodeSVG
                value={setup.otpauth_uri}
                size={176}
                level="M"
                title="QR code d’activation de la double authentification"
              />
            </div>
          </div>
        </li>
        <li>
          <p className="font-semibold">Ou saisissez la clé manuellement</p>
          <div className="rounded-control bg-fill/70 mt-2 flex items-center gap-2 px-3 py-2">
            <code
              className="text-footnote flex-1 font-mono tracking-wider break-all select-all"
              aria-label="Clé secrète"
            >
              {grouped}
            </code>
            <Button
              variant="plain"
              size="sm"
              aria-label="Copier la clé"
              icon={<Copy className="size-4" aria-hidden="true" />}
              onClick={() => {
                void navigator.clipboard.writeText(setup.secret).then(
                  () => notify('Clé copiée.'),
                  () => notify('Copie impossible.', 'error'),
                )
              }}
            />
          </div>
        </li>
        <li>
          <p className="mb-3 font-semibold">2. Saisissez le code affiché</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit(code)
            }}
            className="flex flex-col gap-4"
          >
            {error ? <Alert>{error}</Alert> : null}
            <OTPInput
              value={code}
              onChange={setCode}
              onComplete={(v) => void submit(v)}
              error={error ? ' ' : undefined}
              disabled={busy}
            />
            <Button type="submit" fullWidth loading={busy} disabled={code.length !== 6}>
              Activer
            </Button>
          </form>
        </li>
      </ol>
    </div>
  )
}
