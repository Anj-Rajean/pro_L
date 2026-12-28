import { useEffect, useState } from 'react'

import { Dialog } from '@/components/ui/Dialog'

function Key({ children }: { children: string }) {
  return (
    <kbd className="border-separator text-footnote inline-grid h-7 min-w-7 place-items-center rounded-md border px-2 font-sans font-medium">
      {children}
    </kbd>
  )
}

/** Raccourcis du projet, en bas de page. Masqué sur mobile, sans clavier. */
export function ShortcutsHelp({
  pages,
  planning,
}: {
  pages: { key: string; label: string; shortcut: string }[]
  planning: boolean
}) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.ctrlKey || event.metaKey || document.querySelector('dialog[open]'))
        return
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('input,textarea,select,[contenteditable="true"]')
      )
        return
      event.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [])
  const rows = [
    ...pages.map((p) => ({ label: p.label, value: p.shortcut.toUpperCase() })),
    ...(planning ? [{ label: 'Chercher une tâche', value: '/' }] : []),
  ]
  return (
    <div className="flex justify-end max-md:hidden print:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-footnote text-label-2 hover:text-label min-h-10"
      >
        Raccourcis clavier
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title="Raccourcis clavier"
        description={
          <>
            Tapez <Key>G</Key>, puis la lettre de la page.
          </>
        }
      >
        <dl className="divide-separator divide-y">
          {rows.map((row) => (
            <div key={row.value} className="text-body flex min-h-11 items-center justify-between gap-4">
              <dt>{row.label}</dt>
              <dd>
                <Key>{row.value}</Key>
              </dd>
            </div>
          ))}
        </dl>
        {planning && <p className="text-footnote text-label-2 pt-2">La touche / s’utilise seule.</p>}
      </Dialog>
    </div>
  )
}
