import { useState } from 'react'

import { api } from '@/lib/api'

/**
 * Compte créé avec Google : définir un mot de passe passe par le lien de réinitialisation envoyé
 * à l'adresse du compte (la possession de la boîte mail fait foi).
 */
export function SetPasswordLink({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle')
  if (state === 'sent')
    return (
      <span role="status">
        Un lien pour définir votre mot de passe a été envoyé à {email}. Il est valable 30 minutes.
      </span>
    )
  return (
    <button
      type="button"
      className="font-semibold underline disabled:opacity-60"
      disabled={state === 'busy'}
      onClick={() => {
        setState('busy')
        void api('/auth/forgot-password', { method: 'POST', auth: false, body: { email } })
          .catch(() => undefined)
          .finally(() => setState('sent'))
      }}
    >
      Recevoir un lien pour définir un mot de passe
    </button>
  )
}
