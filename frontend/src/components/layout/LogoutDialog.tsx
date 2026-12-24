import { useNavigate } from 'react-router'

import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useAuth } from '@/lib/auth'

export function LogoutDialog({ onClose }: { onClose: () => void }) {
  const { logout } = useAuth()
  const navigate = useNavigate()
  return (
    <ConfirmDialog
      open
      title="Se déconnecter ?"
      description="Votre session sur cet appareil prendra fin. Les modifications non enregistrées risquent d’être perdues."
      confirmLabel="Se déconnecter"
      destructive
      onClose={onClose}
      onConfirm={async () => {
        await logout()
        await navigate('/connexion', { replace: true })
      }}
    />
  )
}
