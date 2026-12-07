import { ChevronDown, Download, FileText, Printer } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'

import { Brand } from '@/components/layout/Brand'
import { Footer } from '@/components/layout/Footer'
import { PublicHeader } from '@/components/layout/PublicHeader'
import { Badge } from '@/components/ui/Badge'
import { Button, buttonClass } from '@/components/ui/Button'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, EmptyState, ErrorState } from '@/components/ui/States'
import { API_BASE } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'

import { ContactDetails } from './ContactDetails'
import { VERSION_STATUS } from './labels'
import { LegalContent } from './LegalContent'
import { parseMarkdown, type Block } from './markdown'
import { useLegalDocument, useLegalVersions } from './queries'
import type { LegalVersion } from './types'

type Heading = Extract<Block, { kind: 'heading' }>

/** Section affichée sous l'en-tête, et avancement de la lecture (barre décorative). */
function useReading(headings: Heading[]) {
  const [active, setActive] = useState<string | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const root = document.documentElement
      const max = root.scrollHeight - window.innerHeight
      const ratio = max > 0 ? Math.min(1, window.scrollY / max) : 0
      if (bar.current) bar.current.style.transform = `scaleX(${ratio})`
      const passed = headings.filter((h) => {
        const top = document.getElementById(h.id)?.getBoundingClientRect().top
        return top !== undefined && top <= 160
      })
      // En bas de page, les derniers titres ne peuvent plus atteindre le haut de l'écran.
      const atEnd = max > 0 && ratio >= 0.999
      setActive((atEnd ? headings.at(-1) : (passed.at(-1) ?? headings[0]))?.id ?? null)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [headings])
  return { active, bar }
}

function Contents({
  headings,
  active,
  onNavigate,
}: {
  headings: Heading[]
  active: string | null
  onNavigate?: () => void
}) {
  return (
    <ol className="flex flex-col">
      {headings.map((h) => (
        <li key={h.id}>
          <a
            href={`#${h.id}`}
            onClick={onNavigate}
            aria-current={active === h.id ? 'location' : undefined}
            className={cn(
              'text-footnote block border-l-2 py-1.5 pl-3 transition-colors max-lg:py-3',
              active === h.id
                ? 'border-accent text-accent-hover font-semibold'
                : 'border-separator text-label-2 hover:text-label',
            )}
          >
            {h.text}
          </a>
        </li>
      ))}
    </ol>
  )
}

