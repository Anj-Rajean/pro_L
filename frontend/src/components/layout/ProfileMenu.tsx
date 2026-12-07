import { LogOut, Settings, UserRound, Users } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Avatar } from '@/components/ui/Avatar'
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown'
import { useAuth } from '@/lib/auth'

const ic = 'size-4.5 text-label-2'

/** Avatar de la barre supérieure et menu flottant du compte. */
export function ProfileMenu() {
  const { user, logout, can } = useAuth()
  const navigate = useNavigate()
  if (!user) return null
  const items: DropdownItem[] = [
    {
      label: 'Mon profil',
      icon: <UserRound className={ic} aria-hidden="true" />,
      onSelect: () => void navigate('/compte/informations'),
    },
    {
      label: 'Paramètres',
      icon: <Settings className={ic} aria-hidden="true" />,
      onSelect: () => void navigate('/compte'),
    },
  ]
  if (user.role_kind === 'ADMIN' && can('users.read')) {
    items.push({
      label: 'Gestion des utilisateurs',
      icon: <Users className={ic} aria-hidden="true" />,
      onSelect: () => void navigate('/admin/utilisateurs'),
    })
  }
  items.push({
    label: 'Se déconnecter',
    icon: <LogOut className="size-4.5" aria-hidden="true" />,
    destructive: true,
    separated: true,
    onSelect: () => void logout().then(() => navigate('/connexion', { replace: true })),
  })
  return (
    <Dropdown
      label="Menu du profil"
      triggerClassName="rounded-full p-1.5 hover:ring-4 hover:ring-[var(--c-accent-soft)] transition-shadow"
      trigger={
        <Avatar firstName={user.first_name} lastName={user.last_name} src={user.avatar_url} size="sm" />
      }
      header={
        <div className="min-w-0">
          <p className="text-body truncate font-semibold">
            {user.first_name} {user.last_name}
          </p>
          <p className="text-footnote text-label-2 truncate">{user.email}</p>
          <p className="text-caption text-accent mt-1 font-semibold">{user.role_name}</p>
        </div>
      }
      items={items}
    />
  )
}
