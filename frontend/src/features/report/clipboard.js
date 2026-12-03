/**
 * Copy text to the clipboard. Uses the async Clipboard API when available
 * (secure contexts), else a hidden-textarea fallback. Resolves true on success.
 */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.className = 'fixed top-0 left-0 opacity-0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

/** Public URL of a share token (spec §7.2). */
export function shareUrl(token) {
  return `${window.location.origin}/s/${encodeURIComponent(token)}`
}
