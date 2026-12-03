// Recharts paints SVG with literal colors, so it can't read CSS variables.
// These values MIRROR frontend/src/styles/tokens.css (the source of truth).
// If a token changes there, update the matching hex here.
export const CHART_COLORS = {
  primary: '#1e3a5f', // --cv-primary
  accent: '#0f9d8a', // --cv-accent
  border: '#dde3ea', // --cv-border
  text: '#1a2533', // --cv-text
  textMuted: '#5b6b7f', // --cv-text-muted
  surface: '#ffffff', // --cv-surface
  bg: '#f5f7fa', // --cv-bg
}

export const STATUS_COLORS = {
  New: '#1a73e8', // --cv-status-new
  'In Progress': '#e37400', // --cv-status-progress
  Resolved: '#188038', // --cv-status-resolved
}
