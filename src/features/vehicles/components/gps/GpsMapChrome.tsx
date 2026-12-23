import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export function GpsMapFrame({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'relative isolate z-0 overflow-hidden rounded-lg border border-[var(--fms-strokes)] bg-[#f6f6f7]',
        className,
      )}
    >
      {children}
    </div>
  )
}

export function GpsMapMessage({
  children,
  tone = 'muted',
}: {
  children: ReactNode
  tone?: 'muted' | 'error'
}) {
  return (
    <div
      className={cn(
        'flex h-full min-h-[240px] items-center justify-center px-6 text-center text-sm',
        tone === 'error'
          ? 'text-[var(--fms-error-text)]'
          : 'text-[var(--fms-text-subheading)]',
      )}
    >
      {children}
    </div>
  )
}
