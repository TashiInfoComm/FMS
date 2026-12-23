/** Audit resource types, ordered with Users first. `name` is sent as `resource_type`. */
export const AUDIT_RESOURCE_TYPES = [
  { name: 'User', label: 'Users' },
  { name: 'Role', label: 'Roles' },
  { name: 'Menu', label: 'Menus' },
  { name: 'UserOrgScope', label: 'User Org Scope' },
  { name: 'NDISession', label: 'NDI Session' },
  { name: 'Citizen', label: 'Citizens' },
  { name: 'Vehicle', label: 'Vehicles' },
  { name: 'VehicleAgencyAssignment', label: 'Vehicle Agency Assignment' },
  { name: 'DesignatedOfficial', label: 'Designated Official' },
  { name: 'VehicleTransferLog', label: 'Vehicle Transfer Log' },
  { name: 'VehicleDocument', label: 'Vehicle Document' },
  { name: 'FuelQuotaRequest', label: 'Fuel Quota Request' },
  { name: 'FuelLog', label: 'Fuel Log' },
  { name: 'VehicleDriverAssignment', label: 'Vehicle Driver Assignment' },
  { name: 'DriverLicenseAssignment', label: 'Driver License Assignment' },
  { name: 'AgencyLoanRequest', label: 'Agency Loan Request' },
  { name: 'WorkOrder', label: 'Work Order' },
  { name: 'ParkingWorkflowDefinition', label: 'Parking Workflow Definition' },
  { name: 'ParkingWorkflowLevel', label: 'Parking Workflow Level' },
] as const

export type AuditResourceTypeName = (typeof AUDIT_RESOURCE_TYPES)[number]['name']

export function auditResourceTypeLabel(name: string | null | undefined): string {
  const match = AUDIT_RESOURCE_TYPES.find((item) => item.name === name)
  return match?.label ?? (name?.trim() || 'Audit event')
}

export function parseAuditResourceType(value: string | null): AuditResourceTypeName {
  const match = AUDIT_RESOURCE_TYPES.find((item) => item.name === value || item.label === value)
  return match?.name ?? AUDIT_RESOURCE_TYPES[0].name
}
