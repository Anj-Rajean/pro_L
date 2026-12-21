import { describe, expect, it } from 'vitest'

import {
  clientProfileSchema,
  emailSchema,
  loginSchema,
  engineerProfileSchema,
  nameSchema,
  normalizePhone,
  passwordProblems,
  passwordStrength,
  phoneSchema,
  recoveryCodeSchema,
  registerSchema,
} from './validation'

describe('passwordProblems (miroir du backend)', () => {
  it('accepte un mot de passe conforme', () => {
    expect(passwordProblems('Construire-2026')).toEqual([])
  })
  it.each([
    ['Court1', 'Au moins 12 caractères.'],
    ['toutminuscule2026', 'Au moins une lettre majuscule.'],
    ['TOUTMAJUSCULE2026', 'Au moins une lettre minuscule.'],
    ['SansChiffreDuTout', 'Au moins un chiffre.'],
    ['Password1234', 'Ce mot de passe est trop courant.'],
  ])('refuse %s', (password, message) => {
    expect(passwordProblems(password)).toContain(message)
  })
  it('refuse un mot de passe contenant l’adresse email', () => {
    expect(passwordProblems('Voahangy-2026-Toit', 'voahangy@iolty.mg')).toContain(
      'Le mot de passe ne doit pas contenir votre adresse email.',
    )
  })
  it('refuse au-delà de 128 caractères', () => {
    expect(passwordProblems(`Aa1${'x'.repeat(130)}`)).toContain('128 caractères maximum.')
  })
})

describe('passwordStrength', () => {
  it('progresse avec la longueur et la variété', () => {
    expect(passwordStrength('').level).toBe(0)
    expect(passwordStrength('abc').level).toBe(0)
    expect(passwordStrength('Construire2026').level).toBeGreaterThanOrEqual(2)
    expect(passwordStrength('Construire-Maison-2026!').level).toBe(4)
    expect(passwordStrength('Password1234').level).toBe(0)
  })
})

describe('schémas de saisie', () => {
  it('normalise l’email en minuscules et le valide', () => {
    expect(emailSchema.parse('  Hery@IOLTY.mg ')).toBe('hery@iolty.mg')
    expect(emailSchema.safeParse('pas-une-adresse').success).toBe(false)
  })
  it('valide les noms (lettres, espaces, apostrophes, tirets) et compacte les espaces', () => {
    expect(nameSchema.parse('  Jean   Marie ')).toBe('Jean Marie')
    expect(nameSchema.parse("N'Dri-Rabe")).toBe("N'Dri-Rabe")
    expect(nameSchema.safeParse('Robert<script>').success).toBe(false)
    expect(nameSchema.safeParse('   ').success).toBe(false)
    expect(nameSchema.safeParse('a'.repeat(81)).success).toBe(false)
  })
  it('valide et normalise les numéros malgaches', () => {
    expect(phoneSchema.safeParse('').success).toBe(true)
    expect(phoneSchema.safeParse('034 12 345 67').success).toBe(true)
    expect(phoneSchema.safeParse('12').success).toBe(false)
    expect(normalizePhone('034 12 345 67')).toBe('+261341234567')
    expect(normalizePhone('  ')).toBeNull()
  })
  it('contrôle le format des codes de récupération', () => {
    expect(recoveryCodeSchema.parse('abcde-12345')).toBe('ABCDE-12345')
    expect(recoveryCodeSchema.safeParse('abc').success).toBe(false)
  })
  it('contrôle l’adresse client : région connue, code postal à 3 chiffres', () => {
    const base = { address: '', city: '', region: '', postal_code: '' }
    expect(clientProfileSchema.safeParse({ ...base, region: 'Analamanga', postal_code: '101' }).success).toBe(
      true,
    )
    expect(clientProfileSchema.safeParse({ ...base, region: 'Paris' }).success).toBe(false)
    expect(clientProfileSchema.safeParse({ ...base, postal_code: '1010' }).success).toBe(false)
    expect(clientProfileSchema.safeParse({ ...base, city: 'Ville\nInjectée' }).success).toBe(false)
  })
  it('contrôle le profil ingénieur', () => {
    const base = {
      specialization: '',
      qualification: '',
      years_experience: '5',
      registration_number: 'OIM-2020/15',
      professional_address: '',
      bio: 'Ligne 1\nLigne 2',
      availability: 'available',
      availability_note: '',
    }
    expect(engineerProfileSchema.parse(base).years_experience).toBe(5)
    expect(engineerProfileSchema.safeParse({ ...base, years_experience: '61' }).success).toBe(false)
    expect(engineerProfileSchema.safeParse({ ...base, registration_number: 'OIM;DROP' }).success).toBe(false)
  })
  it('inscription : confirmation et conditions obligatoires', () => {
    const result = registerSchema.safeParse({
      email: 'a@iolty.mg',
      first_name: 'Hery',
      last_name: 'Rakoto',
      phone: '',
      password: 'Construire-2026',
      password_confirm: 'Autre-chose-2026',
      accept_terms: false,
    })
    expect(result.success).toBe(false)
    const paths = result.error?.issues.map((i) => i.path.join('.'))
    expect(paths).toEqual(expect.arrayContaining(['password_confirm', 'accept_terms']))
  })
})

it('refuse un identifiant sans adresse email avant la connexion', () => {
  expect(loginSchema.safeParse({ email: '12345', password: 'x' }).success).toBe(false)
})
