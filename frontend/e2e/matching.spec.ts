import { expect, test, type Page } from '@playwright/test'

import { invitedEngineer } from './support/engineer'
import { fillLogin, loginAdmin, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'

async function createDemand(client: Page, title: string, mode: RegExp) {
  await client.goto('/demandes/nouvelle')
  await client.getByLabel('Titre').fill(title)
  await client.getByLabel('Description').fill('Maison familiale sur un terrain disponible, trois chambres.')
  await client.getByLabel('Adresse du terrain').fill('Lot privé du client')
  await client.getByLabel('Ville').fill('Antananarivo')
  await client.getByRole('button', { name: 'Continuer', exact: true }).click()
  await client.getByRole('button', { name: mode }).click()
  await client.getByRole('button', { name: 'Continuer', exact: true }).click()
  await client.getByRole('button', { name: 'Continuer', exact: true }).click()
  await expect(client.getByRole('heading', { name: 'Vérifiez votre demande' })).toBeVisible()
  await client.getByRole('button', { name: 'Soumettre la demande' }).click()
  await expect(client.getByRole('heading', { level: 1, name: new RegExp(title) })).toBeVisible()
  return new URL(client.url()).pathname
}

test('publication, candidature, confirmation et recherche assistée', async ({ page: client, browser }) => {
  test.setTimeout(120_000)
  const suffix = Date.now()
  const email = uniqueEmail('matching.client')
  await registerClient(client, email)
  await fillLogin(client, email, PASSWORD)
  await expect(client).toHaveURL(/\/espace$/)
  const admin = await (await browser.newContext()).newPage()
  await loginAdmin(admin)
  const engineer = await invitedEngineer(admin, browser, 'Opportunite')
  const title = `Annonce de construction ${suffix}`
  const path = await createDemand(client, title, /Je souhaite recevoir des candidatures/)
  await engineer.goto('/opportunites')
  await engineer.getByLabel('Rechercher une opportunité').fill(title)
  await expect(engineer.getByRole('heading', { name: new RegExp(title) })).toBeVisible()
  await expect(engineer.getByText('Lot privé du client')).toHaveCount(0)
  await engineer
    .getByRole('textbox', { name: /Votre candidature/ })
    .fill('Je suis disponible pour réaliser la visite et l’étude de ce terrain.')
  await engineer.getByRole('button', { name: 'Envoyer ma candidature' }).click()
  await expect(engineer.getByText('Candidature : en attente')).toBeVisible()
  await client.reload()
  await client.getByRole('button', { name: 'Sélectionner et inviter' }).click()
  await expect(client.getByText(/Une invitation attend la réponse/)).toBeVisible()
  await engineer.reload()
  await engineer.getByRole('button', { name: 'Accepter la prise en charge' }).click()
  await expect(engineer.getByRole('link', { name: 'Consulter le dossier' })).toHaveAttribute('href', path)
  await client.reload()
  await expect(client.getByRole('button', { name: 'Sélectionner et inviter' })).toHaveCount(0)
  await createDemand(client, `Recherche assistée ${suffix}`, /Aidez-moi à trouver un ingénieur/)
  await expect(client.getByText(/Compatibilité :/).first()).toBeVisible()
  await expect(client.getByText('En attente d’affectation', { exact: true })).toBeVisible()
  await expect(client.getByRole('button', { name: 'Inviter cet ingénieur' }).first()).toBeVisible()
  await engineer.context().close()
  await admin.context().close()
})
