import { createHash, createHmac } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32Decode(input: string): Buffer {
  const clean = input.replace(/[\s=]/g, '').toUpperCase()
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const char of clean) {
    const index = ALPHABET.indexOf(char)
    if (index < 0) throw new Error('Clé base32 invalide')
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export function totpAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return code.toString().padStart(6, '0')
}

export const currentStep = () => Math.floor(Date.now() / 30_000)

// Derniers pas utilisés, partagés entre les processus de test (le serveur refuse le rejeu d'un code).
const USED_FILE = join(import.meta.dirname, '..', '.totp-steps.json')
const keyOf = (secret: string) => createHash('sha256').update(secret).digest('hex').slice(0, 16)

function readUsed(): Record<string, number> {
  return existsSync(USED_FILE) ? (JSON.parse(readFileSync(USED_FILE, 'utf8')) as Record<string, number>) : {}
}

/** Code valide jamais encore utilisé pour ce secret (attend le pas suivant si besoin : anti-rejeu). */
export async function freshCode(secret: string): Promise<string> {
  let step = currentStep()
  const last = readUsed()[keyOf(secret)]
  if (last !== undefined && step <= last) {
    await new Promise((resolve) => setTimeout(resolve, (last + 1) * 30_000 - Date.now() + 250))
    step = currentStep()
  }
  writeFileSync(USED_FILE, JSON.stringify({ ...readUsed(), [keyOf(secret)]: step }), { mode: 0o600 })
  return totpAt(secret, step)
}
