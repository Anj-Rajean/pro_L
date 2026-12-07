import { readFile } from 'node:fs/promises'

import { type Browser, expect, type Page, test } from '@playwright/test'

import {
  acceptTerms,
  fillLogin,
  loginAdmin,
  PASSWORD,
  readSecret,
  registerClient,
  typeOtp,
  uniqueEmail,
} from './support/fixtures'
import { linkFrom, waitForEmail } from './support/mailpit'

/** Date ISO (AAAA-MM-JJ) dans `days` jours. */
function inDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

/** L'administrateur invite un ingénieur ; renvoie sa page connectée (MFA activée). */
async function invitedEngineer(admin: Page, browser: Browser, lastName: string): Promise<Page> {
  await admin.goto('/admin/invitations')
  await admin.getByRole('button', { name: 'Inviter' }).click()
  const email = uniqueEmail('ing.metier')
  const dialog = admin.getByRole('dialog')
  await dialog.getByLabel('Prénom').fill('Tojo')
  await dialog.getByLabel('Nom', { exact: true }).fill(lastName)
  await dialog.getByLabel('Adresse email').fill(email)
  await dialog.getByLabel('Rôle').selectOption({ label: 'Ingénieur' })
  await admin.getByRole('button', { name: 'Envoyer l’invitation' }).click()
  await expect(admin.getByText(`Invitation envoyée à ${email}.`)).toBeVisible()

  const mail = await waitForEmail(email, /invit/i)
  const engineer = await (await browser.newContext()).newPage()
  await engineer.goto(linkFrom(mail.text, '/invitation'))
  await engineer.getByLabel('Choisissez un mot de passe').fill(PASSWORD)
  await engineer.getByLabel('Confirmation').fill(PASSWORD)
  await acceptTerms(engineer)
  await engineer.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(engineer.getByRole('heading', { name: 'Compte créé' })).toBeVisible()
  await fillLogin(engineer, email, PASSWORD)
  await typeOtp(engineer, await readSecret(engineer))
  await engineer.getByLabel('J’ai conservé mes codes en lieu sûr.').check()
  await engineer.getByRole('button', { name: 'Continuer' }).click()
  await expect(engineer).toHaveURL(/\/espace$/)
  return engineer
}

async function confirmDialog(page: Page, name: string) {
  await page.getByRole('dialog').getByRole('button', { name }).click()
}

test('simulation publique sans compte', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('main').getByRole('link', { name: 'Estimer mon projet' }).click()
  await expect(page).toHaveURL(/\/simulation$/)
  await page.getByLabel(/Surface habitable/).fill('5')
  await page.getByRole('button', { name: 'Estimer' }).click()
  await expect(page.getByText('9 m² au minimum.')).toBeVisible()
  await page.getByLabel(/Surface habitable/).fill('120')
  await page.getByRole('button', { name: 'Estimer' }).click()
  await expect(page.getByText(/Estimation indicative/)).toBeVisible()
  await expect(page.getByText(/\d[\d\s ]* Ar/).first()).toBeVisible()
})

