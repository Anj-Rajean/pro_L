import {
  ChevronRight,
  BadgeCheck,
  BriefcaseBusiness,
  Building2,
  MapPin,
  Send,
  ShieldCheck,
  Wrench,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Avatar } from '@/components/ui/Avatar'
import { Button, buttonClass } from '@/components/ui/Button'
import { cardClass } from '@/components/ui/card'
import { cn } from '@/lib/cn'
import { AVAILABILITY_LABELS } from '@/lib/format'

import type { PublicEngineer } from './matchingTypes'

function Portrait({ name, large = false }: { name: string; large?: boolean }) {
  const parts = name.trim().split(/\s+/)
  return (
    <Avatar
      firstName={parts[0] ?? ''}
      lastName={parts.length > 1 ? (parts.at(-1) ?? '') : ''}
      size={large ? 'xl' : 'md'}
      className={large ? 'ring-surface shadow-sm ring-4' : ''}
    />
  )
}

function Verification() {
  return (
    <BadgeCheck
      aria-label="Compte vérifié"
      role="img"
      className="fill-accent stroke-surface inline-block size-[1.1em] shrink-0"
    />
  )
}

function Availability({ profile: p }: { profile: PublicEngineer }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium',
        p.availability === 'available' ? 'text-accent-hover' : 'text-label-2',
      )}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {AVAILABILITY_LABELS[p.availability] ?? p.availability}
    </span>
  )
}

