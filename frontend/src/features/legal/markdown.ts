/**
 * Markdown restreint des documents juridiques, identique à celui du serveur
 * (backend/app/legal/markdown.py). Le résultat est affiché en éléments React : jamais en HTML.
 */
export type Block =
  | { kind: 'heading'; level: 2 | 3; text: string; id: string }
  | { kind: 'p'; text: string }
  | { kind: 'list'; items: string[] }

export type Inline = { kind: 'text' | 'bold'; text: string } | { kind: 'link'; text: string; href: string }

const SAFE_URL = /^(https:\/\/|mailto:|tel:|\/(?!\/))[^\s"'<>\\]*$/

function slug(text: string): string {
  const article = /^Article (\d+)/i.exec(text)
  if (article) return `article-${article[1]}`
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export function parseMarkdown(content: string): Block[] {
  const blocks: Block[] = []
  const ids = new Map<string, number>()
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'p', text: paragraph.join(' ') })
    paragraph = []
  }
  for (const raw of content.split('\n')) {
    const line = raw.trim()
    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    const item = /^[-*]\s+(.+)$/.exec(line)
    if (heading) {
      flush()
      const text = heading[2] ?? ''
      const base = slug(text) || 'section'
      const seen = ids.get(base) ?? 0
      ids.set(base, seen + 1)
      // Le titre de la page est le seul h1 : « # » et « ## » donnent tous deux un h2.
      blocks.push({
        kind: 'heading',
        level: heading[1]?.length === 3 ? 3 : 2,
        text,
        id: seen ? `${base}-${seen + 1}` : base,
      })
    } else if (item) {
      flush()
      const last = blocks.at(-1)
      if (last?.kind === 'list') last.items.push(item[1] ?? '')
      else blocks.push({ kind: 'list', items: [item[1] ?? ''] })
    } else if (line) {
      paragraph.push(line)
    } else {
      flush()
    }
  }
  flush()
  return blocks
}

export function parseInline(text: string): Inline[] {
  const parts: Inline[] = []
  const pattern = /\*\*(.+?)\*\*|\[([^\]]*)\]\(([^)\s]*)\)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push({ kind: 'text', text: text.slice(last, match.index) })
    const href = match[3]
    if (match[1] !== undefined) parts.push({ kind: 'bold', text: match[1] })
    else if (href !== undefined && SAFE_URL.test(href))
      parts.push({ kind: 'link', text: match[2] ?? '', href })
    else parts.push({ kind: 'text', text: match[0] })
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) })
  return parts
}