test('parcours complet : simulation, demande, étude, devis, projet, réception, clôture', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000)
  const title = `Maison E2E ${Date.now()}`
  // Nom unique fait de lettres seulement (la validation refuse les chiffres).
  const engineerLastName = `Metier${Date.now()
    .toString(36)
    .replace(/\d/g, (d) => 'abcdefghij'[Number(d)] ?? '')}`

  // 1. Le client s'inscrit, simule et enregistre sa simulation.
  const client = page
  const clientEmail = uniqueEmail('client.metier')
  await registerClient(client, clientEmail)
  await fillLogin(client, clientEmail, PASSWORD)
  await expect(client).toHaveURL(/\/espace$/)
  await client.goto('/simulation')
  await client.getByLabel(/Surface habitable/).fill('110')
  await client.getByRole('button', { name: 'Estimer' }).click()
  await client.getByLabel(/Nom de la simulation/).fill(title)
  await client.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(client).toHaveURL(/\/simulations(#.*)?$/)

  // 2. Il en tire une demande de construction (formulaire pré-rempli).
  await client.getByRole('link', { name: 'Demander une étude' }).first().click()
  await expect(client.getByLabel('Titre')).toHaveValue(title)
  await client.getByLabel('Description').fill('Maison familiale de plain-pied, trois chambres.')
  await client.getByLabel('Adresse du terrain').fill('Lot II A 45 Ivato')
  await client.getByLabel('Ville').fill('Antananarivo')
  await client.getByLabel('Début des travaux souhaité').fill(inDays(30))
  await client.getByRole('button', { name: 'Soumettre la demande' }).click()
  await expect(client.getByRole('heading', { name: new RegExp(title) })).toBeVisible()
  const demandUrl = client.url()

  // 3. L'administrateur crée un ingénieur et lui affecte la demande (RG05).
  const admin = await (await browser.newContext()).newPage()
  await loginAdmin(admin)
  const engineer = await invitedEngineer(admin, browser, engineerLastName)
  await admin.goto(new URL(demandUrl).pathname)
  const select = admin.getByLabel('Ingénieur')
  const value = await select.locator('option', { hasText: engineerLastName }).getAttribute('value')
  await select.selectOption(value ?? '')
  await admin.getByRole('button', { name: 'Affecter' }).click()
  await expect(admin.getByText('Ingénieur affecté. Il est notifié par email.')).toBeVisible()

  // 4. L'ingénieur réalise l'étude puis la valide (RG06).
  await engineer.goto(new URL(demandUrl).pathname)
  await engineer.getByLabel('Date et heure de la visite').fill(`${inDays(5)}T09:30`)
  await engineer.getByRole('button', { name: 'Planifier la visite' }).click()
  await expect(engineer.getByText(/Rendez-vous le .* 09:30/)).toBeVisible()
  expect((await waitForEmail(clientEmail, /Visite technique prévue/)).text).toContain('à 09:30')
  await engineer.getByLabel('Date de visite').fill(inDays(0))
  await engineer.getByLabel('Type de sol').fill('Latérite compacte')
  await engineer.getByLabel('Observations').fill('Terrain plat, accès camion possible.')
  await engineer.getByRole('button', { name: 'Enregistrer le brouillon' }).click()
  await expect(engineer.getByText('Étude enregistrée.')).toBeVisible()
  await engineer.getByRole('button', { name: 'Valider : faisable' }).click()
  await confirmDialog(engineer, 'Valider l’étude')
  await expect(engineer.getByText('Projet faisable', { exact: true })).toBeVisible()

  // 5. Il établit le devis (montants calculés, RG08) et le transmet.
  await engineer.getByRole('button', { name: 'Établir le devis' }).click()
  await expect(engineer).toHaveURL(/\/devis\//)
  await engineer.getByRole('button', { name: 'Ajouter une ligne' }).click()
  const line = engineer.getByRole('listitem').filter({ hasText: 'Ligne 1' })
  await line.getByLabel('Désignation').fill('Maçonnerie de briques')
  await line.getByLabel('Quantité').fill('250')
  await line.getByLabel('Prix unitaire (Ar)').fill('65000')
  await expect(engineer.getByText(/Total : 16\s250\s000\sAr/)).toBeVisible()
  await engineer.getByRole('button', { name: 'Enregistrer le brouillon' }).click()
  await expect(engineer.getByText('Devis enregistré.')).toBeVisible()
  await engineer.getByRole('button', { name: 'Transmettre au client' }).click()
  await confirmDialog(engineer, 'Transmettre')
  await expect(engineer.getByText('En attente de réponse')).toBeVisible()

  // 6. Le client accepte (RG09) : le projet est créé (RG10).
  await client.goto('/devis')
  await client.getByRole('link', { name: /DEV-/ }).first().click()
  // Export PDF généré par le serveur (boky.docx).
  const downloading = client.waitForEvent('download')
  await client.getByRole('button', { name: 'Télécharger le PDF' }).click()
  const pdf = await downloading
  expect(pdf.suggestedFilename()).toMatch(/^DEV-\d{5}-V1\.pdf$/)
  expect((await readFile(await pdf.path())).subarray(0, 5).toString()).toBe('%PDF-')
  await client.getByRole('button', { name: 'Accepter le devis' }).click()
  await confirmDialog(client, 'Accepter le devis')
  await expect(client).toHaveURL(/\/projets\//)
  const projectPath = new URL(client.url()).pathname

  // 7. L'ingénieur examine une proposition de planning (RG15), la rejette et planifie lui-même.
  await engineer.goto(projectPath)
  await engineer.getByRole('button', { name: 'Proposer un planning' }).click()
  await expect(engineer.getByText('À valider')).toBeVisible()
  await engineer.getByRole('button', { name: 'Examiner' }).click()
  await engineer.getByRole('dialog').getByLabel('Note (facultatif)').fill('Planning fait à la main.')
  await confirmDialog(engineer, 'Rejeter')
  await expect(engineer.getByText('Rejetée', { exact: true })).toBeVisible()

  await engineer.getByRole('button', { name: 'Ajouter une étape' }).click()
  await engineer.getByRole('dialog').getByLabel('Nom de l’étape').fill('Gros œuvre')
  await confirmDialog(engineer, 'Enregistrer')
  await engineer.getByRole('button', { name: 'Tâche', exact: true }).click()
  await engineer.getByRole('dialog').getByLabel('Nom').fill('Fondations')
  await engineer.getByRole('dialog').getByLabel('Durée (jours ouvrés)').fill('3')
  await confirmDialog(engineer, 'Enregistrer')
  // Avant le démarrage, seule la consultation de l'historique est possible.
  await expect(engineer.getByRole('button', { name: 'Historique de Fondations' })).toBeVisible()

  await expect(engineer.getByText('3 jours ouvrés')).toBeVisible()
  await expect(engineer.getByRole('list', { name: 'Diagramme de Gantt' })).toContainText('Critique')

  // 8. Démarrage, avancement borné, achèvement.
  await engineer.getByRole('button', { name: 'Démarrer les travaux' }).click()
  await confirmDialog(engineer, 'Confirmer')
  await expect(engineer.getByText('Statut du projet mis à jour.')).toBeVisible()
  await engineer.getByRole('button', { name: 'Saisir l’avancement de Fondations' }).click()
  const progress = engineer.getByRole('dialog')
  await progress.getByLabel('En %').fill('100')
  await progress.getByLabel('Observation').fill('Fondations coulées et contrôlées.')
  await progress.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(engineer.getByText('Avancement enregistré.')).toBeVisible()
  await expect(engineer.getByRole('progressbar', { name: 'Avancement global du projet' })).toHaveAttribute(
    'aria-valuenow',
    '100',
  )
  await engineer.getByRole('button', { name: 'Déclarer les travaux achevés' }).click()
  await confirmDialog(engineer, 'Confirmer')
  await expect(engineer.getByText('Travaux achevés', { exact: true }).first()).toBeVisible()
  await expect(engineer.getByRole('button', { name: 'Clôturer le projet' })).toHaveCount(0)

  // Un oubli : le chantier est rouvert, puis déclaré achevé de nouveau.
  await expect(engineer.getByRole('button', { name: 'Ajouter une étape' })).toHaveCount(0)
  await engineer.getByRole('button', { name: 'Rouvrir les travaux' }).click()
  await confirmDialog(engineer, 'Confirmer')
  await expect(engineer.getByRole('button', { name: 'Ajouter une étape' })).toBeVisible()
  await engineer.getByRole('button', { name: 'Déclarer les travaux achevés' }).click()
  await confirmDialog(engineer, 'Confirmer')
  await expect(engineer.getByRole('button', { name: 'Rouvrir les travaux' })).toBeVisible()

  // 9. Réception par le client (RG17), puis clôture par l'ingénieur.
  await client.goto(projectPath)
  await expect(client.getByRole('button', { name: 'Ajouter une étape' })).toHaveCount(0)
  await client.getByRole('button', { name: 'Valider la réception' }).click()
  await confirmDialog(client, 'Valider la réception')
  await expect(client.getByText(/Réception validée le/)).toBeVisible()

  await engineer.reload()
  await engineer.getByRole('button', { name: 'Clôturer le projet' }).click()
  await confirmDialog(engineer, 'Clôturer')
  await expect(engineer.getByText(/Projet clôturé le/)).toBeVisible()

  // 10. Le client a reçu l'email de clôture.
  const closing = await waitForEmail(clientEmail, /Projet clôturé/)
  expect(closing.text).toMatch(/PRJ-\d{5} est clôturé/)
})
