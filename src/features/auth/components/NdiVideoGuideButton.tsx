import playIcon from '@/assets/ndi-play.svg?raw'

const NDI_VIDEO_GUIDE_URL = 'https://www.youtube.com/@BhutanNDI'

export function NdiVideoGuideButton() {
  const handleOpenVideoGuide = () => {
    window.open(NDI_VIDEO_GUIDE_URL, '_blank', 'noopener,noreferrer')
  }

  return (
    <button
      type="button"
      onClick={handleOpenVideoGuide}
      className="group inline-flex h-9 cursor-pointer items-center rounded-full border-[3px] border-[var(--fms-ndi-text)] bg-transparent px-4 text-sm font-medium text-[var(--fms-ndi-text)] transition-colors hover:bg-[var(--fms-ndi-text)] hover:text-white"
    >
      Watch video guide
      <span
        aria-hidden
        className="ml-2 inline-flex h-4 w-4 [&>svg]:h-full [&>svg]:w-full"
        dangerouslySetInnerHTML={{ __html: playIcon }}
      />
    </button>
  )
}
