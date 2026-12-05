import { describe, expect, it } from 'vitest'

import { safeInternalPath } from './auth'

describe('safeInternalPath (pas de redirection ouverte)', () => {
  it.each([
    ['/compte/securite', '/compte/securite'],
    ['/admin/utilisateurs?page=2', '/admin/utilisateurs?page=2'],
    ['https://malveillant.example', null],
    ['//malveillant.example', null],
    ['/\\malveillant.example', null],
    ['/', null],
    ['/connexion/verification', null],
    [null, null],
    ['', null],
  ])('%s → %s', (input, expected) => {
    expect(safeInternalPath(input)).toBe(expected)
  })
})
