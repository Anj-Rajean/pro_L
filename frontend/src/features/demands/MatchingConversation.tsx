import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { Textarea } from '@/components/ui/Input'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'

interface Message {
  id: string
  author_id: string
  body: string
  created_at: string
}
export function MatchingConversation({ requestId, engineerId }: { requestId: string; engineerId: string }) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState('')
  const client = useQueryClient()
  const { user } = useAuth()
  const path = `/matching/discussions/${requestId}/${engineerId}`
  const messages = useQuery({
    queryKey: ['matching', 'messages', requestId, engineerId],
    enabled: open,
    queryFn: () => api<Message[]>(path),
  })
  const send = useMutation({
    mutationFn: () => api(path, { method: 'POST', body: { message } }),
    onSuccess: async () => {
      setMessage('')
      await client.invalidateQueries({ queryKey: ['matching', 'messages', requestId, engineerId] })
    },
  })
  return (
    <div className="my-4">
      <Button variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
        Échanger des précisions
      </Button>
      {open ? (
        <div className="flex flex-col gap-3">
          {messages.error || send.error ? <Alert>{errorMessage(messages.error ?? send.error)}</Alert> : null}
          <p>
            Cet échange est privé entre le client et cet ingénieur. Il ne confirme aucune prise en charge.
          </p>
          <ul>
            {messages.data?.map((row) => (
              <li key={row.id}>
                <strong>{row.author_id === user?.id ? 'Vous' : 'Votre interlocuteur'} : </strong>
                {row.body}
              </li>
            ))}
          </ul>
          <Textarea
            label="Votre message"
            minLength={20}
            maxLength={2000}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
          <Button disabled={message.trim().length < 20 || send.isPending} onClick={() => send.mutate()}>
            Envoyer le message
          </Button>
        </div>
      ) : null}
    </div>
  )
}
