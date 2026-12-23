function detachOpener(tab: Window): void {
  try {
    tab.opener = null
  } catch {
    // The window handle stays usable when the browser rejects this assignment.
  }
}

/**
 * Open a blank tab during the user click (before async work) to avoid popup blockers.
 * `noopener` must not be passed here: browsers still open the tab, but `window.open` returns null,
 * so the later navigation has no handle and a second open is blocked.
 */
export function preOpenBrowserTab(): Window | null {
  return window.open('about:blank', '_blank')
}

export function navigateBrowserTab(tab: Window | null | undefined, url: string): void {
  if (tab && !tab.closed) {
    tab.location.href = url
    detachOpener(tab)
    return
  }

  const opened = window.open(url, '_blank')
  if (opened) {
    detachOpener(opened)
    return
  }

  throw new Error('Pop-up blocked. Allow pop-ups to open the attachment.')
}

export function closeBrowserTab(tab: Window | null | undefined): void {
  if (tab && !tab.closed) {
    tab.close()
  }
}
