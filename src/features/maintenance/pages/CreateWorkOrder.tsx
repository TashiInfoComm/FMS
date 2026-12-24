import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Info, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  fetchMaintenanceTypes,
  fetchVehiclePartsByMaintenanceTypeId,
  fetchWorkshops,
} from '@/features/maintenance/lib/maintenance-masters-api'
import {
  fetchDriverAssignedVehicles,
  fetchSecretariatWorkOrderVehicles,
  submitWorkOrder,
  type SubmitWorkOrderServicePart,
  type SubmitWorkOrderWorkshop,
} from '@/features/maintenance/lib/work-orders-api'
import type { ApiRecord } from '@/features/user/lib/roles-api'
import { mapUserDetailFields } from '@/features/user/lib/users-api'
import { useUserStore } from '@/services/user-store'
import { SearchableAutocomplete } from '@/shared/components/SearchableAutocomplete'
import { PageHeader } from '@/shared/components/PageHeader'
import { useAccessControl } from '@/shared/hooks/useAccessControl'
import { resolveListReturnTo } from '@/shared/hooks/useListQueryState'
import { useRouteCrudPermissions } from '@/shared/hooks/useRouteCrudPermissions'
import { canShowDesignatedWorkOrderCreate } from '@/shared/lib/designated-mto-access'
import { showErrorToast, showSuccessToast } from '@/shared/lib/toast'

const OTHER_WORKSHOP_VALUE = '__other__'
const OTHER_SERVICE_PART_VALUE = '__other__'
const OTHER_SERVICE_PART_NOTES = 'Not in master list — typed by the driver'

type ServicePartDraft = {
  key: string
  servicePartId: string
  otherName: string
  unitPrice: string
}

function RequiredMark() {
  return <span className="text-[var(--fms-delete)]">*</span>
}

function designatedWorkOrderMessage(designationTypeName: string | undefined): string {
  const typeName = designationTypeName?.trim() ?? ''
  if (!typeName) return 'Creating a work order for a designated vehicle.'
  const article = /^[aeiou]/i.test(typeName) ? 'an' : 'a'
  return `Creating a work order for ${article} ${typeName} vehicle.`
}

