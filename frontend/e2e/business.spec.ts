import { readFile } from 'node:fs/promises'

import { expect, test } from '@playwright/test'

import { confirmDialog, inDays, invitedEngineer, submitDemandStepper } from './support/engineer'
import { fillLogin, loginAdmin, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'
import { waitForEmail } from './support/mailpit'
import { elapsedVisitForTest } from './support/visit'

test('simulation publique sans compte', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('main').getByRole('link', { name: 'Simuler mon projet' }).first().click()
  await expect(page).toHaveURL(/\/simulation$/)
  await page.getByLabel(/Surface habitable/).fill('5')
  await page.getByRole('button', { name: 'Estimer' }).click()
  await expect(page.getByText('Le modèle accepte de 40 à 500.')).toBeVisible()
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
  await client.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(client).toHaveURL(/\/simulations(#.*)?$/)

  // 2. Il en tire une demande de construction (formulaire pré-rempli).
  await client.getByRole('link', { name: 'Créer une demande' }).first().click()
  await expect(client.getByLabel('Titre')).toHaveValue(title)
  await client.getByLabel('Description').fill('Maison familiale de plain-pied, trois chambres.')
  await client.getByLabel('Adresse du terrain').fill('Lot II A 45 Ivato')
  await client.getByLabel('Ville').fill('Antananarivo')
  await client.getByLabel('Début des travaux souhaité').fill(inDays(30))
  await submitDemandStepper(client)
  await expect(client.getByRole('heading', { name: new RegExp(title) })).toBeVisible()
  const demandUrl = client.url()

  // 3. L'administrateur crée un ingénieur et lui affecte la demande (RG05).
  const admin = await (await browser.newContext()).newPage()
  await loginAdmin(admin)
  const engineer = await invitedEngineer(admin, browser, engineerLastName)
  await admin.goto(new URL(demandUrl).pathname)
  // L’administration propose ; le client choisit et l’ingénieur confirme.
  await client.reload()
  await client.getByLabel('Rechercher un ingénieur').fill(engineerLastName)
  await client.getByRole('button', { name: 'Inviter cet ingénieur' }).click()
  await expect(
    client.getByText('Une invitation attend la réponse de l’ingénieur.', { exact: false }),
  ).toBeVisible()
  await engineer.goto('/opportunites')
  await engineer.getByRole('button', { name: 'Accepter la prise en charge' }).click()
  await expect(engineer.getByRole('link', { name: 'Consulter le dossier' })).toBeVisible()

  // 4. L'ingénieur réalise l'étude puis la valide (RG06).
  await engineer.goto(new URL(demandUrl).pathname)
  await engineer.getByRole('link', { name: 'Visite', exact: true }).click()
  await engineer
    .getByRole('button', { name: /^\d{2}:\d{2}–\d{2}:\d{2}$/ })
    .first()
    .click()
  await engineer.getByRole('dialog').getByRole('button', { name: 'Confirmer le créneau' }).click()
  await expect(engineer.getByText('Visite programmée', { exact: true })).toBeVisible()
  expect((await waitForEmail(clientEmail, /Visite technique prévue/)).text).toContain('à ')
  await expect(engineer.getByRole('link', { name: 'Étude', exact: true })).toHaveCount(0)
  elapsedVisitForTest(new URL(demandUrl).pathname.split('/').pop() ?? '')
  await engineer.reload()
  await engineer.getByRole('link', { name: 'Étude', exact: true }).click()
  await expect(engineer.getByLabel('Date de visite', { exact: true })).toHaveCount(0)
  await engineer.getByLabel('Type de sol').fill('Latérite compacte')
  await engineer.getByLabel('Observations').fill('Terrain plat, accès camion possible.')
  await engineer.getByRole('button', { name: 'Enregistrer le brouillon' }).click()
  await expect(engineer.getByText('Étude enregistrée.')).toBeVisible()
  await engineer.getByRole('button', { name: 'Valider : faisable' }).click()
  await confirmDialog(engineer, 'Valider l’étude')
  await expect(engineer.getByText('Projet faisable', { exact: true })).toBeVisible()

  // 5. Il établit le devis (montants calculés, RG08) et le transmet.
  await engineer.getByRole('link', { name: 'Devis', exact: true }).last().click()
  await engineer.getByRole('button', { name: 'Établir le devis' }).click()
  await expect(engineer).toHaveURL(/\/devis\//)
  await engineer.getByRole('button', { name: 'Ajouter une ligne' }).click()
  const line = engineer.getByRole('listitem').filter({ hasText: 'Ligne 1' })
  await line.getByLabel('Désignation').fill('Maçonnerie de briques')
  await line.getByLabel('Quantité').fill('250')
  await line.getByLabel('Prix unitaire (Ar)').fill('65000')
  await expect(engineer.getByText(/Total : 16\s250\s000\sAr/)).toBeVisible()
  await engineer.getByRole('button', { name: 'Conditions', exact: true }).click()
  await engineer.getByLabel('TVA (%)', { exact: true }).fill('17.5')
  await engineer.getByLabel('Remise (%)', { exact: true }).fill('10')
  await engineer.getByLabel('Acompte demandé (%)', { exact: true }).fill('30')
  await engineer.getByRole('button', { name: 'Aperçu', exact: true }).click()
  await expect(engineer.getByText('Total : 17 184 375 Ar', { exact: true })).toBeVisible()
  await engineer.getByRole('button', { name: 'Enregistrer le brouillon' }).click()
  await expect(engineer.getByText('Devis enregistré.')).toBeVisible()
  await engineer.getByRole('button', { name: 'Transmettre au client' }).click()
  await confirmDialog(engineer, 'Transmettre')
  await expect(engineer.getByText('En attente de réponse')).toBeVisible()

  // 6. Le client accepte (RG09) : le projet est créé (RG10).
  await client.goto('/devis')
  await client.getByRole('link', { name: 'Examiner le devis' }).click()
  // Export PDF généré par le serveur (boky.docx).
  const downloading = client.waitForEvent('download')
  await client.getByRole('button', { name: 'Télécharger le PDF' }).click()
  const pdf = await downloading
  expect(pdf.suggestedFilename()).toMatch(/^DEV-\d{5}-V1\.pdf$/)
  expect((await readFile(await pdf.path())).subarray(0, 5).toString()).toBe('%PDF-')
  await client.getByRole('button', { name: 'Accepter le devis' }).click()
  await client.getByLabel(/J’ai lu ce devis/).check()
  await confirmDialog(client, 'Accepter le devis')
  await expect(client).toHaveURL(/\/projets\//)
  const projectPath = new URL(client.url()).pathname
  // La navigation mobile conserve les mêmes rubriques et les liens directs.
  await client.setViewportSize({ width: 375, height: 812 })
  await client.getByLabel('Rubrique du projet').selectOption('budget')
  await expect(client).toHaveURL(/\/budget$/)
  expect(await client.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
    true,
  )
  await client.getByLabel('Rubrique du projet').selectOption('documents')
  await expect(client).toHaveURL(/\/documents$/)
  await client.setViewportSize({ width: 1440, height: 1000 })

  // 7. L'ingénieur examine une proposition de planning (RG15), la rejette et planifie lui-même.
  await engineer.goto(`${projectPath}/planning`)
  await engineer.getByRole('button', { name: 'Proposer un planning' }).click()
  await engineer.getByRole('dialog').getByRole('button', { name: 'Générer le planning' }).click()
  await expect(engineer.getByText('À valider')).toBeVisible()
  await engineer.getByRole('button', { name: 'Examiner' }).click()
  await engineer.getByRole('dialog').getByLabel('Note (facultatif)').fill('Planning fait à la main.')
  await confirmDialog(engineer, 'Rejeter')
  await expect(engineer.getByText('Rejetée', { exact: true })).toBeVisible()

  // Tâches, chemin critique et matériaux : dans leurs propres onglets.
  await engineer.getByRole('link', { name: 'Tableau', exact: true }).click()
  await engineer.getByRole('button', { name: 'Nouvelle étape' }).click()
  await engineer.getByRole('dialog').getByLabel('Nom de l’étape').fill('Lot de fondations')
  await confirmDialog(engineer, 'Enregistrer')
  await expect(engineer.getByRole('button', { name: 'Nouvelle tâche' })).toHaveCount(0)
  await engineer.getByRole('button', { name: 'Ajouter une tâche à Lot de fondations' }).click()
  await expect(engineer.getByRole('dialog').getByLabel('Tâche parente')).toHaveCount(0)
  await engineer.getByRole('dialog').getByLabel('Début', { exact: true }).fill('2027-02-04')
  await engineer.getByRole('dialog').getByLabel('Nom').fill('Fondations')
  await engineer.getByRole('dialog').getByLabel('Durée (jours ouvrés)').fill('3')
  await expect(engineer.getByRole('dialog').getByText('Fin prévue · 8 février 2027')).toBeVisible()
  await confirmDialog(engineer, 'Enregistrer')
  // Avant le démarrage, seule la consultation de l'historique est possible.
  await engineer.getByRole('link', { name: 'Tableau' }).click()
  await expect(engineer.getByRole('row', { name: /Fondations/ })).toContainText('Critique')
  await expect(engineer.getByText('3 j ouvrés')).toBeVisible()
  await engineer.getByRole('button', { name: 'Fondations', exact: true }).click()
  await expect(engineer.getByRole('dialog').getByRole('button', { name: 'Historique' })).toBeVisible()
  await expect(engineer.getByRole('button', { name: 'Saisir l’avancement' })).toHaveCount(0)

  // 8. Démarrage, avancement borné, achèvement.
  await engineer.goto(projectPath)
  await engineer.getByRole('button', { name: 'Démarrer les travaux' }).click()
  await confirmDialog(engineer, 'Confirmer')
  await expect(engineer.getByText('Statut du projet mis à jour.')).toBeVisible()
  await engineer.goto(`${projectPath}/planning?vue=tableau`)
  await engineer.getByRole('button', { name: 'Fondations', exact: true }).click()
  await engineer.getByRole('button', { name: 'Saisir l’avancement' }).click()
  const progress = engineer.getByRole('dialog')
  await progress.getByLabel('En %').fill('100')
  await progress.getByLabel('Observation').fill('Fondations coulées et contrôlées.')
  await progress.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(engineer.getByText('Avancement enregistré.')).toBeVisible()
  await engineer.goto(projectPath)
  await expect(engineer.getByRole('progressbar', { name: 'Avancement global du projet' })).toHaveAttribute(
    'aria-valuenow',
    '100',
  )
  await engineer.getByRole('button', { name: 'Déclarer les travaux achevés' }).click()
  await confirmDialog(engineer, 'Confirmer')
  await expect(engineer.getByText('Travaux achevés', { exact: true }).first()).toBeVisible()
  await expect(engineer.getByRole('link', { name: 'Clôturer le projet' })).toHaveCount(0)

  // Un oubli : le chantier est rouvert, puis déclaré achevé de nouveau.
  await expect(engineer.getByRole('button', { name: 'Proposer un planning' })).toHaveCount(0)
  await engineer.getByRole('button', { name: 'Autres actions du projet' }).click()
  await engineer.getByRole('menuitem', { name: 'Rouvrir les travaux' }).click()
  await confirmDialog(engineer, 'Confirmer')
  await expect(engineer.getByRole('button', { name: 'Déclarer les travaux achevés' })).toBeVisible()
  await engineer.getByRole('button', { name: 'Déclarer les travaux achevés' }).click()
  await confirmDialog(engineer, 'Confirmer')
  await expect(engineer.getByRole('button', { name: 'Autres actions du projet' })).toBeVisible()

  // 9. Réception par le client (RG17), puis clôture par l'ingénieur.
  await client.goto(projectPath)
  await expect(client.getByRole('button', { name: 'Proposer un planning' })).toHaveCount(0)
  await client.getByRole('link', { name: 'Réceptionner les travaux' }).click()
  await client.getByRole('button', { name: 'Valider la réception' }).click()
  await confirmDialog(client, 'Valider la réception')
  await expect(client.getByText('Réception validée.')).toBeVisible()

  await engineer.reload()
  await engineer.getByRole('link', { name: 'Clôturer le projet' }).click()
  await engineer.getByRole('button', { name: 'Clôturer le projet' }).click()
  await confirmDialog(engineer, 'Clôturer')
  await expect(engineer.getByText('Projet clôturé.')).toBeVisible()

  // 10. Le client a reçu l'email de clôture.
  const closing = await waitForEmail(clientEmail, /Projet clôturé/)
  expect(closing.text).toMatch(/PRJ-\d{5} est clôturé/)
})
