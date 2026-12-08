import { ChevronRight } from 'lucide-react'
import { Fragment } from 'react'
import { Link } from 'react-router'

/** Fil d'Ariane ; le dernier élément est la page affichée. */
export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Fil d’Ariane" className="print:hidden">
      <ol className="text-footnote text-label-2 flex flex-wrap items-center gap-1">
        {items.map((item, index) => (
          <Fragment key={item.label}>
            {index ? (
              <li aria-hidden="true">
                <ChevronRight className="text-label-3 size-3.5" />
              </li>
            ) : null}
            <li>
              {item.to ? (
                <Link
                  to={item.to}
                  className="hover:text-accent inline-flex items-center hover:underline max-md:min-h-11"
                >
                  {item.label}
                </Link>
              ) : (
                <span aria-current="page" className="text-label font-medium">
                  {item.label}
                </span>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  )
}
