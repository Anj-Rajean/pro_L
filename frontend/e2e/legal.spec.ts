import { submitDemandStepper } from './support/engineer'
import { type Browser, expect, type Page, test } from '@playwright/test'

import { fillLogin, loginAdmin, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'
import { waitForEmail } from './support/mailpit'

/**
 * Ces scénarios PUBLIENT des documents juridiques. Ils ne tournent donc que sur une pile jetable,
 * avec E2E_LEGAL=1 : jamais sur la base de développement, où la publication revient au responsable.
 */
test.skip(process.env.E2E_LEGAL !== '1', 'Publie des documents : pile isolée et E2E_LEGAL=1 requis.')
test.describe.configure({ mode: 'serial' })

const SHOTS = process.env.E2E_SCREENSHOTS
const API = '/api/v1'
const client = { email: '' }

interface Summary {
  id: string
  version: string
  content_hash: string
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cgu-${name}.png` })
}

const updateDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Mise à jour des conditions d’utilisation' })

/** Crée puis publie une version par l'interface ; renvoie son numéro. */
async function publish(
  admin: Page,
  title: string,
  options: { summary?: string; requires: boolean; content?: string; shots?: boolean },
): Promise<string> {
  await admin.goto('/admin/documents-juridiques')
  await admin.getByRole('button', { name: `Nouvelle version de ${title}` }).click()
  const version = await admin.getByLabel('Numéro de version').inputValue()
  await admin.getByRole('button', { name: 'Créer le brouillon' }).click()
  await expect(admin.getByRole('heading', { level: 1 })).toContainText(`version ${version}`)
  if (options.content) await admin.getByLabel('Texte du document').fill(options.content)
  await admin.getByLabel('Résumé des modifications').fill(options.summary ?? 'Version d’essai.')
  await admin.getByLabel(/Demander l’accord des utilisateurs/).setChecked(options.requires)
  if (options.shots) await shot(admin, 'admin-edition')
  await admin.getByRole('button', { name: 'Enregistrer le brouillon' }).click()
  await expect(admin.getByText('Brouillon enregistré.')).toBeVisible()
  await admin.getByRole('button', { name: 'Publier…' }).click()
  const dialog = admin.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Publier' })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /relu et validé juridiquement/ }).check()
  if (options.shots) await shot(admin, 'admin-publication')
  await dialog.getByRole('button', { name: 'Publier' }).click()
  await expect(admin.getByText('En vigueur', { exact: true })).toBeVisible()
  return version
}

async function acceptUpdate(page: Page) {
  await updateDialog(page).getByRole('button', { name: 'Accepter et continuer' }).click()
  await expect(updateDialog(page)).toBeHidden()
}

async function fillDemand(page: Page) {
  await page.getByLabel('Titre').fill('Maison conditions')
  await page.getByLabel(/Surface habitable/).fill('90')
  await page.getByLabel('Description').fill('Maison familiale de plain-pied, trois chambres.')
  await page.getByLabel('Adresse du terrain').fill('Lot II A 45 Ivato')
  await page.getByLabel('Ville').selectOption('Antananarivo')
  await submitDemandStepper(page)
}

async function asAdmin<T>(browser: Browser, run: (page: Page) => Promise<T>): Promise<T> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await loginAdmin(page)
  try {
    return await run(page)
  } finally {
    await context.close()
  }
}

test('préparation : le responsable publie les premières versions', async ({ browser }) => {
  await asAdmin(browser, async (admin) => {
    await publish(admin, "Conditions générales d'utilisation", { requires: true })
    await acceptUpdate(admin)
    await publish(admin, 'Politique de confidentialité', {
      requires: false,
      content: '## 1. Essai\n\nTexte utilisé uniquement par les tests automatiques.',
    })
    await admin.goto('/admin/documents-juridiques')
    await expect(admin.getByText(/Comptes à jour : \d+ sur \d+/)).toBeVisible()
    await shot(admin, 'admin-liste')
  })
})

test('1. un visiteur consulte les conditions', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('contentinfo').getByRole('link', { name: 'Conditions d’utilisation' }).click()
  await expect(page).toHaveURL(/\/legal\/terms$/)
  await expect(page.getByRole('heading', { level: 2, name: /^Article \d+/ })).toHaveCount(24)
  // Venu du bas de l'accueil, le document s'ouvre par son titre.
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
  await shot(page, 'publique')
  const contents = page.getByRole('navigation', { name: 'Sommaire', exact: true })
  const link = contents.getByRole('link', { name: /^Article 12 / })
  await link.click()
  await expect(page).toHaveURL(/#article-12$/)
  await expect(page.getByRole('heading', { name: /^Article 12 / })).toBeInViewport()
  await expect(link).toHaveAttribute('aria-current', 'location')
  await page.getByRole('heading', { name: /^Article 22 / }).evaluate((el) => {
    ;(el as unknown as { scrollIntoView: () => void }).scrollIntoView()
  })
  await expect(contents.getByRole('link', { name: /^Article 22 / })).toBeInViewport()
  const downloading = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Télécharger en PDF' }).click()
  expect((await downloading).suggestedFilename()).toMatch(/^iolty-terms-[\d.]+\.pdf$/)
})

test('2. inscription refusée sans acceptation', async ({ page, request }) => {
  await page.goto('/inscription')
  const box = page.getByRole('checkbox', { name: /J’ai lu et j’accepte/ })
  await expect(box).not.toBeChecked()
  await page.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(page.getByText('Vous devez accepter les conditions d’utilisation.')).toBeVisible()
  await shot(page, 'inscription')
  // Le serveur refuse aussi, sans passer par l'interface.
  const response = await request.post(`${API}/auth/register`, {
    data: {
      email: uniqueEmail('sans.cgu'),
      first_name: 'Sans',
      last_name: 'Accord',
      password: PASSWORD,
      password_confirm: PASSWORD,
      accept_terms: true,
    },
  })
  expect(response.status()).toBe(422)
})

test('3. acceptation, création du compte et historique', async ({ page }) => {
  client.email = uniqueEmail('cgu')
  await registerClient(page, client.email)
  await fillLogin(page, client.email, PASSWORD)
  await expect(page).toHaveURL(/\/espace$/)
  await expect(updateDialog(page)).toBeHidden()
  await page.goto('/compte/informations-legales')
  await expect(page.getByText(/À l’inscription/)).toBeVisible()
  await shot(page, 'parametres')
})

test('4 et 5. version substantielle publiée, puis acceptée à la reconnexion', async ({ page, browser }) => {
  const version = await asAdmin(browser, async (admin) => {
    const published = await publish(admin, "Conditions générales d'utilisation", {
      requires: true,
      summary: 'Précisions sur le **suivi des chantiers**.',
      shots: true,
    })
    await acceptUpdate(admin)
    return published
  })
  const mail = await waitForEmail(client.email, new RegExp(`version ${version.replace('.', '\\.')}$`))
  expect(mail.text).toContain(`/legal/terms/versions/${version}`)
  await fillLogin(page, client.email, PASSWORD)
  const dialog = updateDialog(page)
  await expect(dialog).toContainText(`Version ${version}`)
  await expect(dialog).toContainText('suivi des chantiers')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await shot(page, 'mise-a-jour')
  await acceptUpdate(page)
  await page.goto('/compte/informations-legales')
  await expect(page.getByRole('link', { name: /utilisation, version/ })).toHaveCount(2)
})

test('6. refus : actions bloquées, données et droits conservés', async ({ page, browser }) => {
  await asAdmin(browser, async (admin) => {
    await publish(admin, "Conditions générales d'utilisation", { requires: true })
    await acceptUpdate(admin)
  })
  await fillLogin(page, client.email, PASSWORD)
  await updateDialog(page).getByRole('button', { name: 'Refuser et se déconnecter' }).click()
  await page
    .getByRole('dialog', { name: 'Se déconnecter ?' })
    .getByRole('button', { name: 'Se déconnecter' })
    .click()
  await expect(page).toHaveURL(/\/connexion$/)

  // Le compte existe toujours : consultation, export et historique restent possibles.
  await fillLogin(page, client.email, PASSWORD)
  await updateDialog(page).getByRole('button', { name: 'Continuer en consultation seule' }).click()
  await expect(page.getByText('Consultation seule')).toBeVisible()
  await shot(page, 'consultation-seule')
  const refused = page.waitForResponse(
    (r) => r.url().endsWith(`${API}/demands`) && r.request().method() === 'POST',
  )
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Demandes' })
    .click()
  await page.getByRole('link', { name: 'Nouvelle demande' }).first().click()
  await fillDemand(page)
  expect((await refused).status()).toBe(403)
  await expect(page.getByText(/Acceptez les nouvelles conditions d'utilisation/)).toBeVisible()

  await page.goto('/compte/donnees')
  await updateDialog(page).getByRole('button', { name: 'Continuer en consultation seule' }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger mes données' }).click()
  await downloading
})

test('7 et 8. usage pour l’IA refusé par défaut, accordé puis retiré', async ({ page }) => {
  await fillLogin(page, client.email, PASSWORD)
  await acceptUpdate(page)
  await page.goto('/compte/informations-legales')
  const toggle = page.getByRole('switch', { name: 'Améliorer les modèles d’estimation' })
  await expect(toggle).not.toBeChecked()
  // Sans cet accord, l'application fonctionne normalement.
  await page.goto('/demandes/nouvelle')
  await fillDemand(page)
  await expect(page).toHaveURL(/\/demandes\/[0-9a-f-]{36}$/)
  await page.goto('/compte/informations-legales')
  await toggle.click()
  await expect(toggle).toBeChecked()
  await page.reload()
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await page.getByText('Historique de mes choix').click()
  await expect(page.getByText(/Accord retiré le/)).toBeVisible()
  await expect(page.getByText(/Accord donné le/)).toBeVisible()
})

test('9. un client ne peut pas modifier les conditions par l’API', async ({ request }) => {
  const login = await request.post(`${API}/auth/login`, {
    data: { email: client.email, password: PASSWORD },
  })
  const { access_token } = (await login.json()) as { access_token: string }
  const headers = { Authorization: `Bearer ${access_token}` }
  const before = (await (await request.get(`${API}/legal/documents/terms/current`)).json()) as Summary
  const url = `${API}/admin/legal/versions/${before.id}`
  for (const response of [
    await request.get(`${API}/admin/legal/documents`, { headers }),
    await request.patch(url, { headers, data: { content: 'pirate' } }),
    await request.post(`${url}/publish`, {
      headers,
      data: { legal_review_confirmed: true, content_hash: before.content_hash },
    }),
    await request.post(`${url}/archive`, { headers }),
  ])
    expect(response.status()).toBe(403)
  expect((await request.patch(url, { data: { content: 'pirate' } })).status()).toBe(401)
  const after = (await (await request.get(`${API}/legal/documents/terms/current`)).json()) as Summary
  expect(after).toEqual(before)
})

test('10. mobile, tablette et ordinateur', async ({ page }) => {
  for (const [name, width] of [
    ['mobile', 390],
    ['tablette', 768],
    ['ordinateur', 1440],
  ] as const) {
    await page.setViewportSize({ width, height: 900 })
    for (const path of ['/legal/terms', '/legal/notice', '/contact', '/inscription']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
      const overflow = await page.evaluate<number>(
        'document.documentElement.scrollWidth - document.documentElement.clientWidth',
      )
      expect(overflow, `${path} à ${width} px`).toBeLessThanOrEqual(0)
    }
    await page.goto('/legal/terms')
    await expect(page.getByRole('heading', { name: /^Article 1 / })).toBeVisible()
    await shot(page, name)
    if (width < 1024) {
      await page.getByText('Sommaire', { exact: true }).click()
      await page
        .getByRole('navigation', { name: 'Sommaire du document' })
        .getByRole('link', { name: /^Article 20 / })
        .click()
    } else {
      await page
        .getByRole('navigation', { name: 'Sommaire', exact: true })
        .getByRole('link', { name: /^Article 20 / })
        .click()
    }
    await expect(page.getByRole('heading', { name: /^Article 20 / })).toBeInViewport()
  }
})
