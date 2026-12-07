/**
 * Client HTTP de l'API.
 *
 * - Le jeton d'accès vit uniquement en mémoire (jamais localStorage ni sessionStorage).
 * - Le jeton de renouvellement est un cookie HttpOnly inaccessible au JavaScript.
 * - Les renouvellements sont sérialisés entre onglets (Web Locks) pour respecter la rotation.
 */
import type { AuthenticatedResponse } from './types'

export const API_BASE = '/api/v1'

export interface FieldError {
  field: string
  message: string
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: FieldError[]

  constructor(status: number, code: string, message: string, fields: FieldError[] = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

let accessToken: string | null = null
let refreshInFlight: Promise<AuthenticatedResponse | null> | null = null
type Listener = (session: AuthenticatedResponse | null) => void
const listeners = new Set<Listener>()

export function setAccessToken(token: string | null): void {
  accessToken = token
}

export function getAccessToken(): string | null {
  return accessToken
}

/** Notifié quand la session change à la suite d'un renouvellement (ou de son échec). */
export function onSessionChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function readCookie(name: string): string | null {
  const prefix = `${name}=`
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length))
  }
  return null
}

export function hasSessionCookie(): boolean {
  return readCookie('iolty_csrf') !== null
}

function csrfHeaders(): Record<string, string> {
  const token = readCookie('iolty_csrf')
  return token ? { 'X-CSRF-Token': token } : {}
}

async function parseError(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as {
      error?: { code?: string; message?: string; fields?: FieldError[] }
    }
    const error = body.error
    return new ApiError(
      response.status,
      error?.code ?? 'http_error',
      error?.message ?? 'Une erreur est survenue.',
      error?.fields ?? [],
    )
  } catch {
    const message = [502, 503, 504].includes(response.status)
      ? 'Le service est momentanément indisponible. Réessayez dans un instant.'
      : 'Une erreur est survenue.'
    return new ApiError(response.status, 'http_error', message)
  }
}

const NETWORK_ERROR = new ApiError(
  0,
  'network_error',
  'Impossible de joindre le serveur. Vérifiez votre connexion puis réessayez.',
)

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const url = new URL(`${API_BASE}${path}`, window.location.origin)
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
  }
  return url.href
}

async function doRefresh(): Promise<AuthenticatedResponse | null> {
  let response: Response
  try {
    response = await fetch(buildUrl('/auth/refresh'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { ...csrfHeaders() },
    })
  } catch {
    throw NETWORK_ERROR
  }
  // Panne passagère : la session reste valable, seule une réponse 4xx y met fin.
  if (response.status >= 500) throw await parseError(response)
  if (!response.ok) {
    accessToken = null
    listeners.forEach((l) => l(null))
    return null
  }
  const session = (await response.json()) as AuthenticatedResponse
  accessToken = session.access_token
  listeners.forEach((l) => l(session))
  return session
}

/** Renouvelle la session ; un seul renouvellement à la fois, y compris entre onglets. */
export function refreshSession(): Promise<AuthenticatedResponse | null> {
  if (!refreshInFlight) {
    const run = (): Promise<AuthenticatedResponse | null> => doRefresh()
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
    const task = locks ? locks.request('iolty-refresh', run) : run()
    refreshInFlight = task.finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  formData?: FormData
  query?: Record<string, string | number | boolean | null | undefined>
  /** Joindre le jeton d'accès (par défaut : oui). */
  auth?: boolean
  /** Envoyer l'en-tête CSRF (routes authentifiées par cookie). */
  csrf?: boolean
  signal?: AbortSignal
}

export async function api<T>(path: string, options: RequestOptions = {}, retried = false): Promise<T> {
  const { method = 'GET', body, formData, query, auth = true, csrf = false, signal } = options
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`
  if (csrf) Object.assign(headers, csrfHeaders())

  let response: Response
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      credentials: 'same-origin',
      body: formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw NETWORK_ERROR
  }

  if (response.status === 401 && auth && !retried && hasSessionCookie()) {
    const session = await refreshSession()
    if (session) return api<T>(path, options, true)
  }
  if (!response.ok) throw await parseError(response)
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

/** Télécharge un fichier protégé (photo de chantier) avec le jeton d'accès, sous forme de Blob. */
export async function apiBlob(path: string, retried = false): Promise<Blob> {
  const headers: Record<string, string> = {}
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  let response: Response
  try {
    response = await fetch(buildUrl(path), { headers, credentials: 'same-origin' })
  } catch {
    throw NETWORK_ERROR
  }
  if (response.status === 401 && !retried && hasSessionCookie()) {
    const session = await refreshSession()
    if (session) return apiBlob(path, true)
  }
  if (!response.ok) throw await parseError(response)
  return response.blob()
}
