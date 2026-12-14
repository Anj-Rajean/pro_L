const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025'

interface Summary {
  ID: string
  Subject: string
  To: { Address: string }[]
  Created: string
}

/** Attend le dernier email reçu par `to` (optionnellement filtré par sujet) et renvoie les versions texte et HTML. */
export async function waitForEmail(
  to: string,
  subject?: RegExp,
  timeoutMs = 15_000,
): Promise<{ subject: string; text: string; html: string }> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=20`)
    const body = (await res.json()) as { messages: Summary[] }
    const match = body.messages.find((m) => !subject || subject.test(m.Subject))
    if (match) {
      const full = (await (await fetch(`${MAILPIT}/api/v1/message/${match.ID}`)).json()) as {
        Text: string
        HTML: string
      }
      return { subject: match.Subject, text: full.Text, html: full.HTML }
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  throw new Error(`Aucun email pour ${to}${subject ? ` (${subject.source})` : ''}`)
}

export function linkFrom(text: string, path: string): string {
  const match = new RegExp(`https?://[^\\s]+${path}#token=[A-Za-z0-9_-]+`).exec(text)
  if (!match) throw new Error(`Lien ${path} introuvable dans l'email`)
  const url = new URL(match[0])
  return url.pathname + url.hash
}
