import { useAuth } from '@/lib/auth'

export interface NavItem {
  to: string
  label: string
  permission?: string
  end?: boolean
}

/** Entrée de la barre : un lien direct, ou une rubrique qui ouvre un panneau. */
export type NavEntry = { label: string; items: NavItem[] }

const direct = (item: NavItem): NavEntry => ({ label: item.label, items: [item] })

const WORK: NavEntry[] = [
  { to: '/ingenieurs', label: 'Trouver un ingénieur', permission: 'demands.create' },
  { to: '/simulations', label: 'Mes simulations', permission: 'demands.create' },
  { to: '/demandes', label: 'Demandes', permission: 'demands.read_own' },
  { to: '/opportunites', label: 'Opportunités de construction', permission: 'demands.read_assigned' },
  { to: '/demandes', label: 'Demandes attribuées', permission: 'demands.read_assigned' },
  { to: '/devis', label: 'Devis', permission: 'quotes.read_own' },
  { to: '/devis', label: 'Devis', permission: 'quotes.manage_assigned' },
  { to: '/projets', label: 'Projets', permission: 'projects.read_own' },
  { to: '/projets', label: 'Projets', permission: 'projects.read_assigned' },
].map(direct)

const ADMIN: NavEntry[] = [
  direct({ to: '/admin/mise-en-relation', label: 'Mise en relation', permission: 'demands.assign' }),
  direct({ to: '/admin', label: 'Tableau de bord', permission: 'stats.read', end: true }),
  direct({ to: '/demandes', label: 'Demandes', permission: 'projects.read_all' }),
  direct({ to: '/projets', label: 'Projets', permission: 'projects.read_all' }),
  {
    label: 'Comptes',
    items: [
      { to: '/admin/utilisateurs', label: 'Utilisateurs', permission: 'users.read' },
      { to: '/admin/invitations', label: 'Invitations', permission: 'users.create' },
      { to: '/admin/roles', label: 'Rôles', permission: 'roles.read' },
      { to: '/admin/permissions', label: 'Matrice des permissions', permission: 'roles.read' },
    ],
  },
  {
    label: 'Catalogue',
    items: [
      { to: '/admin/estimation', label: 'Estimation et prédiction', permission: 'catalog.manage' },
      { to: '/admin/prestations', label: 'Prestations', permission: 'catalog.manage' },
    ],
  },
  {
    label: 'Sécurité',
    items: [
      { to: '/admin/audit', label: 'Journal d’audit', permission: 'audit.read' },
      { to: '/admin/politique', label: 'Politique de sécurité', permission: 'policy.manage' },
      {
        to: '/admin/documents-juridiques',
        label: 'Documents juridiques',
        permission: 'legal.documents.read',
      },
    ],
  },
]

/** Entrées visibles selon le rôle et les permissions, sans doublon de destination. */
export function useNavigation(): NavEntry[] {
  const { user, can } = useAuth()
  if (!user) return []
  const entries =
    user.role_kind === 'ADMIN'
      ? ADMIN
      : [direct({ to: '/espace', label: 'Mon espace', end: true }), ...WORK, ...ADMIN]
  const seen = new Set<string>()
  return entries
    .map((entry) => ({
      ...entry,
      items: entry.items.filter((item) => {
        if ((item.permission && !can(item.permission)) || seen.has(item.to)) return false
        seen.add(item.to)
        return true
      }),
    }))
    .filter((entry) => entry.items.length > 0)
}

export function isActive(item: NavItem, pathname: string): boolean {
  return pathname === item.to || (!item.end && pathname.startsWith(`${item.to}/`))
}
