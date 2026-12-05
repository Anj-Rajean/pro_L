import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/lib/api'
import { GuestOnly } from '@/routes/guards'
import { renderPage, renderRoutes } from '@/test/render'
import { server } from '@/test/server'

import { LoginPage } from './LoginPage'
import { MfaSetupSteps } from './MfaSetupSteps'
import { MfaVerifyPage } from './MfaVerifyPage'
import { RecoveryCodesPanel } from './RecoveryCodes'
import { RecoveryLoginPage } from './RecoveryLoginPage'

const codes = ['AAAAA-11111', 'BBBBB-22222']

afterEach(() => {
  vi.restoreAllMocks()
})

function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
}

describe('Panneau des codes de récupération', () => {
  it('copie les codes puis l’indique', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    const { user } = renderPage(<RecoveryCodesPanel codes={codes} />)
    mockClipboard(writeText)
    await user.click(screen.getByRole('button', { name: 'Copier' }))
    expect(writeText).toHaveBeenCalledWith('AAAAA-11111\nBBBBB-22222')
    expect(await screen.findByText('Codes copiés dans le presse-papiers.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copiés' })).toBeInTheDocument()
  })

  it('signale un presse-papiers indisponible', async () => {
    const { user } = renderPage(<RecoveryCodesPanel codes={codes} />)
    mockClipboard(() => Promise.reject(new Error('refusé')))
    await user.click(screen.getByRole('button', { name: 'Copier' }))
    expect(
      await screen.findByText('Copie impossible : sélectionnez les codes manuellement.'),
    ).toBeInTheDocument()
  })

  it('télécharge un fichier texte et ouvre l’impression', async () => {
    const created: Blob[] = []
    URL.createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob)
      return 'blob:codes'
    })
    const revoke = vi.fn()
    URL.revokeObjectURL = revoke
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    const { user } = renderPage(<RecoveryCodesPanel codes={codes} />)
    await user.click(screen.getByRole('button', { name: 'Télécharger' }))
    expect(click).toHaveBeenCalledOnce()
    expect(await created[0]?.text()).toContain('BBBBB-22222')
    expect(revoke).toHaveBeenCalledWith('blob:codes')
    await user.click(screen.getByRole('button', { name: 'Imprimer' }))
    expect(print).toHaveBeenCalledOnce()
  })
})

describe('Étapes d’activation MFA', () => {
  const setup = {
    secret: 'JBSWY3DPEHPK3PXPJBSWY3DP',
    otpauth_uri: 'otpauth://totp/IOLTY:a?secret=JBSWY3DPEHPK3PXP',
  }

  it('affiche la clé groupée, la copie, et réinitialise le code refusé', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    const onConfirm = vi.fn(() => Promise.reject(new ApiError(400, 'invalid_code', 'Code incorrect.')))
    const { user } = renderPage(<MfaSetupSteps setup={setup} onConfirm={onConfirm} />)
    mockClipboard(writeText)
    expect(screen.getByLabelText('Clé secrète')).toHaveTextContent('JBSW Y3DP EHPK 3PXP JBSW Y3DP')
    await user.click(screen.getByRole('button', { name: 'Copier la clé' }))
    expect(writeText).toHaveBeenCalledWith(setup.secret)
    expect(await screen.findByText('Clé copiée.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Code à 6 chiffres'), '123456')
    expect(onConfirm).toHaveBeenCalledWith('123456')
    expect(await screen.findByText('Code incorrect.')).toBeInTheDocument()
    expect(screen.getByLabelText('Code à 6 chiffres')).toHaveValue('')
  })

  it('signale l’échec de copie de la clé', async () => {
    const { user } = renderPage(<MfaSetupSteps setup={setup} onConfirm={() => Promise.resolve()} />)
    mockClipboard(() => Promise.reject(new Error('refusé')))
    await user.click(screen.getByRole('button', { name: 'Copier la clé' }))
    expect(await screen.findByText('Copie impossible.')).toBeInTheDocument()
  })
})

describe('Défi MFA expiré ou code refusé', () => {
  const routes = [
    {
      element: <GuestOnly />,
      children: [
        { path: '/connexion', element: <LoginPage /> },
        { path: '/connexion/verification', element: <MfaVerifyPage /> },
        { path: '/connexion/recuperation', element: <RecoveryLoginPage /> },
      ],
    },
  ]

  async function reachChallenge(path: '/connexion/verification' | '/connexion/recuperation') {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json({
          status: 'mfa_required',
          challenge_token: 'defi',
          expires_at: '',
          methods: ['totp'],
        }),
      ),
    )
    const rendered = renderRoutes(routes, '/connexion')
    const { user, router } = rendered
    await user.type(screen.getByLabelText('Adresse email'), 'client@iolty.mg')
    await user.type(screen.getByLabelText('Mot de passe'), 'Construire-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    await screen.findByLabelText('Code à 6 chiffres')
    if (path === '/connexion/recuperation') await router.navigate(path)
    return rendered
  }

  const expired = () =>
    HttpResponse.json(
      { error: { code: 'challenge_expired', message: 'Vérification expirée.' } },
      { status: 401 },
    )
  const invalid = () =>
    HttpResponse.json({ error: { code: 'invalid_code', message: 'Code incorrect.' } }, { status: 400 })

  it('TOTP : code refusé puis défi expiré → retour à la connexion', async () => {
    let calls = 0
    server.use(http.post('/api/v1/auth/mfa/verify', () => (++calls === 1 ? invalid() : expired())))
    const { user, router } = await reachChallenge('/connexion/verification')
    await user.type(screen.getByLabelText('Code à 6 chiffres'), '000000')
    expect(await screen.findByText('Code incorrect.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Code à 6 chiffres'), '111111')
    await waitFor(() => expect(router.state.location.pathname).toBe('/connexion'))
  })

  it('code de récupération : refusé puis défi expiré → retour à la connexion', async () => {
    let calls = 0
    server.use(http.post('/api/v1/auth/mfa/recovery/verify', () => (++calls === 1 ? invalid() : expired())))
    const { user, router } = await reachChallenge('/connexion/recuperation')
    const field = await screen.findByLabelText('Code de récupération')
    await user.type(field, 'AAAAA-11111')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(await screen.findByText('Code incorrect.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/connexion'))
  })
})
