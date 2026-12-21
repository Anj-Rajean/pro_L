import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/States'
import { errorMessage } from '@/lib/forms'
import { keys, useApiMutation } from '../business/queries'
import type { Quote } from '../business/types'

export function QuoteReview({ quote, disabled }: { quote: Quote; disabled: boolean }) {
  const state = quote.review_state ?? 'brouillon'
  const review = useApiMutation<Quote, string>(
    (next) => ({ path: `/quotes/${quote.id}/review`, method: 'POST', body: { state: next } }),
    { setData: (result) => keys.quote(result.id), invalidate: [keys.quoteLists] },
  )
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>
        {state === 'pret'
          ? 'Prêt à être transmis'
          : state === 'verification'
            ? 'Vérification interne'
            : 'Brouillon'}
      </span>
      {state !== 'pret' && (
        <Button
          variant="secondary"
          disabled={disabled || review.isPending}
          onClick={() => review.mutate(state === 'brouillon' ? 'verification' : 'pret')}
        >
          {state === 'brouillon' ? 'Commencer la vérification' : 'Marquer prêt à transmettre'}
        </Button>
      )}
      {state !== 'brouillon' && (
        <Button
          variant="plain"
          disabled={disabled || review.isPending}
          onClick={() => review.mutate('brouillon')}
        >
          Revenir au brouillon
        </Button>
      )}
      {review.error && <Alert>{errorMessage(review.error)}</Alert>}
    </div>
  )
}
