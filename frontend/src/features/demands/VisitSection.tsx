import { useQuery } from '@tanstack/react-query'
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Badge } from '@/components/ui/Badge'
import { Button, buttonClass } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { formatDate, formatDateTime, today } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { keys, useApiMutation } from '../business/queries'
import type { DemandDetail, Person } from '../business/types'
import { PersonDetailsButton } from './PersonDetailsButton'

type Booking = {
  request_id: string
  reference: string
  title: string
  address: string
  city: string
  project_id: string | null
  client: Person
  engineer: Person
  planned_at: string
  end_at: string
  completed_at: string | null
  editable: boolean
}
type Agenda = {
  server_now: string
  days: {
    date: string
    working: boolean
    bookings: Booking[]
    slots: { starts_at: string; ends_at: string; available: boolean; reason: string | null }[]
  }[]
}
const hour = (at: string) =>
  new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Indian/Antananarivo',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(at))
const shiftDay = (date: string, count: number) => {
  const d = new Date(`${date}T12:00:00+03:00`)
  d.setUTCDate(d.getUTCDate() + count)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Indian/Antananarivo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

/** Le rendez-vous, le lieu et les participants restent visibles sur chaque onglet. */
export function VisitHighlights({ demand }: { demand: DemandDetail }) {
  return (
    <section
      aria-label="Rendez-vous et personnes du dossier"
      className="border-accent/20 bg-accent/5 rounded-card grid gap-5 border p-5 md:grid-cols-3"
    >
      <div>
        <p className="text-label-2 text-footnote flex items-center gap-2">
          <CalendarDays className="size-4" />
          Visite du terrain
        </p>
        <p className="text-headline mt-1 font-semibold">
          {demand.visit_planned_at ? formatDateTime(demand.visit_planned_at) : 'À programmer'}
        </p>
        <Badge tone={demand.visit_completed_at ? 'success' : 'neutral'}>
          {demand.visit_completed_at
            ? 'Visite terminée'
            : demand.study_available
              ? 'Relevés à renseigner'
              : demand.visit_planned_at
                ? 'Visite programmée'
                : 'En attente'}
        </Badge>
      </div>
      <div>
        <p className="text-label-2 text-footnote flex items-center gap-2">
          <MapPin className="size-4" />
          Lieu de la visite
        </p>
        <p className="text-body mt-1 font-semibold">{demand.address}</p>
        <p className="text-body">
          {demand.city}
          {demand.region ? ` · ${demand.region}` : ''}
        </p>
      </div>
      <div className="flex flex-col items-start">
        <p className="text-footnote text-label-2">Personnes à contacter</p>
        <PersonDetailsButton requestId={demand.id} person={demand.client} kind="client" />
        {demand.engineer ? (
          <PersonDetailsButton requestId={demand.id} person={demand.engineer} kind="engineer" />
        ) : (
          <p className="text-body text-label-2">Ingénieur en attente d’affectation</p>
        )}
      </div>
    </section>
  )
}

export function VisitSection({ demand, editable }: { demand: DemandDetail; editable: boolean }) {
  const { notify } = useToast()
  const [start, setStart] = useState(today)
  const [selected, setSelected] = useState<string | null>(null)
  const [target, setTarget] = useState<Booking | null>(null)
  const [booking, setBooking] = useState<Booking | null>(null)
  const [cancel, setCancel] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const canPlan = editable && !demand.visit_completed_at
  const agenda = useQuery({
    queryKey: ['visit-agenda', demand.id, start],
    queryFn: () => api<Agenda>(`/demands/${demand.id}/visit/availability`, { query: { start, days: 7 } }),
    enabled: canPlan,
    refetchInterval: 30000,
  })
  const plan = useApiMutation<DemandDetail, { id: string; at: string | null }>(
    ({ id, at }) => ({ path: `/demands/${id}/visit`, method: 'PUT', body: { planned_at: at } }),
    { setData: (d) => keys.demand(d.id), invalidate: [keys.demandLists, ['visit-agenda']] },
  )
  const send = (id: string, at: string | null) => {
    setError(null)
    return plan
      .mutateAsync({ id, at })
      .then(() => {
        setSelected(null)
        setCancel(null)
        setBooking(null)
        notify(at ? 'Visite enregistrée. Le client est prévenu.' : 'Visite annulée. Le client est prévenu.')
      })
      .catch((e: unknown) => {
        setError(errorMessage(e))
        void agenda.refetch()
      })
  }
  return (
    <SettingsSection
      padded
      title="Visite technique"
      description="Agenda à l’heure de Madagascar · lundi–samedi, 8 h–12 h et 14 h–17 h · visites de 2 heures · hors jours fériés."
    >
      <div className="flex flex-col gap-5">
        {error && !selected && !cancel ? <Alert>{error}</Alert> : null}
        {demand.visit_completed_at ? (
          <Alert tone="success">
            Visite terminée le {formatDateTime(demand.visit_completed_at)}. Les relevés du terrain sont
            enregistrés dans l’étude.
          </Alert>
        ) : null}
        {demand.study_available && editable ? (
          <Link to={`?onglet=etude`} className={buttonClass('secondary')}>
            Renseigner les relevés et l’étude
          </Link>
        ) : null}
        {canPlan ? (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <Input
                label="Afficher les visites à partir du"
                type="date"
                value={start}
                onChange={(e) => {
                  if (e.target.value) setStart(e.target.value)
                }}
              />
              <Button
                variant="secondary"
                aria-label="Semaine précédente"
                onClick={() => setStart(shiftDay(start, -7))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="secondary"
                aria-label="Semaine suivante"
                onClick={() => setStart(shiftDay(start, 7))}
              >
                <ChevronRight className="size-4" />
              </Button>
              {demand.visit_planned_at ? (
                <Button variant="destructive-plain" onClick={() => setCancel(demand.id)}>
                  Annuler la visite
                </Button>
              ) : null}
            </div>
            <p className="text-footnote text-label-2">
              Sélectionnez un créneau libre puis confirmez. Cliquez sur un rendez-vous occupé pour retrouver
              le dossier, le client et ses actions.
            </p>
            {agenda.isPending ? (
              <p role="status">Chargement de l’agenda…</p>
            ) : agenda.isError ? (
              <ErrorState error={agenda.error} onRetry={() => void agenda.refetch()} />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {agenda.data.days.map((day) => (
                  <section
                    key={day.date}
                    className="border-separator rounded-card flex flex-col gap-3 border p-4"
                    aria-label={`Visites du ${formatDate(day.date)}`}
                  >
                    <h3 className="text-headline font-semibold">
                      {new Intl.DateTimeFormat('fr-FR', {
                        timeZone: 'Indian/Antananarivo',
                        weekday: 'long',
                        day: 'numeric',
                        month: 'short',
                      }).format(new Date(`${day.date}T12:00:00+03:00`))}
                    </h3>
                    {!day.working ? (
                      <p className="text-label-2 text-body">Fermé : dimanche ou jour férié.</p>
                    ) : null}
                    {day.bookings.map((b) => (
                      <button
                        key={b.request_id}
                        type="button"
                        onClick={() => setBooking(b)}
                        className="bg-warning-soft border-warning/30 rounded-control border p-3 text-left"
                      >
                        <span className="text-footnote font-semibold">
                          {b.completed_at
                            ? 'Terminée'
                            : b.request_id === demand.id
                              ? 'Cette visite'
                              : 'Occupé'}{' '}
                          · {hour(b.planned_at)}–{hour(b.end_at)}
                        </span>
                        <span className="text-body mt-1 block font-semibold">
                          {b.reference} · {b.title}
                        </span>
                        <span className="text-footnote mt-1 block">
                          {b.client.first_name} {b.client.last_name} · {b.city}
                        </span>
                      </button>
                    ))}
                    {day.working ? (
                      <div className="flex flex-wrap gap-2" aria-label="Créneaux libres">
                        {day.slots
                          .filter(
                            (s) =>
                              s.available &&
                              new Date(s.starts_at).getTime() !==
                                new Date(demand.visit_planned_at ?? '').getTime(),
                          )
                          .map((slot) => (
                            <Button
                              key={slot.starts_at}
                              size="sm"
                              variant="secondary"
                              disabled={
                                slot.starts_at === demand.visit_planned_at ||
                                new Date(slot.starts_at).getTime() ===
                                  new Date(demand.visit_planned_at ?? '').getTime()
                              }
                              onClick={() => {
                                setTarget(null)
                                setSelected(slot.starts_at)
                              }}
                            >
                              <Clock3 className="size-3" />
                              {hour(slot.starts_at)}–{hour(slot.ends_at)}
                            </Button>
                          ))}
                        {!day.slots.some((s) => s.available) ? (
                          <p className="text-footnote text-label-2">Aucun créneau libre à venir.</p>
                        ) : null}
                      </div>
                    ) : null}
                  </section>
                ))}
              </div>
            )}
          </>
        ) : !demand.visit_planned_at && !demand.visit_completed_at ? (
          <p className="text-body text-label-2">L’ingénieur responsable programmera le rendez-vous.</p>
        ) : null}
      </div>
      <Dialog
        size="side"
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={
          target
            ? `Reporter la visite ${target.reference}`
            : demand.visit_planned_at
              ? 'Reporter la visite'
              : 'Planifier la visite'
        }
        footer={
          <Button
            loading={plan.isPending}
            onClick={() => {
              if (selected) void send(target?.request_id ?? demand.id, selected)
            }}
          >
            Confirmer le créneau
          </Button>
        }
      >
        {selected ? (
          <p className="text-headline font-semibold">{formatDateTime(selected)} · 2 heures</p>
        ) : null}
        <p className="text-body mt-3">
          {target?.address ?? demand.address}, {target?.city ?? demand.city}
        </p>
        <p className="text-label-2 text-body mt-2">Le client sera prévenu du rendez-vous.</p>
        {error ? <Alert>{error}</Alert> : null}
      </Dialog>
      <Dialog
        size="side"
        open={booking !== null}
        onClose={() => setBooking(null)}
        title={booking?.title ?? 'Rendez-vous'}
        description={
          booking
            ? `${booking.reference} · ${formatDateTime(booking.planned_at)}–${hour(booking.end_at)}`
            : ''
        }
      >
        {booking ? (
          <div className="flex flex-col gap-4">
            <p className="text-headline font-semibold">
              {booking.address}, {booking.city}
            </p>
            <PersonDetailsButton requestId={booking.request_id} person={booking.client} kind="client" />
            <PersonDetailsButton requestId={booking.request_id} person={booking.engineer} kind="engineer" />
            <Link
              className={buttonClass('secondary')}
              to={`/demandes/${booking.request_id}?onglet=visite`}
              onClick={() => setBooking(null)}
            >
              Ouvrir le dossier
            </Link>
            {booking.project_id ? (
              <Link className={buttonClass('secondary')} to={`/projets/${booking.project_id}`}>
                Ouvrir le projet
              </Link>
            ) : null}
            {booking.editable ? (
              <div>
                <p className="text-headline mb-3 font-semibold">Reporter vers un créneau libre</p>
                <div className="flex max-h-56 flex-wrap gap-2 overflow-auto">
                  {agenda.data?.days.flatMap((day) =>
                    day.slots
                      .filter(
                        (slot) =>
                          slot.available &&
                          !day.bookings.some(
                            (b) =>
                              b.request_id !== booking.request_id &&
                              new Date(b.planned_at) < new Date(slot.ends_at) &&
                              new Date(b.end_at) > new Date(slot.starts_at),
                          ),
                      )
                      .map((slot) => (
                        <Button
                          key={slot.starts_at}
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setTarget(booking)
                            setBooking(null)
                            setSelected(slot.starts_at)
                          }}
                        >
                          {formatDate(slot.starts_at)} · {hour(slot.starts_at)}
                        </Button>
                      )),
                  )}
                </div>
              </div>
            ) : null}
            {booking.editable ? (
              <Button
                variant="destructive-plain"
                onClick={() => {
                  setCancel(booking.request_id)
                  setBooking(null)
                }}
              >
                Annuler ce rendez-vous
              </Button>
            ) : null}
          </div>
        ) : null}
      </Dialog>
      <ConfirmDialog
        open={cancel !== null}
        onClose={() => setCancel(null)}
        title="Annuler la visite ?"
        description="Le client sera prévenu. Vous pourrez sélectionner un autre créneau."
        confirmLabel="Annuler la visite"
        destructive
        onConfirm={() => {
          if (cancel) return send(cancel, null)
        }}
      >
        {error ? <Alert>{error}</Alert> : null}
      </ConfirmDialog>
    </SettingsSection>
  )
}
