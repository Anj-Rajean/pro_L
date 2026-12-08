import { useState } from 'react'
import { useSearchParams } from 'react-router'

/**
 * Paramètres de l'adresse modifiables par des champs. Le routeur met l'adresse à jour avec un
 * léger retard : la valeur saisie est affichée aussitôt, sinon une frappe rapide perdrait des lettres.
 */
export function useUrlParams(): [URLSearchParams, (edit: (params: URLSearchParams) => void) => void] {
  const [url, setUrl] = useSearchParams()
  const [draft, setDraft] = useState<string | null>(null)
  if (draft !== null && draft === url.toString()) setDraft(null)
  const params = draft === null ? url : new URLSearchParams(draft)
  const update = (edit: (params: URLSearchParams) => void) => {
    const next = new URLSearchParams(params)
    edit(next)
    setDraft(next.toString())
    setUrl(next, { replace: true, preventScrollReset: true })
  }
  return [params, update]
}
