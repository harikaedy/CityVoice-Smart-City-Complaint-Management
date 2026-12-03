import { lazyWithRetry } from '@/components/lazyWithRetry.js'

// One lazily loaded chunk holds Recharts and every chart (render inside <ChartCard>,
// which provides the Suspense skeleton and an error boundary).
const loadCharts = () => import('./charts.jsx')

export const CategoryBars = lazyWithRetry(() => loadCharts().then((m) => ({ default: m.CategoryBars })))
export const StatusDonut = lazyWithRetry(() => loadCharts().then((m) => ({ default: m.StatusDonut })))
export const UrgencyBars = lazyWithRetry(() => loadCharts().then((m) => ({ default: m.UrgencyBars })))
export const TrendArea = lazyWithRetry(() => loadCharts().then((m) => ({ default: m.TrendArea })))
