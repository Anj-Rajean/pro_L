import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

import { expect, type Page, test } from '@playwright/test'

import { confirmDialog, inDays, invitedEngineer, submitDemandStepper } from './support/engineer'
import { fillLogin, loginAdmin, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'
import { elapsedVisitForTest } from './support/visit'

const WIDTHS = [320, 390, 768, 1024, 1440, 1920]
const SHOTS = process.env.E2E_SCREENSHOTS

interface Entity {
  id: string
  [key: string]: unknown
}
type Call = (method: string, path: string, data?: unknown) => Promise<{ status: number; body: Entity }>

/** Appels à l'API réelle avec la session de la page (le jeton ne vit qu'en mémoire). */
async function apiOf(page: Page): Promise<Call> {
  const request = page.waitForRequest((r) => r.url().includes('/api/v1/') && !!r.headers().authorization)
  await page.reload()
  const { authorization = '' } = (await request).headers()
  return async (method, path, data) => {
    const response = await page.request.fetch(`/api/v1${path}`, { method, data, headers: { authorization } })
    const text = await response.text()
    return { status: response.status(), body: (text ? JSON.parse(text) : {}) as Entity }
  }
}

async function ok(call: ReturnType<Call>): Promise<Entity> {
  const { status, body } = await call
  expect(status, JSON.stringify(body)).toBeLessThan(300)
  return body
}

async function newClient(page: Page, prefix: string) {
  const email = uniqueEmail(prefix)
  await registerClient(page, email)
  await fillLogin(page, email, PASSWORD)
  await expect(page).toHaveURL(/\/espace$/)
}

async function ready(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('.animate-pulse')).toHaveCount(0)
  await page.waitForLoadState('networkidle')
}

const overflow = (page: Page) =>
  page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')

