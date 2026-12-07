import { forwardRef, type InputHTMLAttributes } from 'react'
import { Link } from 'react-router'

import { Checkbox } from '@/components/ui/Checkbox'
import { Skeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'

import type { useLegalDocument } from './queries'

interface TermsFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  terms: ReturnType<typeof useLegalDocument>
  error?: string | undefined
}

const link = 'text-accent font-medium underline'

/** Acceptation des conditions à la création d'un compte, liée à la version affichée. */
export const TermsField = forwardRef<HTMLInputElement, TermsFieldProps>(function TermsField(
  { terms, error, ...rest },
  ref,
) {
  if (terms.isPending) return <Skeleton className="h-11 w-full" />
  if (terms.isError)
    return (
      <ErrorState
        title="Impossible de charger les conditions d’utilisation"
        error={terms.error}
        onRetry={() => void terms.refetch()}
      />
    )
  if (!terms.data)
    return (
      <Alert tone="info">
        Les conditions générales d’utilisation ne sont pas encore publiées. Votre accord vous sera demandé
        dans l’application dès leur publication.
      </Alert>
    )
  return (
    <div className="flex flex-col gap-2">
      <Checkbox
        ref={ref}
        label={
          <>
            J’ai lu et j’accepte les{' '}
            <Link to={`/legal/terms/versions/${terms.data.version}`} className={link} target="_blank">
              Conditions générales d’utilisation
            </Link>{' '}
            d’IOLTY.
          </>
        }
        error={error}
        {...rest}
      />
      <p className="text-footnote text-label-2 pl-8">
        Voir aussi la{' '}
        <Link to="/legal/privacy" className={link} target="_blank">
          politique de confidentialité
        </Link>
        .
      </p>
    </div>
  )
})
