import { dayOrdinal } from './calendar.mjs'

const DAY_MS = 86_400_000
let coveredYears = new Set()
let officialDays = new Map()
export let OFFICIAL_HOLIDAY_NOTICES = Object.freeze([])

function invalid(message) {
  throw new Error('节假日数据无效。' + message)
}

function dateInYear(year, value) {
  if (typeof value !== 'string' || !/^\d{2}-\d{2}$/.test(value)) invalid('日期需要使用 MM-DD 格式。')
  const day = dayOrdinal(year + '-' + value)
  if (day === null) invalid('存在无效日期。')
  return day
}

export function normalizeHolidayData(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.years)) invalid('需要 version 为 1 的年份列表。')
  const years = new Set()
  const normalized = value.years.map(schedule => {
    if (!schedule || !Number.isInteger(schedule.year) || schedule.year < 1900 || schedule.year > 9999 || years.has(schedule.year) || !Array.isArray(schedule.holidays)) {
      invalid('年份必须有效且不能重复。')
    }
    const year = schedule.year
    years.add(year)
    if (schedule.published !== undefined && dayOrdinal(schedule.published) === null) invalid('发布日期无效。')
    if (schedule.url !== undefined && typeof schedule.url !== 'string') invalid('来源地址需要使用文字。')
    const assigned = new Set()
    const assign = day => {
      if (assigned.has(day)) invalid('同一天出现了重复的放假或补班安排。')
      assigned.add(day)
    }
    const holidays = schedule.holidays.map(holiday => {
      if (!holiday || typeof holiday.name !== 'string' || !holiday.name.trim()) invalid('节假日需要名称。')
      const from = dateInYear(year, holiday.start)
      const to = dateInYear(year, holiday.end)
      if (from > to) invalid('结束日期不能早于开始日期。')
      const workdays = holiday.workdays ?? []
      if (!Array.isArray(workdays)) invalid('补班日期需要使用列表。')
      for (let day = from; day <= to; day++) assign(day)
      for (const date of workdays) assign(dateInYear(year, date))
      return { name: holiday.name.trim(), start: holiday.start, end: holiday.end, workdays: [...workdays] }
    })
    return {
      year,
      ...(schedule.published === undefined ? {} : { published: schedule.published }),
      ...(schedule.url === undefined ? {} : { url: schedule.url }),
      holidays,
    }
  })
  return { version: 1, years: normalized }
}

export function configureHolidayData(value) {
  const data = normalizeHolidayData(value)
  const nextDays = new Map()
  for (const { year, holidays } of data.years) {
    for (const { name, start, end, workdays } of holidays) {
      const rest = Object.freeze({ kind: 'rest', source: 'official', label: name })
      for (let day = dayOrdinal(year + '-' + start); day <= dayOrdinal(year + '-' + end); day++) nextDays.set(day, rest)
      const work = Object.freeze({ kind: 'work', source: 'official', label: name + '调休' })
      for (const date of workdays) nextDays.set(dayOrdinal(year + '-' + date), work)
    }
  }
  coveredYears = new Set(data.years.map(({ year }) => year))
  officialDays = nextDays
  OFFICIAL_HOLIDAY_NOTICES = Object.freeze(data.years.map(({ year, published, url }) => Object.freeze({ year, published, url })))
}

export function hasOfficialSchedule(date) {
  return dayOrdinal(date) !== null && coveredYears.has(Number(date.slice(0, 4)))
}

export function dayStatus(date, override = null) {
  const day = dayOrdinal(date)
  if (day === null) throw new RangeError('日期格式不正确。')
  if (override === 'work' || override === 'rest') {
    return { kind: override, source: 'manual', label: null }
  }
  const official = officialDays.get(day)
  if (official) return official
  // UTC is used only for calendar arithmetic, independent of local DST.
  const weekday = new Date(day * DAY_MS).getUTCDay()
  return { kind: weekday === 0 || weekday === 6 ? 'rest' : 'work', source: 'weekday', label: null }
}
