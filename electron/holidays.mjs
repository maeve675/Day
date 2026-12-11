import fs from 'node:fs'
import path from 'node:path'
import { normalizeHolidayData } from '../shared/work-calendar.mjs'

const bundled = normalizeHolidayData(JSON.parse(fs.readFileSync(new URL('../holidays.json', import.meta.url), 'utf8')))

export function loadHolidayData(directory) {
  try {
    const text = fs.readFileSync(path.join(directory, 'holidays.json'), 'utf8').replace(/^\uFEFF/, '')
    const custom = normalizeHolidayData(JSON.parse(text))
    // Local files can add years or replace a specific year, without dropping other official years.
    const years = new Map(bundled.years.map(year => [year.year, year]))
    for (const year of custom.years) years.set(year.year, year)
    return { data: { version: 1, years: [...years.values()].sort((a, b) => a.year - b.year) }, notice: '' }
  } catch (error) {
    return {
      data: structuredClone(bundled),
      notice: error.code === 'ENOENT' ? '' : 'holidays.json 无法读取，已使用内置节假日安排。',
    }
  }
}

