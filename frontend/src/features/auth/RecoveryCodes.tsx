import { Check, Copy, Download, Printer } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { SwapIcon } from '@/components/ui/SwapIcon'
import { useToast } from '@/components/ui/Toast'

/** Affichage unique des codes de récupération, avec copie, téléchargement et impression. */
export function RecoveryCodesPanel({ codes }: { codes: string[] }) {
  const { notify } = useToast()
  const [copied, setCopied] = useState(false)
  const text = `Codes de récupération IOLTY\nChaque code ne fonctionne qu'une fois.\n\n${codes.join('\n')}\n`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'))
      setCopied(true)
      notify('Codes copiés dans le presse-papiers.')
    } catch {
      notify('Copie impossible : sélectionnez les codes manuellement.', 'error')
    }
  }

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'iolty-codes-de-recuperation.txt'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col gap-4">
      <ul
        aria-label="Codes de récupération"
        className="rounded-card bg-fill/70 text-headline grid grid-cols-2 gap-x-6 gap-y-2 p-5 font-mono tracking-wider tabular-nums"
      >
        {codes.map((code) => (
          <li key={code} className="text-center select-all">
            {code}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void copy()}
          icon={<SwapIcon on={copied} from={<Copy className="size-4" />} to={<Check className="size-4" />} />}
        >
          {copied ? 'Copiés' : 'Copier'}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={download}
          icon={<Download className="size-4" aria-hidden="true" />}
        >
          Télécharger
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => window.print()}
          icon={<Printer className="size-4" aria-hidden="true" />}
        >
          Imprimer
        </Button>
      </div>
    </div>
  )
}