export function ProfileRow({ profile: p, onOpen }: { profile: PublicEngineer; onOpen: () => void }) {
  return (
    <Link
      to={'?profil=' + encodeURIComponent(p.id)}
      onClick={onOpen}
      className="group hover:bg-fill/60 flex items-center gap-3 p-4 transition-colors focus-visible:-outline-offset-2 sm:gap-5 sm:p-5"
    >
      <Portrait name={p.name} />
      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <div className="text-headline group-hover:text-accent-hover flex items-center gap-1.5 font-semibold">
            <span className="[overflow-wrap:anywhere]">{p.name}</span>
            {p.verified && <Verification />}
          </div>
          <div className="text-label-2 text-footnote mt-1 flex flex-wrap gap-x-4 gap-y-1 [overflow-wrap:anywhere]">
            {(p.specialization || p.qualification) && <span>{p.specialization || p.qualification}</span>}
            {p.region && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5 shrink-0" aria-hidden />
                {p.region}
              </span>
            )}
            {Number.isFinite(p.years_experience) && p.years_experience > 0 && (
              <span>
                {p.years_experience} {p.years_experience === 1 ? 'an' : 'ans'} d’expérience
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-col sm:items-end">
          <Availability profile={p} />
          <span className="text-label-2 text-xs tabular-nums">
            {p.open_requests}/{p.capacity} demandes
          </span>
        </div>
      </div>
      <ChevronRight className="text-label-3 group-hover:text-accent size-5 shrink-0" aria-hidden />
    </Link>
  )
}

function Workload({ profile: p }: { profile: PublicEngineer }) {
  const remaining = Math.max(0, p.capacity - p.open_requests)
  const rate = p.capacity > 0 ? Math.min(1, p.open_requests / p.capacity) : 1
  return (
    <section className="border-separator rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Charge de travail</h3>
        <Availability profile={p} />
      </div>
      <div className="divide-separator text-label-2 my-4 grid grid-cols-2 divide-x text-sm">
        <p>
          Demandes en cours
          <strong className="text-label block text-xl tabular-nums">
            {p.open_requests} / {p.capacity}
          </strong>
        </p>
        <p className="pl-4">
          Capacité restante<strong className="text-label block text-xl tabular-nums">{remaining}</strong>
        </p>
      </div>
      <div
        role="progressbar"
        aria-label="Taux de charge"
        aria-valuenow={Math.round(rate * 100)}
        className="bg-fill h-2 overflow-hidden rounded-full"
      >
        <div
          className={cn(
            'h-full rounded-full',
            rate >= 1 ? 'bg-danger' : rate >= 0.8 ? 'bg-amber-500' : 'bg-accent',
          )}
          style={{ width: String(rate * 100) + '%' }}
        />
      </div>
    </section>
  )
}

const tabs = ['Présentation', 'Réalisations', 'Qualifications']
export function EngineerProfile({
  profile: p,
  onPresent,
}: {
  profile: PublicEngineer
  onPresent: () => void
}) {
  const [tab, setTab] = useState(0)
  const blocked = !p.verified
    ? 'Compte non vérifié'
    : p.open_requests >= p.capacity
      ? 'Capacité maximale atteinte'
      : p.availability !== 'available'
        ? 'Ingénieur indisponible'
        : null
  return (
    <article className={cn(cardClass, 'overflow-hidden [overflow-wrap:anywhere]')}>
      <div className="h-28 bg-[#104d47] bg-[url('/plan-ingenieur.svg')] bg-cover bg-center sm:h-36" />
      <header className="px-4 pb-5 sm:px-6">
        <div className="-mt-11 mb-3 flex flex-wrap items-end justify-between gap-3">
          <div className="bg-surface inline-flex rounded-full">
            <Portrait name={p.name} large />
          </div>
          <div className="pt-12 max-md:hidden">
            {blocked ? (
              <Button disabled>{blocked}</Button>
            ) : (
              <Link
                className={buttonClass('primary', 'md', 'text-sm')}
                to={'/demandes/nouvelle?engineer=' + p.id}
                onClick={(event) => {
                  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  onPresent()
                }}
              >
                <Send className="size-4" aria-hidden />
                Présenter mon projet
              </Link>
            )}
          </div>
        </div>
        <h1 className="text-title3 sm:text-title2 lg:text-title1 font-bold">
          {p.name} {p.verified && <Verification />}
        </h1>
        {(p.qualification || p.specialization) && (
          <p className="mt-1">
            {[...new Set([p.qualification, p.specialization].filter(Boolean))].join(' · ')}
          </p>
        )}
        <div className="text-label-2 mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {p.region && (
            <span className="flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden />
              {p.region}
            </span>
          )}
          {Number.isFinite(p.years_experience) && (
            <span className="flex items-center gap-1.5">
              <BriefcaseBusiness className="size-4" aria-hidden />
              {p.years_experience === 0
                ? 'Moins d’un an'
                : String(p.years_experience) + (p.years_experience === 1 ? ' an' : ' ans')}{' '}
              d’expérience
            </span>
          )}
          <Availability profile={p} />
        </div>
        <div className="mt-4 md:hidden">
          <Button fullWidth disabled={!!blocked} onClick={onPresent}>
            {blocked ?? 'Présenter mon projet'}
          </Button>
        </div>
      </header>
      <div
        className="border-separator flex border-y px-1 text-xs sm:px-3 sm:text-sm"
        role="tablist"
        aria-label="Profil de l’ingénieur"
      >
        {tabs.map((label, i) => (
          <button
            key={label}
            id={'profile-tab-' + String(i)}
            role="tab"
            aria-selected={tab === i}
            aria-controls="profile-content"
            tabIndex={tab === i ? 0 : -1}
            onClick={() => setTab(i)}
            onKeyDown={(e) => {
              const next = (
                {
                  ArrowRight: (i + 1) % tabs.length,
                  ArrowLeft: (i + tabs.length - 1) % tabs.length,
                  Home: 0,
                  End: tabs.length - 1,
                } as Record<string, number>
              )[e.key]
              if (next !== undefined) {
                e.preventDefault()
                setTab(next)
                document.getElementById('profile-tab-' + String(next))?.focus()
              }
            }}
            className={cn(
              'border-b-2 px-1 py-3 font-medium min-[400px]:px-2 sm:px-3',
              tab === i
                ? 'text-accent-hover border-accent'
                : 'text-label-2 hover:text-label border-transparent',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        id="profile-content"
        role="tabpanel"
        aria-labelledby={'profile-tab-' + String(tab)}
        className="grid gap-5 p-4 text-sm leading-relaxed sm:p-6"
      >
        {tab === 0 && (
          <>
            <Workload profile={p} />
            {p.bio && (
              <section>
                <h3 className="mb-1 text-base font-semibold">À propos</h3>
                <p className="text-label-2 whitespace-pre-line">{p.bio}</p>
              </section>
            )}
            {p.specialization && (
              <p>
                <Wrench className="text-accent mr-2 inline size-4" aria-hidden />
                <strong>Spécialité</strong> · {p.specialization}
              </p>
            )}
            {p.region && (
              <p>
                <MapPin className="text-accent mr-2 inline size-4" aria-hidden />
                <strong>Région d’intervention</strong> · {p.region}
              </p>
            )}
            {!p.bio && !p.specialization && !p.region && (
              <p className="text-label-2">
                Ce profil ne comporte pas encore de présentation professionnelle.
              </p>
            )}
          </>
        )}
        {tab === 1 && (
          <section className="py-7 text-center">
            <Building2 aria-hidden className="text-accent mx-auto mb-3 size-9" />
            <h3 className="text-base font-semibold">Aucune réalisation publiée</h3>
            <p className="text-label-2">Aucun chantier n’est visible sur ce profil pour le moment.</p>
          </section>
        )}
        {tab === 2 && (
          <>
            {p.qualification && (
              <section>
                <h3 className="font-semibold">Qualification professionnelle</h3>
                {p.qualification}
              </section>
            )}
            {p.specialization && (
              <section>
                <h3 className="font-semibold">Spécialité technique</h3>
                {p.specialization}
              </section>
            )}
            <section className="bg-fill rounded-lg p-4">
              <h3 className="font-semibold">
                {p.verified && <ShieldCheck aria-hidden className="text-accent mr-2 inline size-5" />}
                {p.verified ? 'Compte vérifié' : 'Compte non vérifié'}
              </h3>
              <p className="text-label-2 mt-1">
                La vérification du compte ne certifie pas les diplômes ou les qualifications déclarés.
              </p>
            </section>
          </>
        )}
      </div>
    </article>
  )
}
