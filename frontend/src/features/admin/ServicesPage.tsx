import { zodResolver } from '@hookform/resolvers/zod'
import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { PageHeader } from '@/components/ui/Settings'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { applyApiErrors } from '@/lib/forms'

import { formatAr, QUOTE_UNITS } from '../business/labels'
import { keys, useAdminServices, useApiMutation } from '../business/queries'
import type { Service } from '../business/types'
import { QuoteSettingsSection } from './QuoteSettingsSection'

const serviceSchema = z.object({
  designation: z.string().trim().min(1, 'Ce champ est obligatoire.').max(160, '160 caractères au maximum.'),
  category: z.string().trim().min(1, 'Ce champ est obligatoire.').max(60, '60 caractères au maximum.'),
  unit: z.enum(QUOTE_UNITS),
  unit_price: z.number({ error: 'Nombre attendu.' }).min(0, 'Prix positif.').max(1e12, 'Trop grand.'),
  active: z.boolean(),
})
type ServiceForm = z.infer<typeof serviceSchema>

function ServiceDialog({ service, onClose }: { service: Service | null; onClose: () => void }) {
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState } = useForm<ServiceForm>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      designation: service?.designation ?? '',
      category: service?.category ?? '',
      unit: (service?.unit ?? 'u') as ServiceForm['unit'],
      unit_price: service?.unit_price ?? 0,
      active: service?.active ?? true,
    },
  })
  const save = useApiMutation<Service, ServiceForm>(
    (body) =>
      service
        ? { path: `/admin/services/${service.id}`, method: 'PUT', body }
        : { path: '/admin/services', method: 'POST', body },
    { invalidate: [keys.adminServices, keys.services] },
  )
  const e = formState.errors
  const submit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await save.mutateAsync(values)
      notify(service ? 'Prestation modifiée.' : 'Prestation créée.')
      onClose()
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['designation', 'category', 'unit', 'unit_price']))
    }
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={service ? 'Modifier la prestation' : 'Nouvelle prestation'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="service-form" loading={formState.isSubmitting}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="service-form" onSubmit={(ev) => void submit(ev)} noValidate className="flex flex-col gap-4">
        {general ? <Alert>{general}</Alert> : null}
        <Input label="Désignation" required error={e.designation?.message} {...register('designation')} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Catégorie" required error={e.category?.message} {...register('category')} />
          <Select
            label="Unité"
            options={QUOTE_UNITS.map((u) => ({ value: u, label: u }))}
            error={e.unit?.message}
            {...register('unit')}
          />
          <Input
            label="Prix indicatif (Ar)"
            type="number"
            step="0.01"
            min={0}
            error={e.unit_price?.message}
            {...register('unit_price', { valueAsNumber: true })}
          />
        </div>
        <Checkbox label="Proposée aux ingénieurs dans les devis" {...register('active')} />
      </form>
    </Dialog>
  )
}

export function ServicesPage() {
  const query = useAdminServices()
  const [editing, setEditing] = useState<Service | null | 'new'>(null)
  const columns: Column<Service>[] = [
    { key: 'designation', header: 'Désignation', cell: (s) => s.designation },
    { key: 'category', header: 'Catégorie', cell: (s) => s.category, hideBelow: 'md' },
    {
      key: 'price',
      header: 'Prix indicatif',
      cell: (s) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatAr(s.unit_price)} / {s.unit}
        </span>
      ),
    },
    {
      key: 'active',
      header: 'État',
      cell: (s) => (s.active ? <Badge tone="success">Active</Badge> : <Badge>Archivée</Badge>),
      hideBelow: 'sm',
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (s) => (
        <Button
          size="sm"
          variant="plain"
          icon={<Pencil className="size-4" aria-hidden="true" />}
          aria-label={`Modifier ${s.designation}`}
          onClick={() => setEditing(s)}
        />
      ),
    },
  ]
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Catalogue des prestations"
        description="Prestations proposées aux ingénieurs pour composer les devis. Les prix sont indicatifs et modifiables ligne par ligne."
        actions={
          <Button
            variant="emphasis"
            icon={<Plus className="size-4" aria-hidden="true" />}
            onClick={() => setEditing('new')}
          >
            Nouvelle prestation
          </Button>
        }
      />
      <QuoteSettingsSection />
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <DataTable
          caption="Prestations"
          columns={columns}
          rows={query.data}
          rowKey={(s) => s.id}
          loading={query.isPending}
        />
      )}
      {editing ? (
        <ServiceDialog service={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  )
}
