import type { ReactNode } from 'react'

import mailIcon from '@/assets/ndi-mail.svg'
import phoneIcon from '@/assets/ndi-phone.svg'
import scanIcon from '@/assets/ndi-scan.svg'
import { Card, CardContent } from '@/components/ui/card'
import { NdiQrCodePanel } from '@/features/auth/components/NdiQrCodePanel'
import { NdiVideoGuideButton } from '@/features/auth/components/NdiVideoGuideButton'
import { useNdiProofRequestQr } from '@/features/auth/hooks/useNdiProofRequestQr'
import {
  NDI_APP_STORE_BADGE_URL,
  NDI_APP_STORE_URL,
  NDI_GOOGLE_PLAY_BADGE_URL,
  NDI_GOOGLE_PLAY_URL,
  NDI_SUPPORT_EMAIL,
  NDI_SUPPORT_PHONE,
} from '@/features/auth/lib/ndi-wallet-links'
import type { NdiProofIntent, NdiProofRequestResult } from '@/features/auth/lib/ndi-proof-request-api'

type NdiWalletScanCardProps = {
  intent: NdiProofIntent
  heading: ReactNode
  /** Shown below the `md` breakpoint. Falls back to `heading`. */
  mobileHeading?: ReactNode
  footer: ReactNode
}

function isOpenableUri(value: string) {
  return /^[a-z][a-z0-9+.-]*:/i.test(value.trim())
}

/** Prefer the API deeplink (`bhutanndi://` or https). Fall back to the proof URL when it can be opened. */
function walletDeepLink(result: NdiProofRequestResult | undefined) {
  if (!result) return undefined
  const deepLink = result.deepLinkUrl?.trim() ?? ''
  if (deepLink && isOpenableUri(deepLink)) return deepLink
  const qrValue = result.qrValue.trim()
  if (qrValue && isOpenableUri(qrValue) && !qrValue.startsWith('{')) return qrValue
  return undefined
}

export function NdiWalletScanCard({
  intent,
  heading,
  mobileHeading,
  footer,
}: NdiWalletScanCardProps) {
  const { data } = useNdiProofRequestQr(intent)
  const walletUrl = walletDeepLink(data)

  return (
    <Card className="flex h-full min-h-0 w-full max-w-[590px] flex-col gap-0 overflow-hidden rounded-xl border border-[var(--fms-strokes)] bg-[#F8F8F8] py-0 shadow-sm">
      <CardContent className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto overscroll-y-contain px-6 py-[30px]">
        <p className="text-center text-lg font-semibold text-[var(--fms-text-header)] md:hidden">
          {mobileHeading ?? heading}
        </p>
        <p className="hidden text-center text-lg font-semibold text-[var(--fms-text-header)] md:block">
          {heading}
        </p>

        <div className="mt-[30px] flex w-full justify-center md:hidden">
          {walletUrl ? (
            <a
              href={walletUrl}
              className="inline-flex h-[50px] w-full max-w-[300px] items-center justify-center rounded-md bg-[#5AC994] px-4 text-base font-semibold text-white"
            >
              Open Bhutan NDI Wallet
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex h-[50px] w-full max-w-[300px] cursor-wait items-center justify-center rounded-md bg-[#5AC994] px-4 text-base font-semibold text-white opacity-70"
            >
              Open Bhutan NDI Wallet
            </button>
          )}
        </div>

        <div className="mt-[30px]">
          <NdiQrCodePanel intent={intent} />
        </div>

        <ol className="mt-[30px] max-w-sm list-decimal space-y-2 pl-5 text-base text-[#A1A0A0]">
          <li>Open Bhutan NDI wallet</li>
          <li>
            Tap the scan button{' '}
            <img
              src={scanIcon}
              alt=""
              className="mx-0.5 inline-block h-4 w-4 align-text-bottom"
            />{' '}
            located on the menu bar and scan the QR code
          </li>
        </ol>

        <div className="mt-[30px]">
          <NdiVideoGuideButton />
        </div>

        <p className="mt-[30px] text-center text-base text-[#A1A0A0]">
          Don&apos;t have the Bhutan NDI Wallet?{' '}
          <a
            href={NDI_GOOGLE_PLAY_URL}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-[var(--fms-ndi-text)]"
          >
            Download Now!
          </a>
        </p>

        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-3">
          <a
            href={NDI_GOOGLE_PLAY_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="Download Bhutan NDI from Google Play"
          >
            <img
              src={NDI_GOOGLE_PLAY_BADGE_URL}
              alt="Get it on Google Play"
              className="h-9 w-auto"
            />
          </a>
          <a
            href={NDI_APP_STORE_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="Download Bhutan NDI from App Store"
          >
            <img
              src={NDI_APP_STORE_BADGE_URL}
              alt="Download on the App Store"
              className="h-9 w-auto"
            />
          </a>
        </div>

        <div className="mt-[30px] space-y-2.5 text-center">
          <p className="text-base font-medium text-[#5AC994]">Get Support</p>
          <div className="flex flex-wrap items-center justify-center gap-6 text-sm text-[var(--fms-text-subheading)]">
            <a
              href={`mailto:${NDI_SUPPORT_EMAIL}`}
              className="inline-flex items-center gap-2 hover:text-[var(--fms-text-header)]"
            >
              <img src={mailIcon} alt="" className="h-4 w-4" />
              {NDI_SUPPORT_EMAIL}
            </a>
            <a
              href={`tel:${NDI_SUPPORT_PHONE}`}
              className="inline-flex items-center gap-2 hover:text-[var(--fms-text-header)]"
            >
              <img src={phoneIcon} alt="" className="h-4 w-4" />
              {NDI_SUPPORT_PHONE}
            </a>
          </div>
        </div>

        <div className="mt-[30px] w-full">{footer}</div>
      </CardContent>
    </Card>
  )
}
