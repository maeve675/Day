const DAY_MS = 86_400_000

export function localDay(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function dayOrdinal(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  if (year < 1900 || year > 9999) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.getTime() / DAY_MS
}

export function validStartDate(value, today = localDay()) {
  const ordinal = dayOrdinal(value)
  const current = dayOrdinal(today)
  return ordinal !== null && current !== null && ordinal <= current
}

export function countDays(startDate, today = localDay()) {
  const start = dayOrdinal(startDate), current = dayOrdinal(today)
  if (start === null || current === null) return 1
  // Calendar dates, not elapsed 24-hour periods. This also handles DST changes.
  // Keep existing projects when the system clock temporarily moves backwards.
  return Math.max(1, current - start + 1)
}

export function nextRefreshDelay(now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return Math.max(30, Math.min(60_000, midnight.getTime() - now.getTime() + 30))
}
