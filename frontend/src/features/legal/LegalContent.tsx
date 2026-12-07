import { Link } from 'react-router'

import { parseInline, type Block } from './markdown'

const linkClass = 'text-accent underline underline-offset-2 hover:text-accent-hover'

function InlineText({ text }: { text: string }) {
  return parseInline(text).map((part, i) => {
    if (part.kind === 'bold')
      return (
        <strong key={i} className="text-label font-semibold">
          {part.text}
        </strong>
      )
    if (part.kind === 'link')
      return part.href.startsWith('/') ? (
        <Link key={i} to={part.href} className={linkClass}>
          {part.text}
        </Link>
      ) : (
        <a key={i} href={part.href} rel="noopener noreferrer" className={linkClass}>
          {part.text}
        </a>
      )
    return part.text
  })
}

/** Corps d'un document juridique. `anchors` : titres ciblables (une seule fois par page). */
export function LegalContent({ blocks, anchors = true }: { blocks: Block[]; anchors?: boolean }) {
  return (
    <div className="text-body text-label-2 flex flex-col gap-4 leading-relaxed wrap-break-word">
      {blocks.map((block, i) => {
        if (block.kind === 'heading') {
          const Tag = block.level === 2 ? 'h2' : 'h3'
          return (
            <Tag
              key={i}
              id={anchors ? block.id : undefined}
              tabIndex={anchors ? -1 : undefined}
              className={
                block.level === 2
                  ? 'text-title3 text-label mt-8 scroll-mt-28 font-semibold outline-none first:mt-0 print:break-after-avoid'
                  : 'text-headline text-label mt-2 scroll-mt-28 font-semibold outline-none print:break-after-avoid'
              }
            >
              {block.text}
            </Tag>
          )
        }
        if (block.kind === 'list')
          return (
            <ul key={i} className="flex list-disc flex-col gap-1.5 pl-5">
              {block.items.map((item, j) => (
                <li key={j}>
                  <InlineText text={item} />
                </li>
              ))}
            </ul>
          )
        return (
          <p key={i}>
            <InlineText text={block.text} />
          </p>
        )
      })}
    </div>
  )
}
