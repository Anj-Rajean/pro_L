import { FileDown } from 'lucide-react'
import { useState } from 'react'

import { Button, type ButtonSize } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { apiBlob } from '@/lib/api'
import { saveBlob } from '@/lib/download'
import { errorMessage } from '@/lib/forms'

import type { Quote } from '../business/types'

/** Télécharge le PDF généré par le serveur (jeton en en-tête, jamais dans l'URL). */
export function PdfButton({ quote, size }: { quote: Pick<Quote, 'id' | 'reference'>; size?: ButtonSize }) {
  const { notify } = useToast()
  const [busy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      saveBlob(await apiBlob(`/quotes/${quote.id}/pdf`), `${quote.reference}.pdf`)
    } catch (error) {
      notify(errorMessage(error), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button
      variant="secondary"
      size={size}
      loading={busy}
      icon={<FileDown className="size-4" aria-hidden="true" />}
      aria-label={size === 'sm' ? `Télécharger le PDF du devis ${quote.reference}` : undefined}
      onClick={() => void download()}
    >
      {size === 'sm' ? 'PDF' : 'Télécharger le PDF'}
    </Button>
  )
}
