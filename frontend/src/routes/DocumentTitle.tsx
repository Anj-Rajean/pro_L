import { useEffect } from 'react'
import { useLocation } from 'react-router'

const DEFAULT_TITLE = 'IOLTY — Gestion intelligente de vos projets de construction'

/**
 * Titre de l'onglet : `data-page-title` si la page en fournit un, sinon son <h1>.
 * Une seule règle pour toutes les pages, y compris celles dont le titre arrive avec les données.
 */
export function DocumentTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    const update = () => {
      const title =
        document.querySelector<HTMLElement>('[data-page-title]')?.dataset.pageTitle ??
        document.querySelector('h1')?.textContent.trim()
      const next = pathname === '/' || !title ? DEFAULT_TITLE : `${title} · IOLTY`
      if (document.title !== next) document.title = next
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: ['data-page-title'],
    })
    return () => observer.disconnect()
  }, [pathname])
  return null
}
