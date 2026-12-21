import { expect, test } from '@playwright/test'

import {
  acceptTerms,
  fillLogin,
  loginAdmin,
  logout,
  PASSWORD,
  readSecret,
  registerClient,
  typeOtp,
  uniqueEmail,
} from './support/fixtures'
import { linkFrom, waitForEmail } from './support/mailpit'

test.describe.serial('Administration et MFA', () => {
  test('client : activation MFA facultative puis connexion avec code', async ({ page }) => {
    const email = uniqueEmail('mfa')
    await registerClient(page, email)
    await fillLogin(page, email, PASSWORD)
    await expect(page).toHaveURL(/\/espace$/)
    await page.goto('/compte/securite')
    await page.getByRole('button', { name: 'Activer' }).click()
    await page.getByRole('dialog').getByLabel('Mot de passe', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Continuer' }).click()
    const secret = await readSecret(page)
    await typeOtp(page, secret)
    await expect(page.getByRole('heading', { name: 'Vos codes de récupération' })).toBeVisible()
    const codes = await page
      .getByRole('list', { name: 'Codes de récupération' })
      .getByRole('listitem')
      .allTextContents()
    expect(codes).toHaveLength(10)
    await page.getByLabel('J’ai conservé mes codes en lieu sûr.').check()
    await page.getByRole('button', { name: 'Terminé' }).click()
    await expect(page.getByText('Activée', { exact: true })).toBeVisible()

    await logout(page)
    await fillLogin(page, email, PASSWORD)
    await expect(page.getByRole('heading', { name: 'Vérification en deux étapes' })).toBeVisible()
    await page.getByLabel('Code à 6 chiffres').fill('000000')
    await expect(page.getByRole('alert').first()).toBeVisible()
    await typeOtp(page, secret)
    await expect(page).toHaveURL(/\/espace$/)

    // Code de récupération (usage unique)
    await logout(page)
    await fillLogin(page, email, PASSWORD)
    await page.getByRole('link', { name: 'Utiliser un code de récupération' }).click()
    await page.getByLabel('Code de récupération').fill(codes[0] ?? '')
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/espace$/)
  })

  test('admin : enrôlement MFA obligatoire et tableau de bord', async ({ page }) => {
    await loginAdmin(page)
    await expect(page.getByRole('heading', { name: 'Tableau de bord' })).toBeVisible()
    await expect(page.getByText('Utilisateurs').first()).toBeVisible()
  })

  test('admin invite un ingénieur, qui active son compte puis la MFA', async ({ page, browser }) => {
    await loginAdmin(page)
    await page.goto('/admin/invitations')
    await page.getByRole('button', { name: 'Inviter' }).click()
    const email = uniqueEmail('ingenieur')
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Prénom').fill('Faly')
    await dialog.getByLabel('Nom', { exact: true }).fill('Andrianina')
    await dialog.getByLabel('Adresse email').fill(email)
    await dialog.getByLabel('Rôle').selectOption({ label: 'Ingénieur' })
    await page.getByRole('button', { name: 'Envoyer l’invitation' }).click()
    await expect(page.getByText(`Invitation envoyée à ${email}.`)).toBeVisible()
    await expect(page.getByRole('cell', { name: `Faly Andrianina ${email}` })).toBeVisible()

    const mail = await waitForEmail(email, /invit/i)
    const context = await browser.newContext()
    const engineer = await context.newPage()
    await engineer.goto(linkFrom(mail.text, '/invitation'))
    await expect(engineer.getByRole('heading', { name: 'Bienvenue, Faly' })).toBeVisible()
    await engineer.getByLabel('Choisissez un mot de passe').fill(PASSWORD)
    await engineer.getByLabel('Confirmation').fill(PASSWORD)
    await acceptTerms(engineer)
    await engineer.getByRole('button', { name: 'Créer mon compte' }).click()
    await expect(engineer.getByRole('heading', { name: 'Compte créé' })).toBeVisible()

    await fillLogin(engineer, email, PASSWORD)
    await expect(engineer.getByRole('heading', { name: 'Activez la double authentification' })).toBeVisible()
    await typeOtp(engineer, await readSecret(engineer))
    await engineer.getByLabel('J’ai conservé mes codes en lieu sûr.').check()
    await engineer.getByRole('button', { name: 'Continuer' }).click()
    await expect(engineer).toHaveURL(/\/espace$/)

    await engineer.goto('/compte/profil-professionnel')
    await engineer.getByLabel('Statut').selectOption('busy')
    await engineer.getByLabel('Années d’expérience').fill('8')
    await engineer.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(engineer.getByText('Profil professionnel enregistré.')).toBeVisible()
    await context.close()

    // L'admin retrouve l'ingénieur, le suspend : sa session est coupée.
    await page.goto('/admin/utilisateurs')
    await page.getByRole('searchbox', { name: 'Rechercher' }).fill(email)
    // La recherche est temporisée : attendre que la liste ne contienne plus que cet ingénieur.
    await expect(page.getByRole('link', { name: 'Faly Andrianina' })).toHaveCount(1)
    await page.getByRole('link', { name: 'Faly Andrianina' }).click()
    await expect(page.getByText('Occupé')).toBeVisible()
    await page.getByRole('button', { name: 'Actions sur le compte' }).click()
    await page.getByRole('menuitem', { name: 'Suspendre' }).click()
    await page.getByRole('dialog').getByLabel('Motif').fill('Vérification de diplôme en cours')
    await page.getByRole('dialog').getByRole('button', { name: 'Suspendre' }).click()
    await expect(page.getByText('Compte suspendu.')).toBeVisible()
    await expect(page.getByText('Suspendu', { exact: true })).toBeVisible()
  })

  test('ingénieur inscrit directement : accès limité puis validation administrative', async ({
    page,
    browser,
  }) => {
    const email = uniqueEmail('ingenieur-public')
    await page.goto('/inscription')
    await page.getByRole('radio', { name: 'Ingénieur' }).check()
    await page.getByLabel('Prénom').fill('Hery')
    await page.getByLabel('Nom', { exact: true }).fill('Rabe')
    await page.getByLabel('Adresse email').fill(email)
    await page.getByLabel('Téléphone').fill('034 12 345 67')
    await page.getByLabel('Qualification ou diplôme').fill('Ingénieur génie civil')
    await page.getByLabel('Spécialité').fill('Structure')
    await page.getByLabel('Années d’expérience').fill('4')
    await page.getByLabel('Région d’intervention').selectOption('Analamanga')
    await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD)
    await page.getByLabel('Confirmation du mot de passe').fill(PASSWORD)
    await acceptTerms(page)
    await page.getByRole('button', { name: 'Créer mon compte' }).click()
    await expect(page.getByRole('heading', { name: 'Vérifiez votre boîte de réception' })).toBeVisible()
    const mail = await waitForEmail(email, /Confirmez/i)
    await page.goto(linkFrom(mail.text, '/verifier-email'))
    await expect(page.getByRole('heading', { name: 'Adresse confirmée' })).toBeVisible()
    await fillLogin(page, email, PASSWORD)
    await expect(page.getByRole('heading', { name: 'Activez la double authentification' })).toBeVisible()
    await typeOtp(page, await readSecret(page))
    await page.getByLabel('J’ai conservé mes codes en lieu sûr.').check()
    await page.getByRole('button', { name: 'Continuer' }).click()
    await expect(page.getByText('Vérification professionnelle en cours')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Devis' })).toHaveCount(0)

    const adminContext = await browser.newContext()
    const admin = await adminContext.newPage()
    await loginAdmin(admin)
    await admin.goto('/admin/verifications-ingenieurs')
    await admin.getByRole('link', { name: new RegExp(email) }).click()
    await admin.getByRole('button', { name: 'Valider les qualifications' }).click()
    await page.reload()
    await expect(page.getByRole('link', { name: /Devis/ })).toBeVisible()
    await adminContext.close()
  })

  test('admin : journal d’audit et matrice des permissions', async ({ page }) => {
    await loginAdmin(page)
    await page.goto('/admin/audit')
    await page.getByLabel('Action').selectOption({ label: 'Compte suspendu' })
    await expect(page.getByRole('button', { name: 'Compte suspendu' }).first()).toBeVisible()

    await page.goto('/admin/permissions')
    const roleSelect = page.getByLabel('Rôle', { exact: true })
    const adminValue = await roleSelect
      .locator('option', { hasText: /^Administrateur/ })
      .getAttribute('value')
    await roleSelect.selectOption(adminValue ?? '')
    await expect(page.getByLabel('Permission verrouillée').first()).toBeVisible()
  })
})
