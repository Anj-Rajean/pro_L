import { expect, test } from '@playwright/test'

import { fillLogin, logout, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'
import { linkFrom, waitForEmail } from './support/mailpit'

test.describe('Parcours client', () => {
  test('inscription, vérification email, connexion, profil, déconnexion', async ({ page }) => {
    const email = uniqueEmail('client')
    await registerClient(page, email)
    const message = await waitForEmail(email, /Confirmez/i)
    const verification = linkFrom(message.text, '/verifier-email')
    expect(message.html.includes(verification)).toBe(true)
    expect(message.html.includes('Confirmer mon adresse')).toBe(true)

    await fillLogin(page, email, PASSWORD)
    await expect(page).toHaveURL(/\/espace$/)
    await expect(page.getByRole('heading', { name: 'Bonjour, Voahangy' })).toBeVisible()

    // Session restaurée après rechargement (cookie HttpOnly), sans stockage local du jeton.
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Bonjour, Voahangy' })).toBeVisible()
    const stored = await page.evaluate(() =>
      [localStorage, sessionStorage]
        .flatMap((store) =>
          Array.from(
            { length: store.length },
            (_, i) => `${store.key(i) ?? ''}=${store.getItem(store.key(i) ?? '') ?? ''}`,
          ),
        )
        .join('\n'),
    )
    expect(stored).not.toMatch(/eyJ|token/i)

    await page.goto('/compte/informations')
    await page.getByLabel('Téléphone').fill('034 12 345 67')
    await page.getByLabel('Ville').fill('Antsirabe')
    await page.getByLabel('Région').selectOption('Vakinankaratra')
    await page.getByLabel('Code postal').fill('110')
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByText('Informations enregistrées.')).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('Téléphone')).toHaveValue('+261341234567')

    // Photo de profil : envoi réel, ré-encodée par le serveur puis servie depuis /media.
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAALUlEQVR4nGNUTX7NQEvARFPTRy0YtWDUglELRi0YtWDUglELRi0YtWDUAioCAB/xAbN+QqEHAAAAAElFTkSuQmCC',
      'base64',
    )
    await page
      .getByLabel('Choisir une photo de profil')
      .setInputFiles({ name: 'moi.png', mimeType: 'image/png', buffer: png })
    await expect(page.getByText('Photo mise à jour.')).toBeVisible()
    const avatar = page.getByRole('img', { name: 'Voahangy Randria' }).first()
    await expect(avatar).toHaveAttribute('src', /^\/api\/v1\/media\/avatars\//)
    expect(await avatar.evaluate((img: { naturalWidth: number }) => img.naturalWidth)).toBeGreaterThan(0)
    // Un fichier qui n'est pas une image est refusé par le serveur, même déguisé en PNG.
    await page
      .getByLabel('Choisir une photo de profil')
      .setInputFiles({ name: 'faux.png', mimeType: 'image/png', buffer: Buffer.from('<?php echo 1; ?>') })
    await expect(page.getByRole('alert').filter({ hasText: /image/i })).toBeVisible()

    await logout(page)
    await expect(page).toHaveURL(/\/connexion$/)
    await page.goto('/compte')
    await expect(page).toHaveURL(/\/connexion$/)
  })

  test('validation des saisies avant envoi', async ({ page }) => {
    await page.goto('/inscription')
    await page.getByLabel('Adresse email').fill('pas-une-adresse')
    await page.getByLabel('Mot de passe', { exact: true }).fill('court')
    await page.getByRole('button', { name: 'Créer mon compte' }).click()
    await expect(page.getByText('Adresse email invalide.')).toBeVisible()
    await expect(page.getByText('Au moins 12 caractères.')).toBeVisible()
    // La case des conditions dépend d'une version publiée : voir legal.spec.ts.
    await expect(page).toHaveURL(/\/inscription$/)
  })

  test('identifiants invalides : message générique', async ({ page }) => {
    await fillLogin(page, uniqueEmail('inconnu'), 'Mauvais-Mot-2026')
    await expect(page.getByRole('alert')).toContainText(/incorrect/i)
  })

  test('mot de passe oublié puis réinitialisation', async ({ page }) => {
    const email = uniqueEmail('oubli')
    await registerClient(page, email)
    await page.goto('/mot-de-passe-oublie')
    await page.getByLabel('Adresse email').fill(email)
    await page.getByRole('button', { name: 'Envoyer le lien' }).click()
    await expect(page.getByText('Demande enregistrée')).toBeVisible()

    const mail = await waitForEmail(email, /mot de passe/i)
    await page.goto(linkFrom(mail.text, '/reinitialiser'))
    // Le jeton est retiré de la barre d'adresse dès l'arrivée sur la page.
    await expect(page).toHaveURL(/\/reinitialiser$/)
    const next = 'Nouvelle-Toiture-2027'
    await page.getByLabel('Nouveau mot de passe').fill(next)
    await page.getByLabel('Confirmation').fill(next)
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByRole('heading', { name: 'Mot de passe modifié' })).toBeVisible()

    await fillLogin(page, email, PASSWORD)
    await expect(page.getByRole('alert')).toBeVisible()
    await fillLogin(page, email, next)
    await expect(page).toHaveURL(/\/espace$/)
  })

  test('un client ne peut pas ouvrir l’administration', async ({ page }) => {
    const email = uniqueEmail('curieux')
    await registerClient(page, email)
    await fillLogin(page, email, PASSWORD)
    await expect(page).toHaveURL(/\/espace$/)
    await page.goto('/admin/utilisateurs')
    await expect(page.getByRole('heading', { name: 'Accès refusé' })).toBeVisible()
    // L'API refuse également, indépendamment de l'interface.
    const status = await page.evaluate(async () => (await fetch('/api/v1/admin/users')).status)
    expect(status).toBe(401)
  })
})
