import { Ellipsis, ClipboardCheck, Undo2, Trash2 } from 'lucide-react'
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown'
import { Button } from '@/components/ui/Button'
import { Alert } from '@/components/ui/States'
import { errorMessage } from '@/lib/forms'
import { keys, useApiMutation } from '../business/queries'
import type { Quote } from '../business/types'

export function QuoteReview({
  quote,
  disabled,
  onDelete,
}: {
  quote: Quote
  disabled: boolean
  onDelete: () => void
}) {
  const state = quote.review_state ?? 'brouillon'
  const review = useApiMutation<Quote, string>(
    (next) => ({ path: `/quotes/${quote.id}/review`, method: 'POST', body: { state: next } }),
    { setData: (result) => keys.quote(result.id), invalidate: [keys.quoteLists] },
  )
  const busy = disabled || review.isPending
  const items: DropdownItem[] = [
    state === 'brouillon'
      ? {
          label: 'Commencer la vérification',
          icon: <ClipboardCheck className="size-4" />,
          disabled: busy,
          onSelect: () => review.mutate('verification'),
        }
      : {
          label: 'Revenir au brouillon',
          icon: <Undo2 className="size-4" />,
          disabled: busy,
          onSelect: () => review.mutate('brouillon'),
        },
    {
      label: 'Supprimer le brouillon',
      icon: <Trash2 className="size-4" />,
      destructive: true,
      separated: true,
      disabled: review.isPending,
      onSelect: onDelete,
    },
  ]
  return (
    <>
      {state === 'verification' && (
        <Button size="sm" disabled={busy} onClick={() => review.mutate('pret')}>
          Marquer prêt à transmettre
        </Button>
      )}
      <Dropdown
        floating
        label="Actions du brouillon"
        trigger={<Ellipsis className="size-5" />}
        items={items}
      />
      {review.error && <Alert>{errorMessage(review.error)}</Alert>}
    </>
  )
}
