/** Contexte d'authentification : session en mémoire, défi MFA, destination après connexion. */
import { useQueryClient } from '@tanstack/react-query'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { api, hasSessionCookie, onSessionChange, refreshSession, setAccessToken } from './api'
import type {
  AuthenticatedResponse,
  EnrollmentConfirmResponse,
  LoginResponse,
  MfaSetup,
  SessionUser,
} from './types'

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous'

export interface PendingChallenge {
  kind: 'mfa_required' | 'mfa_enrollment_required'
  token: string
  expiresAt: string
  email: string
  /** Page demandée avant la connexion (chemin interne validé). */
  from: string | null
}

interface AuthContextValue {
  status: AuthStatus
  user: SessionUser | null
  /** Vrai quand la session vient d'expirer (et non d'une déconnexion volontaire). */
  expired: boolean
  challenge: PendingChallenge | null
  /** Destination après une connexion réussie ; utilisée par la garde des pages visiteurs. */
  landing: string | null
  login: (email: string, password: string, from?: string | null) => Promise<LoginResponse>
  /** Termine une connexion Google avec le ticket à usage unique reçu au retour. */
  loginWithGoogle: (ticket: string) => Promise<LoginResponse>
  verifyTotp: (code: string) => Promise<AuthenticatedResponse>
  verifyRecovery: (code: string) => Promise<AuthenticatedResponse>
  startEnrollment: () => Promise<MfaSetup>
  confirmEnrollment: (code: string) => Promise<EnrollmentConfirmResponse>
  /** Ouvre la session une fois les codes de récupération sauvegardés. */
  finishEnrollment: (session: AuthenticatedResponse) => void
  logout: () => Promise<void>
  logoutEverywhere: () => Promise<void>
  updateUser: (patch: Partial<SessionUser>) => void
  can: (permission: string) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

/** N'accepte qu'un chemin interne : pas de redirection ouverte vers un autre site. */
export function safeInternalPath(path: string | null | undefined): string | null {
  if (!path?.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return null
  if (path === '/' || path.startsWith('/connexion')) return null
  return path
}

/** Espace d'accueil selon la famille du rôle. */
export function homePathFor(user: SessionUser): string {
  return user.role_kind === 'ADMIN' ? '/admin' : '/espace'
}

const LOW_RECOVERY_CODES = 3

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<AuthStatus>(() => (hasSessionCookie() ? 'loading' : 'anonymous'))
  const [user, setUser] = useState<SessionUser | null>(null)
  const [expired, setExpired] = useState(false)
  const [challenge, setChallenge] = useState<PendingChallenge | null>(null)
  const [landing, setLanding] = useState<string | null>(null)
  const voluntaryLogout = useRef(false)

  const applySession = useCallback((session: AuthenticatedResponse, destination: string | null = null) => {
    setAccessToken(session.access_token)
    setUser(session.user)
    setLanding(destination)
    setStatus('authenticated')
    setExpired(false)
    setChallenge(null)
  }, [])

  const clearSession = useCallback(
    (wasExpired: boolean) => {
      setAccessToken(null)
      setUser(null)
      setLanding(null)
      setStatus('anonymous')
      setExpired(wasExpired)
      queryClient.clear()
    },
    [queryClient],
  )

  // Restauration de la session au chargement via le cookie HttpOnly.
  useEffect(() => {
    let cancelled = false
    if (!hasSessionCookie()) return
    refreshSession()
      .then((session) => {
        if (cancelled) return
        if (session) applySession(session)
        else setStatus('anonymous')
      })
      .catch(() => {
        if (!cancelled) setStatus('anonymous')
      })
    return () => {
      cancelled = true
    }
  }, [applySession])

  // Renouvellements ultérieurs (ou échec) déclenchés par le client HTTP.
  useEffect(
    () =>
      onSessionChange((session) => {
        if (session) {
          setUser(session.user)
          setStatus('authenticated')
        } else if (!voluntaryLogout.current) {
          clearSession(true)
        }
      }),
    [clearSession],
  )

  const startSession = useCallback(
    (result: LoginResponse, email: string, from: string | null) => {
      const destination = safeInternalPath(from)
      if (result.status === 'authenticated') applySession(result, destination)
      else
        setChallenge({
          kind: result.status,
          token: result.challenge_token,
          expiresAt: result.expires_at,
          email,
          from: destination,
        })
      return result
    },
    [applySession],
  )

  const login = useCallback(
    async (email: string, password: string, from: string | null = null) => {
      const result = await api<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
        auth: false,
      })
      return startSession(result, email, from)
    },
    [startSession],
  )

  const loginWithGoogle = useCallback(
    async (ticket: string) => {
      const result = await api<LoginResponse>('/auth/google/complete', {
        method: 'POST',
        body: { token: ticket },
        auth: false,
      })
      return startSession(result, '', null)
    },
    [startSession],
  )

  const requireChallenge = useCallback(
    (kind: PendingChallenge['kind']) => {
      if (challenge?.kind !== kind) throw new Error('Aucune vérification en cours.')
      return challenge
    },
    [challenge],
  )

  const verifyTotp = useCallback(
    async (code: string) => {
      const current = requireChallenge('mfa_required')
      const session = await api<AuthenticatedResponse>('/auth/mfa/verify', {
        method: 'POST',
        auth: false,
        body: { challenge_token: current.token, code },
      })
      applySession(session, current.from)
      return session
    },
    [applySession, requireChallenge],
  )

  const verifyRecovery = useCallback(
    async (code: string) => {
      const current = requireChallenge('mfa_required')
      const session = await api<AuthenticatedResponse>('/auth/mfa/recovery/verify', {
        method: 'POST',
        auth: false,
        body: { challenge_token: current.token, recovery_code: code },
      })
      // Peu de codes restants : on conduit l'utilisateur là où il peut les régénérer.
      const low = (session.recovery_codes_remaining ?? 0) <= LOW_RECOVERY_CODES
      applySession(session, low ? '/compte/securite' : current.from)
      return session
    },
    [applySession, requireChallenge],
  )

  const startEnrollment = useCallback(
    () =>
      api<MfaSetup>('/auth/mfa/enrollment/setup', {
        method: 'POST',
        auth: false,
        body: { challenge_token: requireChallenge('mfa_enrollment_required').token },
      }),
    [requireChallenge],
  )

  const confirmEnrollment = useCallback(
    (code: string) =>
      api<EnrollmentConfirmResponse>('/auth/mfa/enrollment/confirm', {
        method: 'POST',
        auth: false,
        body: { challenge_token: requireChallenge('mfa_enrollment_required').token, code },
      }),
    [requireChallenge],
  )

  const finishEnrollment = useCallback(
    (session: AuthenticatedResponse) => applySession(session, challenge?.from ?? null),
    [applySession, challenge],
  )

  const logout = useCallback(async () => {
    voluntaryLogout.current = true
    try {
      await api<unknown>('/auth/logout', { method: 'POST', csrf: true, auth: false })
    } catch {
      // La session locale est effacée même si le serveur est injoignable.
    } finally {
      clearSession(false)
      voluntaryLogout.current = false
    }
  }, [clearSession])

  const logoutEverywhere = useCallback(async () => {
    voluntaryLogout.current = true
    try {
      await api<unknown>('/auth/logout-all', { method: 'POST' })
    } finally {
      clearSession(false)
      voluntaryLogout.current = false
    }
  }, [clearSession])

  const updateUser = useCallback((patch: Partial<SessionUser>) => {
    setUser((current) => (current ? { ...current, ...patch } : current))
  }, [])

  const can = useCallback((permission: string) => user?.permissions.includes(permission) ?? false, [user])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      expired,
      challenge,
      landing,
      login,
      loginWithGoogle,
      verifyTotp,
      verifyRecovery,
      startEnrollment,
      confirmEnrollment,
      finishEnrollment,
      logout,
      logoutEverywhere,
      updateUser,
      can,
    }),
    [
      status,
      user,
      expired,
      challenge,
      landing,
      login,
      loginWithGoogle,
      verifyTotp,
      verifyRecovery,
      startEnrollment,
      confirmEnrollment,
      finishEnrollment,
      logout,
      logoutEverywhere,
      updateUser,
      can,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth doit être utilisé dans <AuthProvider>.')
  return context
}
