// Les chantiers sont à Madagascar (UTC+3 toute l'année) : même heure affichée sur tous les appareils.
const timeZone = 'Indian/Antananarivo'
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone })
const dateOnly = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone })
const relative = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' })

/** Instant ISO → valeur d'un champ `datetime-local`, à l'heure de Madagascar. */
export function toLocalInput(iso: string): string {
  return new Date(new Date(iso).getTime() + 3 * 3_600_000).toISOString().slice(0, 16)
}

export function fromLocalInput(value: string): string {
  return `${value}:00+03:00`
}

/** Date du jour à Madagascar (AAAA-MM-JJ), comme le serveur. */
export function today(): string {
  return toLocalInput(new Date().toISOString()).slice(0, 10)
}

/** Instant ISO → jour à Madagascar (AAAA-MM-JJ). */
export const localDay = (iso: string): string => toLocalInput(iso).slice(0, 10)

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTime.format(new Date(iso)) : '—'
}

export function formatDate(iso: string | null | undefined): string {
  return iso ? dateOnly.format(new Date(iso)) : '—'
}

export function formatRelative(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return 'jamais'
  const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 60) return 'à l’instant'
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour')
  if (abs < 86400 * 30) return relative.format(Math.round(seconds / 86400), 'day')
  return formatDate(iso)
}

export function initials(first: string, last: string): string {
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
}

export const STATUS_LABELS: Record<string, string> = {
  pending_verification: 'À vérifier',
  active: 'Actif',
  suspended: 'Suspendu',
  deactivated: 'Désactivé',
}

export const AVAILABILITY_LABELS: Record<string, string> = {
  available: 'Disponible',
  busy: 'Occupé',
  unavailable: 'Indisponible',
}

export const LOGIN_REASONS: Record<string, string> = {
  password: 'Connexion',
  totp: 'Connexion avec code',
  totp_enrollment: 'Connexion et activation MFA',
  recovery_code: 'Connexion avec code de récupération',
  bad_credentials: 'Mot de passe incorrect',
  locked: 'Compte temporairement bloqué',
  suspended: 'Compte suspendu',
  email_not_verified: 'Adresse non vérifiée',
  mfa_failed: 'Code de vérification incorrect',
  recovery_failed: 'Code de récupération incorrect',
}

export const AUDIT_LABELS: Record<string, string> = {
  'user.registered': 'Inscription',
  'user.email_verified': 'Adresse vérifiée',
  'user.profile_updated': 'Profil modifié',
  'user.avatar_updated': 'Photo modifiée',
  'user.avatar_removed': 'Photo supprimée',
  'user.email_change_requested': 'Changement d’adresse demandé',
  'user.email_changed': 'Adresse modifiée',
  'auth.login': 'Connexion',
  'auth.logout': 'Déconnexion',
  'auth.logout_all': 'Déconnexion de tous les appareils',
  'auth.new_device': 'Nouvel appareil',
  'auth.mfa_failed': 'Code MFA incorrect',
  'auth.recovery_code_used': 'Code de récupération utilisé',
  'auth.refresh_reuse_detected': 'Réutilisation de jeton détectée',
  'auth.password_reset_requested': 'Réinitialisation demandée',
  'auth.password_reset': 'Mot de passe réinitialisé',
  'auth.password_changed': 'Mot de passe modifié',
  'mfa.enabled': 'MFA activée',
  'mfa.disabled': 'MFA désactivée',
  'mfa.recovery_regenerated': 'Codes de récupération régénérés',
  'session.revoked': 'Session fermée',
  'session.revoked_others': 'Autres sessions fermées',
  'invitation.created': 'Invitation envoyée',
  'invitation.revoked': 'Invitation révoquée',
  'invitation.accepted': 'Invitation acceptée',
  'admin.user_updated': 'Compte modifié',
  'admin.user_suspended': 'Compte suspendu',
  'admin.user_activated': 'Compte activé',
  'admin.user_deactivated': 'Compte désactivé',
  'admin.user_role_changed': 'Rôle modifié',
  'admin.sessions_revoked': 'Sessions révoquées',
  'admin.session_revoked': 'Session révoquée',
  'admin.mfa_reset': 'MFA réinitialisée',
  'admin.role_created': 'Rôle créé',
  'admin.role_updated': 'Rôle modifié',
  'admin.role_deleted': 'Rôle supprimé',
  'admin.role_permissions_changed': 'Permissions modifiées',
  'admin.policy_updated': 'Politique de sécurité modifiée',
  'admin.created_by_cli': 'Administrateur créé (console)',
  'demand.created': 'Demande déposée',
  'demand.assigned': 'Demande affectée',
  'demand.cancelled': 'Demande annulée',
  'visit.planned': 'Visite planifiée',
  'visit.cancelled': 'Visite annulée',
  'study.validated': 'Étude validée',
  'quote.created': 'Devis créé',
  'quote.sent': 'Devis transmis',
  'quote.accepter': 'Devis accepté',
  'quote.refuser': 'Devis refusé',
  'quote.reviser': 'Révision de devis demandée',
  'project.demarrer': 'Travaux démarrés',
  'project.suspendre': 'Travaux suspendus',
  'project.reprendre': 'Travaux repris',
  'project.terminer': 'Travaux achevés',
  'project.rouvrir': 'Travaux rouverts',
  'project.received': 'Réception validée',
  'project.closed': 'Projet clôturé',
  'prediction.proposed': 'Planning proposé',
  'prediction.valider': 'Proposition validée',
  'prediction.rejeter': 'Proposition rejetée',
  'legal.accepted': 'Document juridique accepté',
  'legal.document_created': 'Document juridique créé',
  'legal.version_created': 'Version juridique créée',
  'legal.version_updated': 'Brouillon juridique modifié',
  'legal.version_published': 'Version juridique publiée',
  'legal.version_archived': 'Version juridique archivée',
  'privacy.consent_granted': 'Accord facultatif donné',
  'privacy.consent_withdrawn': 'Accord facultatif retiré',
  'estimation.model_activated': 'Modèle activé',
  'estimation.model_trained': 'Modèle entraîné',
  'estimation.reference_added': 'Chantier de référence ajouté',
  'estimation.reference_deleted': 'Chantier de référence supprimé',
  'estimation.references_imported': 'Chantiers de référence importés',
  'estimation.references_updated': 'Valeurs de référence modifiées',
}
