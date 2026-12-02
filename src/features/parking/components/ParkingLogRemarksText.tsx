const REMARKS_PREVIEW_LENGTH = 48

export function isLongParkingLogRemarks(value: string): boolean {
  const text = value.trim()
  return text.length > REMARKS_PREVIEW_LENGTH || text.includes('\n')
}

export function ParkingLogRemarksText({
  notes,
  onOpen,
}: {
  notes?: string
  onOpen: (notes: string) => void
}) {
  const text = notes?.trim() ?? ''
  if (!text) {
    return <span className="text-[var(--fms-text-subheading)]">—</span>
  }

  if (!isLongParkingLogRemarks(text)) {
    return <span className="text-[var(--fms-text-header)]">{text}</span>
  }

  const preview = text.replace(/\s+/g, ' ').slice(0, REMARKS_PREVIEW_LENGTH)

  return (
    <button
      type="button"
      className="max-w-[16rem] truncate text-left text-[var(--fms-primary)] underline-offset-2 hover:underline"
      title="View remarks"
      onClick={() => onOpen(text)}
    >
      {preview}…
    </button>
  )
}
