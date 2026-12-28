import { FileDown, Eye } from 'lucide-react'
import { useState } from 'react'

import { Button, type ButtonSize, type ButtonVariant } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { apiBlob } from '@/lib/api'
import { saveBlob } from '@/lib/download'
import { errorMessage } from '@/lib/forms'

import type { Quote } from '../business/types'

/** Télécharge le PDF généré par le serveur (jeton en en-tête, jamais dans l'URL). */
export function PdfButton({
  quote,
  size,
  preview = false,
  disabled = false,
  variant = 'secondary',
}: {
  quote: Pick<Quote, 'id' | 'reference'>
  size?: ButtonSize
  preview?: boolean
  disabled?: boolean
  variant?: ButtonVariant
}) {
  const { notify } = useToast()
  const [busy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      const blob = await apiBlob(`/quotes/${quote.id}/pdf`)
      if (preview) {
        const url = URL.createObjectURL(blob)
        window.open(url, '_blank', 'noopener,noreferrer')
        window.setTimeout(() => URL.revokeObjectURL(url), 60000)
      } else saveBlob(blob, `${quote.reference}.pdf`)
    } catch (error) {
      notify(errorMessage(error), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button
      variant={variant}
      size={size}
      loading={busy}
      disabled={disabled || busy}
      icon={
        preview ? (
          <Eye className="size-4" aria-hidden="true" />
        ) : (
          <FileDown className="size-4" aria-hidden="true" />
        )
      }
      aria-label={size === 'sm' ? `Télécharger le PDF du devis ${quote.reference}` : undefined}
      onClick={() => void download()}
    >
      {preview ? 'Prévisualiser le PDF' : size === 'sm' ? 'PDF' : 'Télécharger le PDF'}
    </Button>
  )
}
