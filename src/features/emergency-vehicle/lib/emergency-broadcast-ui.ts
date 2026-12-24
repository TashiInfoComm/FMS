import type { EmergencyBroadcastStatus } from '@/features/emergency-vehicle/lib/emergency-broadcast-types'

const STATUS_LABELS: Record<EmergencyBroadcastStatus, string> = {
  broadcasted: 'Broadcasted',
  active: 'Active',
  deployed: 'Deployed',
  closed: 'Closed',
  cancelled: 'Cancelled',
}

const STATUS_STYLES: Record<EmergencyBroadcastStatus, { pill: string }> = {
  broadcasted: {
    pill: 'bg-[#dbeafe] text-[#1d4ed8]',
  },
  active: {
    pill: 'bg-[#dbeafe] text-[#1d4ed8]',
  },
  deployed: {
    pill: 'bg-[#d0fae5] text-[#007a55]',
  },
  closed: {
    pill: 'bg-[#e5e7eb] text-[#374151]',
  },
  cancelled: {
    pill: 'bg-[#fee2e2] text-[#b91c1c]',
  },
}

export function formatEmergencyBroadcastStatusLabel(
  status: EmergencyBroadcastStatus,
  statusLabel?: string,
): string {
  const trimmed = statusLabel?.trim()
  if (trimmed) return trimmed
  return STATUS_LABELS[status]
}

export function emergencyBroadcastStatusStyles(status: EmergencyBroadcastStatus) {
  return STATUS_STYLES[status]
}

/** Fuel level enum sent on emergency deploy (`opening_fuel_level`). */
export const EMERGENCY_DEPLOY_FUEL_LEVEL_OPTIONS = [
  { value: 'FULL', label: 'Full' },
  { value: 'THREE_QUARTER', label: '3/4' },
  { value: 'HALF', label: '1/2' },
  { value: 'QUARTER', label: '1/4' },
  { value: 'EMPTY', label: 'Empty' },
] as const

export type EmergencyDeployFuelLevel =
  (typeof EMERGENCY_DEPLOY_FUEL_LEVEL_OPTIONS)[number]['value']

export function isEmergencyDeployFuelLevel(
  value: string,
): value is EmergencyDeployFuelLevel {
  return EMERGENCY_DEPLOY_FUEL_LEVEL_OPTIONS.some((option) => option.value === value)
}

export function formatEmergencyDeployFuelLevelLabel(value: string): string {
  const normalized = value.trim().toUpperCase()
  const match = EMERGENCY_DEPLOY_FUEL_LEVEL_OPTIONS.find(
    (option) => option.value === normalized,
  )
  if (match) return match.label
  if (!normalized) return '—'
  return normalized
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}
