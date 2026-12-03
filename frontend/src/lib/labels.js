/**
 * Translated labels for backend enum values (status, urgency, category,
 * department). Backend values stay English; the UI shows `common` keys.
 *
 *   const { t } = useTranslation()
 *   statusLabel(t, 'In Progress')      // "In Progress" / "நடைபெறுகிறது"
 *   categoryLabel(t, 'Drainage & Sewage')
 *
 * Unknown values fall back to the raw value, so nothing renders blank.
 */

export const STATUS_KEYS = {
  New: 'status.new',
  'In Progress': 'status.inProgress',
  Resolved: 'status.resolved',
}

export const URGENCY_KEYS = {
  Critical: 'urgency.critical',
  High: 'urgency.high',
  Low: 'urgency.low',
}

export const CATEGORY_KEYS = {
  'Water Supply': 'category.waterSupply',
  'Roads & Potholes': 'category.roads',
  Electricity: 'category.electricity',
  'Sanitation & Waste': 'category.sanitation',
  'Street Lighting': 'category.streetLighting',
  'Drainage & Sewage': 'category.drainage',
  'Public Health': 'category.publicHealth',
  'Parks & Public Spaces': 'category.parks',
  'Noise & Nuisance': 'category.noise',
  General: 'category.general',
}

export const DEPARTMENT_KEYS = {
  'Water Board': 'department.waterBoard',
  'Roads & Highways Department': 'department.roadsHighways',
  'Electricity Board': 'department.electricityBoard',
  'Public Health Department': 'department.publicHealth',
  'Municipal Lighting Department': 'department.municipalLighting',
  'Parks Department': 'department.parks',
  'Enforcement Department': 'department.enforcement',
  'General Administration': 'department.generalAdmin',
}

function label(map, t, value) {
  if (value === null || value === undefined || value === '') return ''
  const key = map[value]
  return key ? t(key, { ns: 'common', defaultValue: value }) : String(value)
}

export const statusLabel = (t, value) => label(STATUS_KEYS, t, value)
export const urgencyLabel = (t, value) => label(URGENCY_KEYS, t, value)
export const categoryLabel = (t, value) => label(CATEGORY_KEYS, t, value)
export const departmentLabel = (t, value) => label(DEPARTMENT_KEYS, t, value)

/**
 * Semantic tone for badges and dots (spec §5.1):
 * urgency Critical → critical, High → warning, Low → success;
 * status New → primary, In Progress → warning, Resolved → success.
 * @returns {'critical'|'warning'|'success'|'primary'|'neutral'}
 */
export function urgencyTone(urgency) {
  return { Critical: 'critical', High: 'warning', Low: 'success' }[urgency] ?? 'neutral'
}

export function statusTone(status) {
  return { New: 'primary', 'In Progress': 'warning', Resolved: 'success' }[status] ?? 'neutral'
}
