import { Bell, KeyRound, Mail, ShieldCheck, Smartphone, UserRound } from 'lucide-react'

import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { PageHeader, SettingsLink, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { formatDate, formatRelative } from '@/lib/format'

import { useMfaStatus, useProfile, useSessions } from './queries'

const ic = 'size-5'

export function OverviewPage() {
  const profile = useProfile()
  const mfa = useMfaStatus()
  const sessions = useSessions()
  if (profile.isPending) return <PageSkeleton />
  if (profile.isError) return <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
  const me = profile.data
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <PageHeader
        title="Mon compte"
        description="Gérez vos informations, votre sécurité et vos préférences."
      />
      <div className="flex flex-col items-center gap-3 text-center">
        <Avatar firstName={me.first_name} lastName={me.last_name} src={me.avatar_url} size="xl" />
        <div>
          <p className="text-title2 font-bold">
            {me.first_name} {me.last_name}
          </p>
          <p className="text-body text-label-2">{me.email}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Badge tone="accent">{me.role.name}</Badge>
          <Badge>Membre depuis le {formatDate(me.created_at)}</Badge>
        </div>
      </div>
      <SettingsSection>
        <SettingsLink
          to="/compte/informations"
          icon={<UserRound className={ic} aria-hidden="true" />}
          label="Informations personnelles"
          value={me.phone ?? undefined}
        />
        {me.role.kind === 'ENGINEER' ? (
          <SettingsLink
            to="/compte/profil-professionnel"
            icon={<Mail className={ic} aria-hidden="true" />}
            label="Profil professionnel"
          />
        ) : null}
      </SettingsSection>
      <SettingsSection title="Sécurité">
        <SettingsLink
          to="/compte/securite"
          icon={<ShieldCheck className={ic} aria-hidden="true" />}
          label="Double authentification"
          value={mfa.data ? (mfa.data.enabled ? 'Activée' : 'Désactivée') : undefined}
        />
        <SettingsLink
          to="/compte/securite#mot-de-passe"
          icon={<KeyRound className={ic} aria-hidden="true" />}
          label="Mot de passe"
        />
        <SettingsLink
          to="/compte/appareils"
          icon={<Smartphone className={ic} aria-hidden="true" />}
          label="Appareils connectés"
          value={sessions.data ? String(sessions.data.length) : undefined}
        />
      </SettingsSection>
      <SettingsSection footer={`Dernière connexion : ${formatRelative(me.last_login_at)}.`}>
        <SettingsLink
          to="/compte/notifications"
          icon={<Bell className={ic} aria-hidden="true" />}
          label="Notifications"
        />
      </SettingsSection>
    </div>
  )
}
