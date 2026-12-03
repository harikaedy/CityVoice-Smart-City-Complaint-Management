/**
 * Read-only peek at the citizen report draft, so sign-out can confirm first
 * (spec §8.6). The draft itself is owned by the report feature's draft hook,
 * which stores it in sessionStorage under this key.
 */
export const REPORT_DRAFT_KEY = 'cv:submit-draft'

export function hasUnsentDraft() {
  try {
    const raw = window.sessionStorage.getItem(REPORT_DRAFT_KEY)
    if (!raw) return false
    const values = JSON.parse(raw)?.values
    return Boolean(values && typeof values.description === 'string' && values.description.trim())
  } catch {
    return false
  }
}