/** Règles d'accessibilité d'axe-core (installé avec eslint-plugin-jsx-a11y). */
async function violations(page: Page): Promise<string[]> {
  if (!(await page.evaluate('"axe" in globalThis')))
    await page.evaluate(await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'))
  return page.evaluate(
    `axe.run().then((r) => r.violations.map((v) => v.id + ' : ' + v.nodes.map((n) => n.target.join(' ')).join(' | ')))`,
  )
}

const HOUSE = {
  surface: 120,
  levels: 2,
  rooms: 5,
  construction_type: 'maconnerie_briques',
  roof_type: 'tole',
  finish_level: 'standard',
  region: 'Analamanga',
}

test('espace client : de la première simulation à la clôture', async ({ page: client, browser }) => {
  test.setTimeout(420_000)
  client.setDefaultTimeout(15_000)
  const errors: string[] = []
  client.on('pageerror', (e) => errors.push(e.message))

  // Tableau de bord vide.
  await newClient(client, 'espace.client')
  await expect(client.getByText('Votre future maison commence ici.')).toBeVisible()
  if (SHOTS) {
    await ready(client)
    await client.screenshot({ path: `${SHOTS}/espace-nouveau.png`, fullPage: true })
  }

  // Trois simulations depuis l'interface, puis comparaison.
  for (const [name, surface] of [
    ['Compacte', 80],
    ['Familiale', 120],
    // Par niveau : quatre niveaux par défaut, 500 m² au total au plus.
    ['Spacieuse', 125],
  ] as const) {
    await client.goto('/simulation')
    await client.getByLabel(/Surface habitable/).fill(String(surface))
    await client.getByRole('button', { name: 'Simuler mon projet' }).click()
    await client.getByLabel(/Nom de la simulation/).fill(name)
    await client.getByRole('button', { name: 'Enregistrer', exact: true }).click()
    await expect(client).toHaveURL(/\/simulations(#.*)?$/)
  }
  for (const name of ['Compacte', 'Familiale', 'Spacieuse'])
    await client.getByLabel(`Comparer ${name}`).check()
  await client.getByRole('link', { name: 'Comparer', exact: true }).click()
  await expect(client.getByRole('table', { name: 'Comparaison de 3 simulations' })).toBeVisible()
  const comparePath = client.url()

  // Demande créée depuis une simulation.
  await client.getByRole('link', { name: 'Créer une demande avec Familiale' }).click()
  await expect(client.getByLabel('Titre')).toHaveValue('Familiale')
  await client.getByLabel('Titre').fill('Maison à Ivato')
  await client.getByLabel('Description').fill('Maison familiale de plain-pied, trois chambres.')
  await client.getByLabel('Adresse du terrain').fill('Lot II A 45 Ivato')
  await client.getByLabel('Ville').selectOption('Antananarivo')
  await submitDemandStepper(client)
  await expect(client.getByRole('heading', { level: 1, name: /Maison à Ivato/ })).toBeVisible()
  const demandPath = new URL(client.url()).pathname
  const demandId = demandPath.split('/').pop() ?? ''

  // Affectation, visite et étude.
  const admin = await (await browser.newContext()).newPage()
  await loginAdmin(admin)
  const engineer = await invitedEngineer(admin, browser, 'Rakoto')
  const asEngineer = await apiOf(engineer)
  const engineerId = (await ok(asEngineer('GET', '/users/me'))).id
  const asClient = await apiOf(client)
  const assign = async (id: string) => {
    const proposal = await ok(asClient('POST', `/demands/${id}/invitations`, { engineer_id: engineerId }))
    await ok(asEngineer('POST', `/matching/invitations/${proposal.id}/respond`, { decision: 'accept' }))
  }
  await assign(demandId)
  const agenda = await ok(asEngineer('GET', `/demands/${demandId}/visit/availability?start=${inDays(1)}`))
  const days = agenda.days as { slots: { starts_at: string; available: boolean }[] }[]
  const at = days.flatMap((d) => d.slots).find((s) => s.available)?.starts_at
  expect(at).toBeTruthy()
  await ok(asEngineer('PUT', `/demands/${demandId}/visit`, { planned_at: at }))
  await client.goto('/espace')
  await expect(client.getByRole('link', { name: /Visite technique Maison à Ivato/ })).toBeVisible()
  await client.goto(`${demandPath}?onglet=visite`)
  await expect(client.getByText('Visite programmée', { exact: true })).toBeVisible()

  const study = async (id: string, feasible: boolean) => {
    elapsedVisitForTest(id)
    await ok(
      asEngineer('PUT', `/demands/${id}/study`, {
        soil_type: 'Latérite',
        observations: 'Observations de test.',
        recommendations: 'Recommandations de test.',
      }),
    )
    await ok(asEngineer('POST', `/demands/${id}/study/validate`, { feasible }))
  }
  // Trois prestations du catalogue installé, de trois lots différents.
  const catalogue = (await ok(asEngineer('GET', '/services'))) as unknown as Entity[]
  const lots = [...new Map(catalogue.map((s) => [s.category, s])).values()].slice(0, 3)
  const line = (index: number, quantity: number) => {
    const { id, designation, unit, unit_price } = lots[index]!
    return { service_id: id, designation: String(designation), unit, unit_price, quantity }
  }
  const LINES = [line(0, 40), line(1, 250)]
  const sendQuote = async (id: string, lines: typeof LINES) => {
    const quote = await ok(asEngineer('POST', `/demands/${id}/quotes`, { copy_previous: true }))
    await ok(
      asEngineer('PUT', `/quotes/${quote.id}`, {
        tax_rate: 0,
        valid_until: inDays(30),
        notes: 'Conditions de test.',
        lines,
      }),
    )
    return ok(asEngineer('POST', `/quotes/${quote.id}/send`))
  }
  await study(demandId, true)
  await sendQuote(demandId, LINES)

  // Le client demande une révision, compare les versions et accepte la seconde.
  await client.goto('/espace')
  await client.getByRole('link', { name: 'Examiner le devis' }).click()
  await client.getByRole('button', { name: 'Demander une révision' }).click()
  await client.getByLabel('Modifications souhaitées').fill('Réduire la maçonnerie, ajouter la peinture.')
  await confirmDialog(client, 'Envoyer la demande')
  await expect(client.getByText('Révision demandée').first()).toBeVisible()
  const v1Path = new URL(client.url()).pathname

  await sendQuote(demandId, [line(0, 40), line(1, 200), line(2, 30)])
  await client.goto('/devis?statut=examiner')
  await client.getByRole('link', { name: 'Examiner le devis' }).click()
  await client.getByRole('button', { name: 'Historique', exact: true }).click()
  const changes = client.getByRole('table', { name: 'Différences entre les versions 1 et 2' })
  await expect(changes.getByRole('row', { name: `${line(2, 1).designation} Ajoutée` })).toBeVisible()
  await expect(changes.getByRole('row', { name: `${line(1, 1).designation} Modifiée` })).toBeVisible()
  const quotePath = new URL(client.url()).pathname
  if (SHOTS) {
    await ready(client)
    await client.screenshot({ path: `${SHOTS}/devis-detail.png`, fullPage: true })
  }
  await client.goto(v1Path)
  await expect(client.getByText('Il existe une version plus récente')).toBeVisible()
  await expect(client.getByRole('button', { name: 'Accepter le devis' })).toHaveCount(0)

  // Autres dossiers : non faisable, refusé, second projet.

  const otherDemand = async (title: string, city: string) => {
    const fields = {
      title,
      city,
      description: 'Dossier de test pour les autres cas.',
      address: 'Lot de test',
    }
    const { id } = await ok(asClient('POST', '/demands', { ...HOUSE, ...fields }))
    await assign(id)
    return id
  }
  await study(await otherDemand('Terrain inondable', 'Toamasina'), false)
  const refused = await otherDemand('Extension refusée', 'Antsirabe')
  await study(refused, true)
  await ok(
    asClient('POST', `/quotes/${(await sendQuote(refused, LINES)).id}/respond`, { decision: 'refuser' }),
  )
  const second = await otherDemand('Maison à Antsirabe', 'Antsirabe')
  await study(second, true)
  await ok(
    asClient('POST', `/quotes/${(await sendQuote(second, LINES)).id}/respond`, { decision: 'accepter' }),
  )

  await client.goto(quotePath)
  await client.getByRole('button', { name: 'Accepter le devis' }).click()
  const acceptance = client.getByRole('dialog')
  await expect(acceptance.getByRole('button', { name: 'Accepter le devis' })).toBeDisabled()
  await acceptance.getByLabel(/J’ai lu ce devis/).check()
  await confirmDialog(client, 'Accepter le devis')
  await expect(client).toHaveURL(/\/projets\//)
  const projectPath = new URL(client.url()).pathname
  const projectId = projectPath.split('/').pop() ?? ''
  await client.goto(quotePath)
  await expect(client.getByText('Accepté', { exact: true })).toBeVisible()
  await expect(client.getByRole('link', { name: 'Voir le projet' })).toHaveAttribute('href', projectPath)

  await client.goto('/demandes?statut=non_faisable')
  await expect(client.getByRole('link', { name: 'Voir les conclusions' })).toBeVisible()
  await client.goto('/devis?statut=refuses')
  await expect(client.getByRole('link', { name: 'Extension refusée' })).toBeVisible()

  // Planning, avancement, matériaux et photo saisis par l'ingénieur.
  const tasks: string[] = []
  for (const [i, [stage, name, days]] of (
    [
      ['Gros œuvre', 'Fondations', 10],
      ['Gros œuvre', 'Murs', 15],
      ['Finitions', 'Fin du gros œuvre', 0],
      ['Finitions', 'Peinture', 8],
    ] as const
  ).entries()) {
    let detail = await ok(asEngineer('GET', `/projects/${projectId}`))
    if (!(detail.stages as Entity[]).some((s) => s.name === stage))
      detail = await ok(asEngineer('POST', `/projects/${projectId}/stages`, { name: stage }))
    const stageId = (detail.stages as Entity[]).find((s) => s.name === stage)?.id
    detail = await ok(
      asEngineer('POST', `/projects/${projectId}/tasks`, { stage_id: stageId, name, duration_days: days }),
    )
    tasks.push((detail.tasks as Entity[]).find((t) => t.name === name)?.id ?? '')
    if (i) await ok(asEngineer('PUT', `/tasks/${tasks[i]}/dependencies`, { depends_on: [tasks[i - 1]] }))
  }
  await ok(
    asEngineer('PUT', `/projects/${projectId}`, {
      name: 'Maison à Ivato',
      start_date: inDays(0),
      planned_end_date: inDays(120),
    }),
  )
  await ok(asEngineer('POST', `/projects/${projectId}/transition`, { action: 'demarrer' }))
  await ok(asEngineer('POST', `/projects/${projectId}/planning/recalculate`))
  await ok(
    asEngineer('POST', `/tasks/${tasks[0]}/progress`, { progress: 60, observation: 'Semelles coulées' }),
  )
  for (const [name, used] of [
    ['Ciment', 120],
    ['Sable', 5],
  ] as const)
    await ok(
      asEngineer('POST', `/projects/${projectId}/materials`, {
        name,
        unit: 'sac',
        planned_quantity: 100,
        used_quantity: used,
        unit_price: 38000,
        task_id: tasks[0],
      }),
    )
  // Image neutre, annoncée comme un fichier de test : aucune fausse photo de chantier.
  const card = await (await browser.newContext({ viewport: { width: 800, height: 600 } })).newPage()
  await card.setContent(
    '<body style="background:#dfe7e5;font:48px sans-serif;padding:200px">IMAGE DE TEST</body>',
  )
  const image = await card.screenshot({ type: 'png' })
  await engineer.goto(`${projectPath}/photos`)
  for (const caption of ['Image de test A', 'Image de test B']) {
    await engineer.getByLabel('Tâche', { exact: true }).selectOption({ label: 'Fondations' })
    await engineer.getByLabel('Légende (facultatif)').fill(caption)
    await engineer
      .locator('input[type=file]')
      .setInputFiles({ name: 't.png', mimeType: 'image/png', buffer: image })
    await expect(engineer.getByRole('img', { name: caption })).toBeVisible()
  }

  // Le client suit son projet ; il ne peut rien modifier.
  await client.goto('/espace')
  const chooser = client.getByLabel('Projet affiché')
  const option = chooser.locator('option', { hasText: 'Maison à Ivato' })
  await chooser.selectOption((await option.getAttribute('value')) ?? '')
  await client.reload()
  await expect(client.getByRole('heading', { name: 'Maison à Ivato' })).toBeVisible()
  await client.goto(projectPath)
  await expect(client.getByText('étape actuelle')).toBeVisible()
  await client.getByRole('link', { name: 'Voir le planning complet' }).click()
  for (const view of ['Tableau', 'Gantt', 'Calendrier', 'Kanban', 'PERT']) {
    await client.getByRole('link', { name: view, exact: true }).click()
    // Le calendrier contient aussi une liste réservée au mobile, masquée ici.
    await expect(client.getByRole('link', { name: view, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(client.getByText('Fondations').filter({ visible: true }).first()).toBeVisible()
    await expect(client.getByRole('button', { name: /Nouvelle (tâche|étape)/ })).toHaveCount(0)
    expect(await client.locator('[draggable=true]').count()).toBe(0)
  }
  await expect(client.getByRole('link', { name: 'Main-d’œuvre', exact: true })).toHaveCount(0)
  await expect(client.getByRole('link', { name: 'Matériaux', exact: true })).toHaveCount(0)
  await client.getByRole('link', { name: 'Suivi', exact: true }).click()
  const foundations = client.getByRole('row').filter({ hasText: 'Fondations' })
  await expect(foundations.getByText('60 %', { exact: true }).last()).toBeVisible()
  await expect(foundations.getByRole('button', { name: /^Mettre à jour l’avancement/ })).toHaveCount(0)
  const report = client.waitForEvent('download')
  await client.getByRole('button', { name: 'Télécharger le rapport PDF' }).click()
  expect((await report).suggestedFilename()).toMatch(/^Avancement-.*[.]pdf$/)
  await client.getByRole('link', { name: 'Photos', exact: true }).click()
  await client.getByRole('button', { name: /Agrandir : Image de test B/ }).click()
  await client.keyboard.press('ArrowRight')
  await expect(client.getByRole('dialog', { name: 'Image de test A' })).toBeVisible()
  const saving = client.waitForEvent('download')
  await client.getByRole('button', { name: 'Télécharger' }).click()
  expect((await saving).suggestedFilename()).toMatch(/^PRJ-\d+-/)
  await client.keyboard.press('Escape')
  await client.goto(projectPath + '/budget')
  await expect(client.getByText('Estimation de départ')).toBeVisible()
  await client.goto(projectPath)
  await client.getByRole('link', { name: 'Journal', exact: true }).click()
  await expect(client.getByText('Semelles coulées').first()).toBeVisible()
  await client.goto('/notifications')
  await expect(client.getByText(/devis/i).first()).toBeVisible()

  // Recherche au clavier.
  await client.goto('/espace')
  await ready(client)
  await client.keyboard.press('Control+k')
  await client.getByRole('searchbox', { name: 'Rechercher' }).fill('antsirabe')
  await expect(
    client
      .getByRole('dialog')
      .getByRole('link', { name: /Maison à Antsirabe/ })
      .first(),
  ).toBeVisible()
  await client.keyboard.press('Escape')

  // Un autre client n'accède à rien, dans l'interface comme dans l'API.
  const stranger = await (await browser.newContext()).newPage()
  await newClient(stranger, 'espace.tiers')
  const asStranger = await apiOf(stranger)
  const simulationId = ((await ok(asClient('GET', '/simulations'))) as unknown as Entity[])[0]?.id ?? ''
  for (const path of [
    `/simulations/${simulationId}`,
    `/demands/${demandId}`,
    `/quotes/${quotePath.split('/').pop()}`,
    `/projects/${projectId}`,
    `/projects/${projectId}/history`,
    `/projects/${projectId}/photos`,
  ])
    expect([403, 404], path).toContain((await asStranger('GET', path)).status)
  await stranger.goto(projectPath)
  await expect(stranger.getByRole('heading', { name: 'Maison à Ivato' })).toHaveCount(0)

  // Six largeurs, sans débordement ; accessibilité et captures aux tailles de référence.
  const pages: Record<string, string> = {
    espace: '/espace',
    simulations: '/simulations',
    'simulation-detail': `/simulations/${simulationId}`,
    comparaison: comparePath,
    demandes: '/demandes',
    'demande-detail': demandPath,
    'demande-etude': `${demandPath}?onglet=etude`,
    devis: '/devis',
    'devis-accepte': quotePath,
    projets: '/projets',
    'projet-detail': projectPath,
    'projet-planning': `${projectPath}/planning`,
    'projet-budget': `${projectPath}/budget`,
    'projet-suivi': `${projectPath}/suivi`,
    'projet-photos': `${projectPath}/photos`,
    'projet-documents': `${projectPath}/documents`,
    'projet-historique': `${projectPath}/historique`,
    'projet-reception': `${projectPath}/reception`,
  }
  await client.emulateMedia({ reducedMotion: 'reduce' })
  for (const [name, path] of Object.entries(pages)) {
    await client.setViewportSize({ width: 1440, height: 900 })
    await client.goto(path)
    for (const width of WIDTHS) {
      await client.setViewportSize({ width, height: 900 })
      await ready(client)
      expect.soft(await overflow(client), `${name} à ${width} px`).toBeLessThanOrEqual(0)
      if (SHOTS && [390, 1440].includes(width))
        await client.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true })
      if (width === 390 || width === 1440) {
        const found = await violations(client)
        expect.soft(found, `${name} à ${width} px`).toEqual([])
      }
    }
  }
  await client.setViewportSize({ width: 1440, height: 900 })

  // Fin des travaux, réception et clôture.
  for (const id of tasks)
    await ok(asEngineer('POST', `/tasks/${id}/progress`, { progress: 100, validated: true }))
  await ok(asEngineer('POST', `/projects/${projectId}/transition`, { action: 'terminer' }))
  const handoverPath = `/projects/${projectId}/handover`
  await ok(
    asEngineer('POST', handoverPath, {
      action: 'prepare',
      revision: 0,
      controls: 'Contrôles conformes',
      balance_checked: true,
      document: 'Notice et bilan',
    }),
  )
  await ok(
    asEngineer('POST', handoverPath, {
      action: 'propose',
      revision: 1,
      at: new Date(Date.now() + 3600000).toISOString(),
      place: 'Maison',
      minutes: 60,
    }),
  )
  await ok(asClient('POST', handoverPath, { action: 'confirm', revision: 2 }))
  await ok(
    asEngineer('POST', handoverPath, {
      action: 'deliver',
      revision: 3,
      at: new Date().toISOString(),
      place: 'Maison',
      recipient: 'Client',
      keys: 2,
      visited: true,
      documents: true,
      equipment: 'Aucun équipement',
      note: 'Remise anticipée',
    }),
  )
  await client.goto(`${projectPath}/reception`)
  await client.getByRole('button', { name: 'Confirmer les éléments reçus' }).click()
  await client.getByRole('dialog').getByRole('checkbox').check()
  await confirmDialog(client, 'Confirmer')
  await client.getByRole('button', { name: 'Accepter le dossier version 1' }).click()
  await client.getByRole('dialog').getByRole('checkbox').check()
  await client.getByLabel('Observation facultative').fill('Aucune réserve.')
  await confirmDialog(client, 'Confirmer')
  await expect(client.getByText(/Projet clôturé le/)).toBeVisible()
  await client.goto('/projets?statut=termines')
  await expect(client.getByRole('link', { name: /Maison à Ivato/ })).toBeVisible()
  await client.goto(`${projectPath}/historique`)
  await expect(client.getByText(/clôtur/i).first()).toBeVisible()
  expect(errors).toEqual([])
})
