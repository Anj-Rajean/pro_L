import { readFile } from 'node:fs/promises'

import { expect, test, type Browser, type Page } from '@playwright/test'

import { confirmDialog, inDays, invitedEngineer, submitDemandStepper } from './support/engineer'
import { fillLogin, loginAdmin, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'
import { waitForEmail } from './support/mailpit'
import { elapsedVisitForTest } from './support/visit'

test('simulation publique sans compte', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('banner').getByRole('link', { name: 'Simulation' }).click()
  await expect(page).toHaveURL(/\/simulation$/)
  // L’accueil a aussi un champ « Surface habitable » : attendre la page de simulation.
  await expect(page.getByRole('heading', { name: 'Simulation de construction' })).toBeVisible()
  await page.getByLabel(/Surface habitable/).fill('5')
  await page.getByRole('button', { name: 'Simuler mon projet' }).click()
  await expect(page.getByText('Le modèle accepte de 40 à 500.')).toBeVisible()
  await page.getByLabel(/Surface habitable/).fill('120')
  await page.getByRole('button', { name: 'Simuler mon projet' }).click()
  await expect(page.getByText(/Estimation indicative/)).toBeVisible()
  await expect(page.getByText(/\d[\d\s ]* Ar/).first()).toBeVisible()
})

async function createProject(client: Page, browser: Browser) {
  const title = `Maison E2E ${Date.now()}`
  // Nom unique fait de lettres seulement (la validation refuse les chiffres).
  const engineerLastName = `Metier${Date.now()
    .toString(36)
    .replace(/\d/g, (d) => 'abcdefghij'[Number(d)] ?? '')}`

  // 1. Le client s'inscrit, simule et enregistre sa simulation.
  const clientEmail = uniqueEmail('client.metier')
  await registerClient(client, clientEmail)
  await fillLogin(client, clientEmail, PASSWORD)
  await expect(client).toHaveURL(/\/espace$/)
  await client.goto('/simulation')
  await client.getByLabel(/Surface habitable/).fill('110')
  await client.getByRole('button', { name: 'Simuler mon projet' }).click()
  await client.getByLabel(/Nom de la simulation/).fill(title)
  await client.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(client).toHaveURL(/\/simulations(#.*)?$/)

  // 2. Il en tire une demande de construction (formulaire pré-rempli).
  await client.getByRole('link', { name: 'Créer une demande' }).first().click()
  await expect(client.getByLabel('Titre')).toHaveValue(title)
  await client.getByLabel('Description').fill('Maison familiale de plain-pied, trois chambres.')
  await client.getByLabel('Adresse du terrain').fill('Lot II A 45 Ivato')
  await client.getByLabel('Ville').selectOption('Antananarivo')
  const start = inDays(30)
  await client.getByLabel('Année de démarrage').selectOption(start.slice(0, 4))
  await client.getByLabel('Mois de démarrage').selectOption(start.slice(5, 7))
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
  return { engineer, admin, projectPath, clientEmail }
}

test('optimisation du planning et consultation par le client', async ({ page: client, browser }) => {
  test.setTimeout(150_000)
  const { engineer, admin, projectPath } = await createProject(client, browser)
  engineer.setDefaultTimeout(15000)
  // La prévision par étape se consulte sans rien modifier.
  await engineer.goto(projectPath + '/planning?vue=estimations')
  await engineer.getByText('Prévision par étape').click()
  await expect(engineer.getByText(/Coût total estimé/)).toBeVisible()
  await expect(engineer.getByText('Non estimée')).toBeVisible()
  await engineer.goto(projectPath + '/planning?vue=tableau')
  await engineer.getByRole('button', { name: 'Nouvelle étape' }).click()
  await engineer.getByRole('dialog').getByLabel('Nom de l’étape').fill('Lot de fondations')
  await confirmDialog(engineer, 'Enregistrer')
  await engineer.getByRole('button', { name: 'Ajouter une tâche à Lot de fondations' }).click()
  await engineer.getByRole('dialog').getByLabel('Nom').fill('Semelles optimisées')
  await engineer.getByRole('dialog').getByLabel('Durée (jours ouvrés)').fill('3')
  await engineer.getByRole('dialog').getByRole('spinbutton', { name: 'Effectif prévu' }).fill('4')
  await confirmDialog(engineer, 'Enregistrer')

  // Quantité : le plan d'abord, car l'estimation du béton des semelles est trop incertaine.
  await engineer.getByRole('button', { name: 'Ajouter une tâche à Lot de fondations' }).click()
  const draft = engineer.getByRole('dialog')
  await draft.getByLabel('Nom').fill('Bétonnage des semelles')
  await draft.getByRole('button', { name: 'Plus d’options' }).click()
  await draft.getByRole('textbox', { name: 'Unité de mesure' }).fill('m³')
  await draft.getByRole('button', { name: 'IA · quantité prévue' }).click()
  await draft.getByLabel('Longueur des semelles (m)').fill('40')
  await draft.getByLabel('Largeur des semelles (m)').fill('0.6')
  await draft.getByLabel('Hauteur des semelles (m)').fill('0.25')
  await draft.getByRole('button', { name: 'Calculer', exact: true }).click()
  await expect(draft.getByText('6 m³ · calculé')).toBeVisible()
  await draft.getByRole('button', { name: 'Voir une estimation' }).click()
  await expect(draft.getByText(/m³ · estimé/)).toBeVisible()
  await expect(draft.getByText(/écart habituel de 31 %/)).toBeVisible()
  await engineer.keyboard.press('Escape')
  await expect(draft).toHaveCount(0)
  await engineer.setViewportSize({ width: 1440, height: 960 })
  await expect(engineer.getByRole('link', { name: 'Tableau', exact: true })).toBeVisible()
  await engineer.getByRole('button', { name: 'Outils du planning' }).click()
  await expect(engineer.getByRole('menuitem', { name: 'Optimiser le planning' })).toBeVisible()
  await expect(engineer.getByRole('menuitem', { name: 'Recalculer les dates' })).toBeVisible()
  await engineer.keyboard.press('Escape')
  await engineer.setViewportSize({ width: 390, height: 844 })
  const switchView = engineer.getByRole('combobox', { name: 'Vue du planning' })
  await switchView.selectOption({ label: 'Kanban' })
  await expect(engineer).toHaveURL(/vue=kanban/)
  await switchView.selectOption({ label: 'Tableau' })
  await expect(engineer.getByRole('button', { name: 'Semelles optimisées', exact: true })).toBeVisible()
  expect(await engineer.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
    true,
  )
  await engineer.setViewportSize({ width: 1440, height: 960 })
  await engineer.getByRole('button', { name: 'Actions de l’étape Lot de fondations' }).click()
  await expect(engineer.getByRole('menuitem', { name: 'Signaler un retard' })).toHaveCount(0)
  await engineer.keyboard.press('Escape')
  await engineer.getByRole('button', { name: 'Actions de la tâche Semelles optimisées' }).click()
  await engineer.getByRole('menuitem', { name: 'Signaler un retard' }).click()
  await engineer.getByLabel('Reprise possible le').fill(inDays(45))
  await engineer.getByLabel('Motif du retard').fill('Livraison du ciment')
  await engineer.getByRole('button', { name: 'Enregistrer et optimiser' }).click()
  await expect(engineer.getByLabel('Ouvriers disponibles')).toHaveValue('4')
  await expect(engineer.getByText(/Retard pris en compte : Semelles optimisées/)).toBeVisible()
  await engineer.getByLabel('Ouvriers disponibles').fill('3')
  await engineer.getByRole('button', { name: 'Proposer un planning' }).click()
  await expect(engineer.getByText(/Essayez 4 ouvriers/)).toBeVisible()
  await engineer.getByLabel('Ouvriers disponibles').fill('4')
  await engineer.getByRole('button', { name: 'Proposer un planning' }).click()
  await expect(engineer.getByText('Ouvriers par période')).toBeVisible()
  await engineer.getByRole('button', { name: 'Appliquer ces dates' }).click()
  await engineer.getByRole('button', { name: 'Appliquer les dates' }).click()
  await expect(engineer.getByText('Nouvelles dates appliquées.')).toBeVisible()
  await client.goto(projectPath + '/planning?vue=tableau')
  const row = client.getByRole('row', { name: /Semelles optimisées/ })
  await expect(row).toBeVisible()
  await expect(row.locator('[data-end]')).toHaveText(/\d/)
  await expect(client.getByRole('button', { name: 'Outils du planning' })).toHaveCount(0)
  await engineer.context().close()
  await admin.context().close()
})

test('parcours complet : simulation, demande, étude, devis, projet, réception, clôture', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000)
  const client = page
  const { engineer, projectPath, clientEmail } = await createProject(client, browser)
  engineer.setDefaultTimeout(15000)
  client.setDefaultTimeout(15000)
  await client.setViewportSize({ width: 375, height: 812 })
  await expect(
    client.getByRole('navigation', { name: 'Rubriques du projet' }).getByRole('link', { name: 'Finances' }),
  ).toHaveCount(0)
  await client.getByRole('link', { name: 'Documents', exact: true }).first().click()
  await expect(client).toHaveURL(/\/documents$/)
  await client.setViewportSize({ width: 1440, height: 1000 })
  await engineer.setViewportSize({ width: 375, height: 812 })
  await engineer.goto(projectPath)
  await engineer
    .getByRole('navigation', { name: 'Rubriques du projet' })
    .getByRole('link', { name: 'Finances' })
    .click()
  await expect(engineer).toHaveURL(/\/budget$/)
  expect(await engineer.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
    true,
  )
  await engineer.setViewportSize({ width: 1440, height: 1000 })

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
  await engineer.getByRole('dialog').getByRole('button', { name: 'Plus d’options' }).click()
  await engineer.getByRole('dialog').getByLabel('Début', { exact: true }).fill('2027-02-04')
  await engineer.getByRole('dialog').getByLabel('Nom').fill('Fondations')
  await engineer.getByRole('dialog').getByLabel('Durée (jours ouvrés)').fill('3')
  await engineer.getByRole('dialog').getByRole('spinbutton', { name: 'Effectif prévu' }).fill('4')
  await expect(engineer.getByRole('dialog').getByText('Fin prévue · 8 février 2027')).toBeVisible()
  await confirmDialog(engineer, 'Enregistrer')
  // Avant le démarrage, seule la consultation de l'historique est possible.
  await engineer.getByRole('link', { name: 'Tableau' }).click()
  const taskRow = engineer
    .getByRole('row')
    .filter({ has: engineer.getByRole('button', { name: 'Fondations', exact: true }) })
  await expect(taskRow).toContainText('Critique')
  await expect(taskRow.locator('[data-duration]')).toHaveText('3 j')
  await engineer.getByRole('button', { name: 'Fondations', exact: true }).click()
  await expect(engineer.getByRole('dialog').getByRole('button', { name: 'Historique' })).toBeVisible()
  await expect(engineer.getByRole('button', { name: 'Mettre à jour l’avancement' })).toHaveCount(0)

  // 8. Démarrage, avancement borné, achèvement.
  await engineer.goto(projectPath)
  await engineer.getByRole('button', { name: 'Démarrer les travaux' }).click()
  await confirmDialog(engineer, 'Confirmer')
  await expect(engineer.getByText('Statut du projet mis à jour.')).toBeVisible()
  await engineer.goto(`${projectPath}/planning?vue=tableau`)
  await engineer.getByRole('button', { name: 'Fondations', exact: true }).click()
  await engineer.getByRole('dialog').getByRole('button', { name: 'Mettre à jour l’avancement' }).click()
  const progress = engineer.getByRole('dialog')
  await progress.getByLabel('En %').fill('100')
  await progress.getByLabel('J’ai contrôlé et validé ces travaux').check()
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

  // 9. Contrôles, rendez-vous, remise des clés et acceptation de la version publiée.
  const reception = projectPath + '/reception'
  await engineer.goto(reception)
  await engineer.getByRole('button', { name: 'Publier le dossier' }).click()
  await engineer.getByLabel('Contrôles effectués').fill('Conformité des fondations vérifiée')
  await engineer.getByLabel('J’ai vérifié le bilan final').check()
  await engineer.getByLabel('Pièces remises au client').fill('Notice de la maison')
  await confirmDialog(engineer, 'Publier')
  await engineer.getByRole('button', { name: 'Proposer un rendez-vous' }).click()
  await engineer.getByLabel('Date et heure').fill(inDays(2) + 'T10:00')
  await engineer.getByLabel('Lieu').fill('Chantier')
  await confirmDialog(engineer, 'Proposer')
  await expect(engineer.getByRole('listitem').filter({ hasText: /60 minutes.*Proposé/ })).toBeVisible()
  await client.goto(reception)
  await expect(client.getByRole('button', { name: 'Proposer un planning' })).toHaveCount(0)
  await client.getByRole('button', { name: 'Confirmer le rendez-vous' }).click()
  await confirmDialog(client, 'Confirmer')
  await expect(client.getByRole('listitem').filter({ hasText: /60 minutes.*Confirmé/ })).toBeVisible()
  await engineer.reload()
  await engineer.getByRole('button', { name: 'Enregistrer la remise' }).click()
  await expect(engineer.getByLabel('Lieu')).toHaveValue('Chantier')
  await engineer.getByLabel('Personne présente').fill('Client')
  await engineer.getByLabel('Nombre de clés').fill('2')
  await engineer.getByLabel('Visite finale effectuée').check()
  await engineer.getByLabel('Documents remis').check()
  await engineer.getByLabel(/Équipements remis/).fill('Maison vide')
  await engineer.getByLabel('Motif du changement de date').fill('Remise anticipée à la demande du client')
  await confirmDialog(engineer, 'Enregistrer')
  await expect(engineer.getByRole('listitem').filter({ hasText: /à Client.*2 clés remises/ })).toBeVisible()
  await client.reload()
  await client.getByRole('button', { name: 'Confirmer les éléments reçus' }).click()
  await client.getByLabel(/J’ai reçu les clés/).check()
  await confirmDialog(client, 'Confirmer')
  await client.getByRole('button', { name: 'Accepter le dossier version 1' }).click()
  await client.getByLabel('J’accepte le dossier version 1').check()
  await confirmDialog(client, 'Confirmer')
  await expect(client.getByRole('button', { name: 'Télécharger le PV final' })).toBeVisible()

  // 10. Le PV final clôt le projet. L’ingénieur peut renvoyer la notification au client.
  await engineer.reload()
  await expect(engineer.getByRole('button', { name: 'Télécharger le PV final' })).toBeVisible()
  await engineer.getByRole('button', { name: 'Renvoyer la notification de clôture' }).click()
  await confirmDialog(engineer, 'Confirmer')
  const closing = await waitForEmail(clientEmail, /Notification de clôture renvoyée/)
  expect(closing.text).toMatch(/PRJ-\d{5} · Notification de clôture renvoyée/)
})
