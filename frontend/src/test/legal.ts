import type { AdminVersionDetail, LegalVersion } from '@/features/legal/types'

import termsText from '../../../backend/app/legal/content/terms.md?raw'

/** Les 24 articles réellement fournis, lus dans le fichier utilisé par le serveur. */
export { termsText }

export const terms = (overrides: Partial<LegalVersion> = {}): LegalVersion => ({
  id: 'v-terms-1',
  code: 'terms',
  title: "Conditions générales d'utilisation",
  version: '1.0',
  language: 'fr',
  status: 'PUBLISHED',
  change_summary: null,
  requires_acceptance: true,
  effective_at: '2026-12-01T08:00:00Z',
  published_at: '2026-12-01T08:00:00Z',
  content: '## Article 1 — Objet\n\nTexte.',
  content_hash: 'a'.repeat(64),
  is_current: true,
  ...overrides,
})

export const adminVersion = (overrides: Partial<AdminVersionDetail> = {}): AdminVersionDetail => ({
  ...terms({ status: 'DRAFT', effective_at: null, published_at: null, is_current: false }),
  document_id: 'doc-terms',
  created_at: '2026-12-01T08:00:00Z',
  created_by_name: 'Admin Iolty',
  acceptances: 0,
  ...overrides,
})
