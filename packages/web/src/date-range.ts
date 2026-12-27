export type DateRangeValue = [string, string] | null

function pad(value: number) {
  return String(value).padStart(2, '0')
}

export function formatDateValue(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export const QUICK_DATE_RANGES = [
  { key: 'all', label: '全部时间' },
  { key: '7', label: '近 7 天' },
  { key: '30', label: '近 30 天' },
  { key: 'month', label: '本月' },
]

export function quickDateRange(key: string): DateRangeValue {
  if (key === 'all') return null
  const end = new Date()
  end.setHours(0, 0, 0, 0)
  if (key === '7' || key === '30') {
    const start = new Date(end)
    start.setDate(end.getDate() - (key === '7' ? 6 : 29))
    return [formatDateValue(start), formatDateValue(end)]
  }
  if (key === 'month') {
    return [formatDateValue(new Date(end.getFullYear(), end.getMonth(), 1)), formatDateValue(end)]
  }
  return null
}

export function sameDateRange(a: DateRangeValue, b: DateRangeValue) {
  return (a?.[0] || '') === (b?.[0] || '') && (a?.[1] || '') === (b?.[1] || '')
}