function Versions({ document }: { document: LegalVersion }) {
  const versions = useLegalVersions(document.code, true)
  if (!versions.data || versions.data.length < 2) return null
  return (
    <section aria-labelledby="versions" className="border-separator mt-12 border-t pt-8 print:hidden">
      <h2 id="versions" className="text-headline mb-3 font-semibold">
        Versions du document
      </h2>
      <ul className="flex flex-col gap-1">
        {versions.data.map((v) => (
          <li key={v.version}>
            <Link
              to={`/legal/${document.code}/versions/${v.version}`}
              aria-current={v.version === document.version ? 'page' : undefined}
              className="hover:bg-fill text-body rounded-control flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-2"
            >
              <span className="font-medium">Version {v.version}</span>
              <span className="text-label-2">{formatDate(v.effective_at)}</span>
              <Badge tone={VERSION_STATUS[v.status].tone}>{VERSION_STATUS[v.status].label}</Badge>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function DocumentView({ document: doc }: { document: LegalVersion }) {
  const blocks = useMemo(() => parseMarkdown(doc.content), [doc.content])
  const headings = useMemo(
    () => blocks.filter((b): b is Heading => b.kind === 'heading' && b.level === 2),
    [blocks],
  )
  const { active, bar } = useReading(headings)
  const { hash } = useLocation()
  const mobile = useRef<HTMLDetailsElement>(null)
  const side = useRef<HTMLElement>(null)
  // Le sommaire latéral suit la lecture quand il est plus haut que l'écran.
  useEffect(() => {
    const nav = side.current
    const link = nav?.querySelector<HTMLElement>('[aria-current]')
    if (nav && link) nav.scrollTop = link.offsetTop - nav.clientHeight / 2
  }, [active])
  // Lien direct vers un article : le contenu arrive après le chargement de la page.
  useEffect(() => {
    if (hash) window.document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView()
  }, [hash, doc.id])

  return (
    <>
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-50 h-0.5 print:hidden">
        <div ref={bar} className="bg-accent h-full origin-left scale-x-0" />
      </div>
      <header className="max-w-[52rem]">
        <Brand className="mb-8" />
        <h1 className="text-title2 sm:text-title1 font-bold text-balance">{doc.title}</h1>
        <p className="text-body text-label-2 mt-3">
          Version {doc.version}
          {' · '}
          {doc.status === 'SCHEDULED' ? 'Entrera en vigueur le ' : 'En vigueur depuis le '}
          {formatDate(doc.effective_at)}
        </p>
        <div className="mt-5 flex flex-wrap gap-2 print:hidden">
          <a
            href={`${API_BASE}/legal/documents/${doc.code}/pdf?version=${doc.version}`}
            download
            className={buttonClass('secondary')}
          >
            <Download className="size-4" aria-hidden="true" />
            Télécharger en PDF
          </a>
          <Button
            variant="secondary"
            icon={<Printer className="size-4" aria-hidden="true" />}
            onClick={() => window.print()}
          >
            Imprimer
          </Button>
        </div>
        {doc.is_current ? null : (
          <div className="mt-6">
            <Alert tone="info">
              {doc.status === 'SCHEDULED'
                ? 'Cette version n’est pas encore en vigueur. '
                : 'Cette version n’est plus en vigueur. '}
              <Link to={`/legal/${doc.code}`} className="font-semibold underline">
                Lire la version actuelle
              </Link>
            </Alert>
          </div>
        )}
      </header>
      <div className="mt-10 lg:grid lg:grid-cols-[15rem_minmax(0,52rem)] lg:gap-12">
        {headings.length > 1 ? (
          <div className="print:hidden">
            <details
              ref={mobile}
              className="group rounded-card border-separator bg-surface mb-8 border lg:hidden"
            >
              <summary className="text-body flex min-h-12 cursor-pointer list-none items-center justify-between px-4 font-semibold">
                Sommaire
                <ChevronDown
                  className="size-4.5 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <nav aria-label="Sommaire du document" className="px-4 pb-4">
                <Contents
                  headings={headings}
                  active={active}
                  onNavigate={() => mobile.current?.removeAttribute('open')}
                />
              </nav>
            </details>
            <nav
              ref={side}
              aria-label="Sommaire"
              className="sticky top-28 hidden max-h-[calc(100dvh-8rem)] overflow-y-auto lg:block"
            >
              <Contents headings={headings} active={active} />
            </nav>
          </div>
        ) : null}
        <div className="min-w-0 lg:col-start-2">
          <article>
            <LegalContent blocks={blocks} />
          </article>
          <Versions document={doc} />
          <section
            aria-labelledby="contact-iolty"
            className="border-separator mt-12 border-t pt-8 print:hidden"
          >
            <h2 id="contact-iolty" className="text-headline mb-3 font-semibold">
              Une question sur ce document ?
            </h2>
            <ContactDetails />
          </section>
        </div>
      </div>
    </>
  )
}

/** Document juridique public : version en vigueur ou version demandée. */
export function LegalPage() {
  const { code = 'terms', version } = useParams()
  const query = useLegalDocument(code, version)
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main
        id="contenu"
        className="mx-auto w-full max-w-6xl flex-1 px-4 pt-28 pb-16 sm:px-6 lg:px-10 lg:pt-36 print:pt-0"
      >
        {query.isPending ? (
          <PageSkeleton />
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : query.data ? (
          <DocumentView key={query.data.id} document={query.data} />
        ) : (
          <>
            <h1 className="sr-only">Document non publié</h1>
            <EmptyState
              icon={<FileText className="size-6" aria-hidden="true" />}
              title="Ce document n’est pas publié"
              description="Il sera consultable ici dès sa validation. Pour toute question, contactez IOLTY."
              action={
                <Link to="/contact" className={buttonClass('secondary')}>
                  Contacter IOLTY
                </Link>
              }
            />
          </>
        )}
      </main>
      <div className="print:hidden">
        <Footer />
      </div>
    </div>
  )
}
