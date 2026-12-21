/** Règles de validation partagées (miroir de backend/app/core/validation.py). */
import { parsePhoneNumberFromString } from 'libphonenumber-js/min'
import { z } from 'zod'

import { MADAGASCAR_REGIONS } from './regions'

export { MADAGASCAR_REGIONS }

export const PASSWORD_MIN = 12
export const PASSWORD_MAX = 128

const COMMON = new Set([
  'password1234',
  'motdepasse123',
  'azertyuiop12',
  'qwertyuiop12',
  '123456789012',
  'iolty1234567',
  'admin1234567',
  'bienvenue123',
  'welcome12345',
  'password123!',
  'motdepasse12',
  'azerty123456',
  'soleil123456',
  'madagascar12',
  'antananarivo',
])

const NAME_RE = /^\p{L}[\p{L}' \-’]*$/u
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

export function passwordProblems(password: string, email?: string, min = PASSWORD_MIN): string[] {
  const problems: string[] = []
  if (password.length < min) problems.push(`Au moins ${min} caractères.`)
  if (password.length > PASSWORD_MAX) problems.push(`${PASSWORD_MAX} caractères maximum.`)
  if (!/[a-z]/.test(password)) problems.push('Au moins une lettre minuscule.')
  if (!/[A-Z]/.test(password)) problems.push('Au moins une lettre majuscule.')
  if (!/\d/.test(password)) problems.push('Au moins un chiffre.')
  if (COMMON.has(password.toLowerCase())) problems.push('Ce mot de passe est trop courant.')
  if (email) {
    const local = email.split('@')[0]?.toLowerCase() ?? ''
    if (local.length >= 4 && password.toLowerCase().includes(local))
      problems.push('Le mot de passe ne doit pas contenir votre adresse email.')
  }
  return problems
}

export type StrengthLevel = 0 | 1 | 2 | 3 | 4

/** Estimation indicative de la robustesse (affichage uniquement ; le serveur fait foi). */
export function passwordStrength(password: string): { level: StrengthLevel; label: string } {
  if (!password) return { level: 0, label: '' }
  let score = 0
  if (password.length >= PASSWORD_MIN) score++
  if (password.length >= 16) score++
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length
  if (classes >= 3) score++
  if (classes === 4 && password.length >= 14) score++
  if (COMMON.has(password.toLowerCase())) score = 0
  const level = Math.min(score, 4) as StrengthLevel
  const labels = ['Trop faible', 'Faible', 'Moyen', 'Bon', 'Excellent'] as const
  return { level, label: labels[level] }
}

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'L’adresse email est obligatoire.')
  .max(254, 'Adresse email trop longue.')
  .transform((v) => v.toLowerCase())
  .pipe(z.email('Adresse email invalide.'))

export const nameSchema = z
  .string()
  .transform((v) => v.normalize('NFC').split(/\s+/).filter(Boolean).join(' '))
  .pipe(
    z
      .string()
      .min(1, 'Ce champ est obligatoire.')
      .max(80, '80 caractères maximum.')
      .regex(NAME_RE, 'Seuls les lettres, espaces, apostrophes et tirets sont autorisés.'),
  )

export const phoneSchema = z
  .string()
  .trim()
  .max(30, 'Numéro trop long.')
  .refine(
    (v) => v === '' || parsePhoneNumberFromString(v, 'MG')?.isValid() === true,
    'Numéro de téléphone invalide.',
  )

export function normalizePhone(value: string): string | null {
  if (!value.trim()) return null
  return parsePhoneNumberFromString(value, 'MG')?.number ?? null
}

export const optionalText = (max: number, multiline = false) =>
  z
    .string()
    .max(max, `${max} caractères maximum.`)
    .refine((v) => !CONTROL_RE.test(v), 'Caractères non autorisés.')
    .refine((v) => multiline || !/[\r\n]/.test(v), 'Les retours à la ligne ne sont pas autorisés.')

export const otpSchema = z.string().regex(/^\d{6}$/, 'Saisissez les 6 chiffres.')

export const recoveryCodeSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z0-9]{5}-?[A-Z0-9]{5}$/.test(v), 'Format attendu : XXXXX-XXXXX.')

