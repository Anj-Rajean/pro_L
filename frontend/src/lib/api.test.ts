import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it } from 'vitest'

import { server } from '@/test/server'
import { authenticated, setCsrfCookie } from '@/test/render'

import { api, ApiError, getAccessToken, onSessionChange, refreshSession, setAccessToken } from './api'

afterEach(() => setAccessToken(null))

describe('client API', () => {
  it('joint le jeton d’accès en mémoire', async () => {
    setAccessToken('abc')
    server.use(
      http.get('/api/v1/users/me', ({ request }) =>
        HttpResponse.json({ auth: request.headers.get('Authorization') }),
      ),
    )
    await expect(api('/users/me')).resolves.toEqual({ auth: 'Bearer abc' })
  })

  it('envoie le jeton CSRF lu dans le cookie quand demandé', async () => {
    setCsrfCookie('csrf-123')
    server.use(
      http.post('/api/v1/auth/logout', ({ request }) =>
        HttpResponse.json({ csrf: request.headers.get('X-CSRF-Token') }),
      ),
    )
    await expect(api('/auth/logout', { method: 'POST', csrf: true })).resolves.toEqual({ csrf: 'csrf-123' })
  })

  it('convertit les erreurs au format uniforme', async () => {
    server.use(
      http.post('/api/v1/auth/register', () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              fields: [{ field: 'email', message: 'Adresse email invalide.' }],
            },
          },
          { status: 422 },
        ),
      ),
    )
    const error = await api('/auth/register', { method: 'POST', body: {} }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 422, code: 'validation_error', fields: [{ field: 'email' }] })
  })

  it('une panne du serveur pendant le renouvellement ne déconnecte pas', async () => {
    setCsrfCookie()
    setAccessToken('expire')
    const changes: unknown[] = []
    const off = onSessionChange((session) => changes.push(session))
    server.use(
      http.get('/api/v1/users/me', () => new HttpResponse(null, { status: 401 })),
      http.post('/api/v1/auth/refresh', () => new HttpResponse(null, { status: 502 })),
    )
    await expect(api('/users/me')).rejects.toMatchObject({
      status: 502,
      message: 'Le service est momentanément indisponible. Réessayez dans un instant.',
    })
    off()
    expect(changes).toEqual([])
    expect(getAccessToken()).toBe('expire')
  })

  it('signale une erreur réseau lisible', async () => {
    server.use(http.get('/api/v1/users/me', () => HttpResponse.error()))
    await expect(api('/users/me')).rejects.toMatchObject({ code: 'network_error', status: 0 })
  })

  it('renouvelle la session sur 401 puis rejoue la requête', async () => {
    setCsrfCookie()
    setAccessToken('expire')
    let refreshes = 0
    server.use(
      http.get('/api/v1/users/me', ({ request }) =>
        request.headers.get('Authorization') === 'Bearer jeton-acces'
          ? HttpResponse.json({ ok: true })
          : HttpResponse.json({ error: { code: 'unauthorized', message: 'x' } }, { status: 401 }),
      ),
      http.post('/api/v1/auth/refresh', () => {
        refreshes++
        return HttpResponse.json(authenticated())
      }),
    )
    await expect(api('/users/me')).resolves.toEqual({ ok: true })
    expect(refreshes).toBe(1)
    expect(getAccessToken()).toBe('jeton-acces')
  })

  it('sérialise les renouvellements concurrents (rotation du jeton)', async () => {
    setCsrfCookie()
    let refreshes = 0
    server.use(
      http.post('/api/v1/auth/refresh', async () => {
        refreshes++
        await new Promise((r) => setTimeout(r, 20))
        return HttpResponse.json(authenticated())
      }),
    )
    await Promise.all([refreshSession(), refreshSession(), refreshSession()])
    expect(refreshes).toBe(1)
  })

  it('efface la session et prévient l’application si le renouvellement échoue', async () => {
    setCsrfCookie()
    setAccessToken('vieux')
    const events: unknown[] = []
    const off = onSessionChange((s) => events.push(s))
    server.use(
      http.post('/api/v1/auth/refresh', () =>
        HttpResponse.json({ error: { code: 'x', message: 'x' } }, { status: 401 }),
      ),
    )
    await expect(refreshSession()).resolves.toBeNull()
    expect(getAccessToken()).toBeNull()
    expect(events).toEqual([null])
    off()
  })

  it('ne tente pas de renouvellement sans cookie de session', async () => {
    server.use(
      http.get('/api/v1/users/me', () =>
        HttpResponse.json({ error: { code: 'unauthorized', message: 'Non' } }, { status: 401 }),
      ),
    )
    await expect(api('/users/me')).rejects.toMatchObject({ status: 401 })
  })
})
