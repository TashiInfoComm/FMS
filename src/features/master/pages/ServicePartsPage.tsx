import { fetchMaintenanceTypes } from '@/features/maintenance/lib/maintenance-masters-api'
import { RelatedMasterCrudPage } from '@/features/master/components/RelatedMasterCrudPage'

/** Route: `/master/service-parts`. CRUD for `/master/vehicle-parts`, with maintenance type chosen from that master. */
export function ServicePartsPage() {
  return (
    <RelatedMasterCrudPage
      config={{
        title: 'Service and parts',
        subtitle: 'Manage service and parts records and configurations',
        route: '/master/service-parts',
        apiPath: '/master/vehicle-parts',
        queryKey: 'master-vehicle-parts',
        entityLabel: 'Service and parts',
        relatedLabel: 'Maintenance type',
        relatedColumn: 'Maintenance type',
        relatedField: 'maintenance_type_id',
        relatedObjectKeys: ['maintenance_type', 'maintenanceType'],
        relatedIdKeys: ['maintenance_type_id', 'maintenanceTypeId'],
        fetchOptions: async () => {
          const options = await fetchMaintenanceTypes()
          return options.map((option) => ({ value: option.value, label: option.label }))
        },
      }}
    />
  )
}
