import { CONTACT } from './labels'

const link = 'text-accent inline-flex min-h-8 items-center hover:underline max-md:min-h-11'

export function ContactDetails() {
  return (
    <dl className="text-body grid gap-x-6 gap-y-1 sm:grid-cols-[6rem_1fr] sm:items-center">
      <dt className="text-label-2">Email</dt>
      <dd>
        <a href={`mailto:${CONTACT.email}`} className={link}>
          {CONTACT.email}
        </a>
      </dd>
      <dt className="text-label-2">Téléphone</dt>
      <dd>
        <a href={`tel:${CONTACT.phone.replace(/\s/g, '')}`} className={link}>
          {CONTACT.phone}
        </a>
      </dd>
      <dt className="text-label-2">Pays</dt>
      <dd>{CONTACT.country}</dd>
    </dl>
  )
}