export function newPasswordFields<T extends z.ZodRawShape>(shape: T, emailKey?: keyof T & string) {
  return z
    .object({
      ...shape,
      password: z.string().max(PASSWORD_MAX),
      password_confirm: z.string().max(PASSWORD_MAX),
    })
    .superRefine((data, ctx) => {
      const record = data as Record<string, unknown>
      const email = emailKey ? (record[emailKey] as string | undefined) : undefined
      const password = record.password as string
      for (const message of passwordProblems(password, email)) {
        ctx.addIssue({ code: 'custom', path: ['password'], message })
        break
      }
      if (record.password_confirm !== password) {
        ctx.addIssue({
          code: 'custom',
          path: ['password_confirm'],
          message: 'Les mots de passe ne correspondent pas.',
        })
      }
    })
}

/** `required` : faux tant qu'aucune version des conditions n'est publiée. */
export const acceptTermsSchema = (required: boolean) =>
  z.boolean().refine((v) => v || !required, 'Vous devez accepter les conditions d’utilisation.')

export const registerSchemaFor = (termsRequired: boolean) =>
  newPasswordFields(
    {
      account_type: z.enum(['CLIENT', 'ENGINEER']).optional(),
      engineer_profile: z
        .object({
          qualification: z.string().trim().min(1, 'Qualification obligatoire.').max(120),
          specialization: z.string().trim().min(1, 'Spécialité obligatoire.').max(120),
          years_experience: z.coerce.number().int().min(0).max(60),
          intervention_region: z.enum(MADAGASCAR_REGIONS, { error: 'Choisissez une région.' }),
          registration_number: optionalText(50).optional(),
        })
        .optional(),
      email: emailSchema,
      first_name: nameSchema,
      last_name: nameSchema,
      phone: phoneSchema,
      accept_terms: acceptTermsSchema(termsRequired),
    },
    'email',
  ).superRefine((data, ctx) => {
    if (data.account_type !== 'ENGINEER') return
    if (!data.phone.trim())
      ctx.addIssue({ code: 'custom', path: ['phone'], message: 'Le téléphone est obligatoire.' })
    if (!data.engineer_profile)
      ctx.addIssue({
        code: 'custom',
        path: ['engineer_profile'],
        message: 'Complétez le profil professionnel.',
      })
  })
export const registerSchema = registerSchemaFor(true)
export type RegisterInput = z.input<typeof registerSchema>

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Le mot de passe est obligatoire.').max(PASSWORD_MAX),
})
export type LoginInput = z.infer<typeof loginSchema>

/** Chaîne vide → null (champs facultatifs envoyés à l'API). */
export function emptyToNull<T extends Record<string, unknown>>(values: T): { [K in keyof T]: T[K] | null } {
  const out = {} as { [K in keyof T]: T[K] | null }
  for (const key of Object.keys(values) as (keyof T)[]) {
    const value = values[key]
    out[key] = typeof value === 'string' && value.trim() === '' ? null : value
  }
  return out
}

export const clientProfileSchema = z.object({
  address: optionalText(255),
  city: optionalText(100),
  region: z.union([z.literal(''), z.enum(MADAGASCAR_REGIONS, { error: 'Région inconnue.' })]),
  postal_code: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{3}$/.test(v), 'Le code postal comporte 3 chiffres.'),
})

export const personalInfoSchema = z.object({
  first_name: nameSchema,
  last_name: nameSchema,
  phone: phoneSchema,
})

export const engineerProfileSchema = z.object({
  intervention_region: z.string().trim().max(60).optional(),
  capacity: z.coerce.number().int().min(1).max(100).optional(),
  specialization: optionalText(120),
  qualification: optionalText(120),
  years_experience: z.coerce
    .number({ error: 'Nombre attendu.' })
    .int('Nombre entier attendu.')
    .min(0, 'Valeur positive attendue.')
    .max(60, '60 ans maximum.'),
  registration_number: optionalText(50).refine(
    (v) => /^[\p{L}\p{N}\-/ .]*$/u.test(v),
    'Lettres, chiffres, tirets, points et barres obliques uniquement.',
  ),
  professional_address: optionalText(255),
  bio: optionalText(2000, true),
  availability: z.enum(['available', 'busy', 'unavailable']),
  availability_note: optionalText(500, true),
})
