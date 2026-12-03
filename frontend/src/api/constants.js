// Contract file — coordinator-owned. Must mirror backend/app/domain/*.
export const STATUSES = ['New', 'In Progress', 'Resolved']

// Allowed status moves (backend returns 409 for anything else).
// Resolved -> In Progress is a "reopen".
export const STATUS_TRANSITIONS = {
  New: ['In Progress', 'Resolved'],
  'In Progress': ['Resolved'],
  Resolved: ['In Progress'],
}

export const URGENCIES = ['Critical', 'High', 'Low']

export const CATEGORIES = [
  'Water Supply',
  'Roads & Potholes',
  'Electricity',
  'Sanitation & Waste',
  'Street Lighting',
  'Drainage & Sewage',
  'Public Health',
  'Parks & Public Spaces',
  'Noise & Nuisance',
  'General',
]

export const PAGE_SIZE = 20