function emptyServicePart(): ServicePartDraft {
  return {
    key: `part-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    servicePartId: '',
    otherName: '',
    unitPrice: '',
  }
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function parseUnitPrice(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return parsed
}

export default function CreateWorkOrder() {
  const navigate = useNavigate()
  const location = useLocation()
  const listReturnTo = resolveListReturnTo(location.state, '/maintenance/work-orders')
  const queryClient = useQueryClient()
  const crud = useRouteCrudPermissions('/maintenance/work-orders')
  const { apiRoleName, role } = useAccessControl()
  const user = useUserStore((state) => state.user)
  const useDesignatedVehicles =
    canShowDesignatedWorkOrderCreate(apiRoleName, user) ||
    canShowDesignatedWorkOrderCreate(role, user)
  const canCreateWorkOrder = crud.canCreate || useDesignatedVehicles
  const [maintenanceTypeId, setMaintenanceTypeId] = useState('')
  const [vehicleId, setVehicleId] = useState('')
  const [serviceParts, setServiceParts] = useState<ServicePartDraft[]>([emptyServicePart()])
  const [workshopId, setWorkshopId] = useState('')
  const [workshopName, setWorkshopName] = useState('')
  const [workshopOwnerEmail, setWorkshopOwnerEmail] = useState('')

  const profileRecord = useMemo((): ApiRecord | null => {
    if (user && typeof user === 'object' && !Array.isArray(user)) {
      return user as ApiRecord
    }
    return null
  }, [user])

  const profile = useMemo(
    () => (profileRecord ? mapUserDetailFields(profileRecord) : null),
    [profileRecord],
  )

  const driverId = useMemo(() => {
    if (profile?.id && profile.id !== '-') return profile.id
    if (profileRecord) {
      const rawId = profileRecord.id ?? profileRecord.user_id ?? profileRecord.uuid
      if (typeof rawId === 'string' && rawId.trim()) return rawId.trim()
    }
    return ''
  }, [profile?.id, profileRecord])

  const vehiclesQuery = useQuery({
    queryKey: useDesignatedVehicles
      ? ['maintenance', 'secretariat-vehicles', 'FUEL,HYBRID']
      : ['maintenance', 'driver-vehicles', driverId],
    queryFn: () =>
      useDesignatedVehicles
        ? fetchSecretariatWorkOrderVehicles()
        : fetchDriverAssignedVehicles(driverId),
    enabled: useDesignatedVehicles
      ? !crud.isResolved || canCreateWorkOrder
      : Boolean(driverId) && (!crud.isResolved || canCreateWorkOrder),
    staleTime: 60_000,
  })

  const maintenanceTypesQuery = useQuery({
    queryKey: ['maintenance', 'maintenance-types'],
    queryFn: fetchMaintenanceTypes,
    staleTime: 60_000,
  })

  const vehiclePartsQuery = useQuery({
    queryKey: ['maintenance', 'vehicle-parts', maintenanceTypeId],
    queryFn: () => fetchVehiclePartsByMaintenanceTypeId(maintenanceTypeId),
    enabled: Boolean(maintenanceTypeId),
    staleTime: 60_000,
  })

  const workshopsQuery = useQuery({
    queryKey: ['maintenance', 'workshops'],
    queryFn: fetchWorkshops,
    enabled: useDesignatedVehicles && (!crud.isResolved || canCreateWorkOrder),
    staleTime: 60_000,
  })

  const maintenanceTypes = maintenanceTypesQuery.data ?? []
  const vehiclePartOptions = vehiclePartsQuery.data ?? []
  const workshopOptions = workshopsQuery.data ?? []
  const vehicleOptions = vehiclesQuery.data ?? []
  const selectedVehicle = vehicleOptions.find((option) => option.value === vehicleId)
  const selectedWorkshop = workshopOptions.find((option) => option.value === workshopId)
  const usingOtherWorkshop = workshopId === OTHER_WORKSHOP_VALUE
  const designatedNote = useDesignatedVehicles
    ? {
        message: designatedWorkOrderMessage(selectedVehicle?.designationTypeName),
        vehicleLabel: selectedVehicle?.label,
        officialName: selectedVehicle?.officialName,
      }
    : null

  useEffect(() => {
    if (vehicleId || vehiclesQuery.isLoading) return
    if (vehicleOptions.length === 1) {
      setVehicleId(vehicleOptions[0].value)
    }
  }, [vehicleId, vehicleOptions, vehiclesQuery.isLoading])

  useEffect(() => {
    setServiceParts([emptyServicePart()])
  }, [maintenanceTypeId])

  const updateServicePart = (key: string, next: ServicePartDraft) => {
    setServiceParts((prev) => prev.map((row) => (row.key === key ? next : row)))
  }

  const addServicePart = () => {
    setServiceParts((prev) => [...prev, emptyServicePart()])
  }

  const removeServicePart = (key: string) => {
    setServiceParts((prev) =>
      prev.length <= 1 ? prev : prev.filter((row) => row.key !== key),
    )
  }

  const submitMutation = useMutation({
    mutationFn: submitWorkOrder,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['maintenance-work-orders'] })
      showSuccessToast('Maintenance requisition submitted successfully.')
      navigate('/maintenance/work-orders')
    },
    onError: (error) => {
      showErrorToast(error, 'Failed to submit work order')
    },
  })

  const resolveWorkshopPayload = (): SubmitWorkOrderWorkshop | null => {
    if (!useDesignatedVehicles) return null
    if (usingOtherWorkshop) {
      const name = workshopName.trim()
      const email = workshopOwnerEmail.trim()
      if (!name || !email) return null
      return { workshop_name: name, workshop_owner_email: email }
    }
    if (!workshopId) return null
    return { workshop_id: workshopId }
  }

  const handleSubmit = () => {
    if (crud.isResolved && !canCreateWorkOrder) return
    if (!useDesignatedVehicles && !driverId) {
      showErrorToast('Driver profile is not available.')
      return
    }
    if (!vehicleId) {
      showErrorToast(
        useDesignatedVehicles
          ? 'Please select a Secretariat vehicle.'
          : 'Please select an assigned vehicle.',
      )
      return
    }
    if (!maintenanceTypeId) {
      showErrorToast('Please select a maintenance type.')
      return
    }
    if (serviceParts.some((row) => !row.servicePartId)) {
      showErrorToast('Please select a service or part for each row.')
      return
    }
    if (serviceParts.some((row) => row.servicePartId === OTHER_SERVICE_PART_VALUE && !row.otherName.trim())) {
      showErrorToast('Please enter the service or part name.')
      return
    }

    const masterIds = serviceParts
      .map((row) => row.servicePartId)
      .filter((id) => id !== OTHER_SERVICE_PART_VALUE)
    if (new Set(masterIds).size !== masterIds.length) {
      showErrorToast('Each service or part can be added only once.')
      return
    }

    if (useDesignatedVehicles && serviceParts.some((row) => parseUnitPrice(row.unitPrice) == null)) {
      showErrorToast('Please enter a price for each service or part.')
      return
    }

    const servicesAndParts: SubmitWorkOrderServicePart[] = serviceParts.map((row) => {
      const isOther = row.servicePartId === OTHER_SERVICE_PART_VALUE
      const match = vehiclePartOptions.find((option) => option.value === row.servicePartId)
      const item: SubmitWorkOrderServicePart = {
        name: isOther ? row.otherName.trim() : (match?.label ?? row.servicePartId),
        quantity: 1,
      }
      if (isOther) item.notes = OTHER_SERVICE_PART_NOTES
      if (useDesignatedVehicles) {
        item.unit_price = parseUnitPrice(row.unitPrice) ?? 0
      }
      return item
    })
    if (servicesAndParts.length === 0) {
      showErrorToast('Please add at least one service or part.')
      return
    }

    let workshop: SubmitWorkOrderWorkshop | undefined
    if (useDesignatedVehicles) {
      const resolved = resolveWorkshopPayload()
      if (!resolved) {
        showErrorToast(
          usingOtherWorkshop
            ? 'Please enter the workshop name and owner email.'
            : 'Please select a workshop.',
        )
        return
      }
      if (
        'workshop_owner_email' in resolved &&
        !isValidEmail(resolved.workshop_owner_email)
      ) {
        showErrorToast('Please enter a valid workshop owner email.')
        return
      }
      workshop = resolved
    }

    submitMutation.mutate({
      vehicleId,
      maintenanceTypeId,
      servicesAndParts,
      workshop,
    })
  }

  if (crud.isResolved && !canCreateWorkOrder) {
    return (
      <section className="space-y-5">
        <PageHeader title="Maintenance Requisition" />
        <p className="text-sm text-[var(--fms-text-subheading)]">
          You do not have permission to create work orders.
        </p>
      </section>
    )
  }

  const vehicleFieldUnavailable = !useDesignatedVehicles && !driverId
  const partsDisabled = !maintenanceTypeId || vehiclePartsQuery.isLoading

  return (
    <section className="space-y-5">
      <PageHeader
        title="Maintenance Requisition"
        subtitle="Apply work order for vehicle maintenance"
      />

      <Card className="border border-[var(--fms-strokes)] bg-white">
        <CardContent className="space-y-3">
          <h2 className="text-base font-semibold text-[var(--fms-text-header)]">
            Maintenance Details
          </h2>

          {designatedNote ? (
            <div className="flex items-start gap-3 rounded-xl border border-[#bfdbfe] bg-[#eff6ff] px-4 py-3 text-sm text-[#1e40af]">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <div className="min-w-0 space-y-1">
                <p className="font-medium">{designatedNote.message}</p>
                {designatedNote.vehicleLabel || designatedNote.officialName ? (
                  <p className="text-[#1e3a8a]">
                    {[designatedNote.vehicleLabel, designatedNote.officialName]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>
                {useDesignatedVehicles ? 'Vehicle Number' : 'Assigned Vehicle'}{' '}
                <RequiredMark />
              </Label>
              {vehicleFieldUnavailable ? (
                <Input
                  readOnly
                  value=""
                  placeholder="Driver profile not available"
                  className="bg-[#f8f8f9] text-[var(--fms-text-header)]"
                />
              ) : vehiclesQuery.isLoading ? (
                <Input
                  readOnly
                  value=""
                  placeholder="Loading vehicles…"
                  className="bg-[#f8f8f9] text-[var(--fms-text-header)]"
                />
              ) : vehiclesQuery.isError ? (
                <Input
                  readOnly
                  value=""
                  placeholder="Could not load vehicles"
                  className="bg-[#f8f8f9] text-[var(--fms-text-header)]"
                />
              ) : vehicleOptions.length === 0 ? (
                <Input
                  readOnly
                  value=""
                  placeholder={
                    useDesignatedVehicles
                      ? 'No Secretariat vehicles found'
                      : 'No assigned vehicles found'
                  }
                  className="bg-[#f8f8f9] text-[var(--fms-text-header)]"
                />
              ) : (
                <SearchableAutocomplete
                  value={vehicleId}
                  onChange={setVehicleId}
                  options={vehicleOptions}
                  loading={vehiclesQuery.isLoading}
                  disabled={vehicleOptions.length === 0}
                  placeholder="Select vehicle"
                  searchPlaceholder="Search vehicle…"
                  emptyMessage="No vehicles found."
                />
              )}
            </div>

            <div className="space-y-2">
              <Label>
                Maintenance Type <RequiredMark />
              </Label>
              <select
                value={maintenanceTypeId}
                onChange={(event) => setMaintenanceTypeId(event.target.value)}
                disabled={maintenanceTypesQuery.isLoading}
                className="flex h-8 w-full rounded-lg border border-[var(--fms-strokes)] bg-white px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <option value="">
                  {maintenanceTypesQuery.isLoading
                    ? 'Loading maintenance types…'
                    : maintenanceTypesQuery.isError
                      ? 'Could not load maintenance types'
                      : 'Select type'}
                </option>
                {maintenanceTypes.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <Label>
              Service and parts <RequiredMark />
            </Label>
            {serviceParts.map((item, index) => {
              const usingOther = item.servicePartId === OTHER_SERVICE_PART_VALUE
              return (
                <Card
                  key={item.key}
                  className="border border-[var(--fms-strokes)] bg-[#fafafa] shadow-none"
                >
                  <CardContent className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-[var(--fms-text-header)]">
                        Service / part {index + 1}
                      </p>
                      {serviceParts.length > 1 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-[var(--fms-delete)]"
                          onClick={() => removeServicePart(item.key)}
                        >
                          <Trash2 className="mr-1 h-4 w-4" />
                          Remove
                        </Button>
                      ) : null}
                    </div>
                    <div
                      className={
                        useDesignatedVehicles
                          ? 'grid gap-4 md:grid-cols-[minmax(0,1fr)_10rem]'
                          : 'grid gap-4'
                      }
                    >
                      <div className="space-y-2">
                        <Label>Service / Part</Label>
                        <select
                          value={item.servicePartId}
                          onChange={(event) => {
                            const nextId = event.target.value
                            const match = vehiclePartOptions.find(
                              (option) => option.value === nextId,
                            )
                            updateServicePart(item.key, {
                              ...item,
                              servicePartId: nextId,
                              otherName:
                                nextId === OTHER_SERVICE_PART_VALUE ? item.otherName : '',
                              unitPrice:
                                useDesignatedVehicles && match && match.unitPrice > 0
                                  ? String(match.unitPrice)
                                  : nextId === OTHER_SERVICE_PART_VALUE
                                    ? item.unitPrice
                                    : '',
                            })
                          }}
                          disabled={partsDisabled}
                          className="flex h-8 w-full rounded-lg border border-[var(--fms-strokes)] bg-white px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <option value="">
                            {!maintenanceTypeId
                              ? 'Select maintenance type first'
                              : vehiclePartsQuery.isLoading
                                ? 'Loading service and parts…'
                                : vehiclePartsQuery.isError
                                  ? 'Could not load service and parts'
                                  : 'Select service / part'}
                          </option>
                          {vehiclePartOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.code ? `${option.label} (${option.code})` : option.label}
                            </option>
                          ))}
                          <option value={OTHER_SERVICE_PART_VALUE}>Others</option>
                        </select>
                      </div>
                      {useDesignatedVehicles ? (
                        <div className="space-y-2">
                          <Label>
                            Price <RequiredMark />
                          </Label>
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(event) =>
                              updateServicePart(item.key, {
                                ...item,
                                unitPrice: event.target.value,
                              })
                            }
                            placeholder="Enter price"
                            className="bg-white"
                          />
                        </div>
                      ) : null}
                    </div>
                    {usingOther ? (
                      <div className="space-y-2">
                        <Label>
                          Service / part name <RequiredMark />
                        </Label>
                        <Input
                          value={item.otherName}
                          onChange={(event) =>
                            updateServicePart(item.key, {
                              ...item,
                              otherName: event.target.value,
                            })
                          }
                          placeholder="Enter service or part name"
                        />
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              )
            })}
          </div>

          <Button type="button" size="sm" onClick={addServicePart} disabled={!maintenanceTypeId}>
            <Plus className="mr-1 h-4 w-4" />
            Add New
          </Button>

          {useDesignatedVehicles ? (
            <div className="space-y-3 rounded-xl border border-[var(--fms-strokes)] bg-[#fafafa] p-4">
              <h3 className="text-sm font-semibold text-[var(--fms-text-header)]">
                Workshop details
              </h3>
              <div className="space-y-2">
                <Label>
                  Workshop <RequiredMark />
                </Label>
                <SearchableAutocomplete
                  value={workshopId}
                  onChange={(value) => {
                    setWorkshopId(value)
                    if (value !== OTHER_WORKSHOP_VALUE) {
                      setWorkshopName('')
                      setWorkshopOwnerEmail('')
                    }
                  }}
                  options={[
                    ...workshopOptions.map((option) => ({
                      value: option.value,
                      label: option.label,
                      description: [option.email, option.contactNumber]
                        .filter(Boolean)
                        .join(' · '),
                      searchText: [option.label, option.email, option.contactNumber]
                        .filter(Boolean)
                        .join(' '),
                    })),
                    {
                      value: OTHER_WORKSHOP_VALUE,
                      label: 'Other workshop',
                      searchText: 'other workshop',
                    },
                  ]}
                  loading={workshopsQuery.isLoading}
                  disabled={workshopsQuery.isLoading}
                  placeholder={
                    workshopsQuery.isLoading
                      ? 'Loading workshops…'
                      : workshopsQuery.isError
                        ? 'Could not load workshops'
                        : 'Select workshop'
                  }
                  searchPlaceholder="Search workshop…"
                  emptyMessage="No workshops found."
                />
              </div>

              {selectedWorkshop ? (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Email</Label>
                    <Input
                      readOnly
                      value={selectedWorkshop.email || '—'}
                      className="bg-[#f8f8f9] text-[var(--fms-text-header)]"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Contact number</Label>
                    <Input
                      readOnly
                      value={selectedWorkshop.contactNumber || '—'}
                      className="bg-[#f8f8f9] text-[var(--fms-text-header)]"
                    />
                  </div>
                </div>
              ) : null}

              {usingOtherWorkshop ? (
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>
                      Workshop name <RequiredMark />
                    </Label>
                    <Input
                      value={workshopName}
                      onChange={(event) => setWorkshopName(event.target.value)}
                      placeholder="Enter workshop name"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>
                      Workshop owner email <RequiredMark />
                    </Label>
                    <Input
                      type="email"
                      value={workshopOwnerEmail}
                      onChange={(event) => setWorkshopOwnerEmail(event.target.value)}
                      placeholder="Enter workshop owner email"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="destructive"
          className="bg-[var(--fms-delete)] text-white hover:bg-[var(--fms-delete)]/90"
          asChild
        >
          <Link to={listReturnTo}>Close</Link>
        </Button>
        <Button
          type="button"
          onClick={handleSubmit}
          disabled={submitMutation.isPending}
        >
          {submitMutation.isPending ? 'Submitting…' : 'Submit Request'}
        </Button>
      </div>
    </section>
  )
}
