import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { dayOrdinal } from '../shared/calendar.mjs'
import { dayStatus, hasOfficialSchedule, OFFICIAL_HOLIDAY_NOTICES, configureHolidayData } from '../shared/work-calendar.mjs'

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadHolidayData } from '../electron/holidays.mjs'

const example = JSON.parse(fs.readFileSync(new URL('../holidays.json', import.meta.url), 'utf8'))
beforeEach(() => configureHolidayData(example))

function temporaryFolder(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'day-holidays-'))
  t.after(() => {
    assert.ok(path.resolve(folder).startsWith(path.resolve(os.tmpdir()) + path.sep))
    fs.rmSync(folder, { recursive: true, force: true })
  })
  return folder
}

test('official date categories match the count and makeup dates in the 2025–2027 notices', () => {
  const expected = [
    [2025, 28, ['01-26', '02-08', '04-27', '09-28', '10-11']],
    [2026, 33, ['01-04', '02-14', '02-28', '05-09', '09-20', '10-10']],
    [2027, 29, ['01-31', '02-14', '05-08', '09-26', '10-09']],
  ]
  for (const [year, restCount, makeupDates] of expected) {
    const makeup = []
    let rest = 0
    for (let day = dayOrdinal(`${year}-01-01`); day <= dayOrdinal(`${year}-12-31`); day++) {
      const date = new Date(day * 86_400_000).toISOString().slice(0, 10)
      const status = dayStatus(date)
      if (status.source === 'official' && status.kind === 'work') makeup.push(date.slice(5))
      if (status.source === 'official' && status.kind === 'rest') rest++
    }
    assert.equal(rest, restCount, `${year}: holiday count`)
    assert.deepEqual(makeup, makeupDates, `${year}: makeup dates`)
  }
})

test('official names and rest periods survive month and year boundaries', () => {
  assert.deepEqual(dayStatus('2025-02-04'), { kind: 'rest', source: 'official', label: '春节' })
  assert.deepEqual(dayStatus('2025-02-05'), { kind: 'work', source: 'weekday', label: null })
  assert.deepEqual(dayStatus('2025-06-02'), { kind: 'rest', source: 'official', label: '端午节' })
  assert.deepEqual(dayStatus('2025-12-31'), { kind: 'work', source: 'weekday', label: null })
  assert.deepEqual(dayStatus('2026-01-01'), { kind: 'rest', source: 'official', label: '元旦' })
  assert.deepEqual(dayStatus('2026-01-04'), { kind: 'work', source: 'official', label: '元旦调休' })
  assert.deepEqual(dayStatus('2027-01-31'), { kind: 'work', source: 'official', label: '春节调休' })
  assert.deepEqual(dayStatus('2027-09-15'), { kind: 'rest', source: 'official', label: '中秋节' })
})

test('manual status overrides holidays and makeup without mutating the official schedule', () => {
  assert.deepEqual(dayStatus('2026-01-01', 'work'), { kind: 'work', source: 'manual', label: null })
  assert.deepEqual(dayStatus('2026-01-04', 'rest'), { kind: 'rest', source: 'manual', label: null })
  assert.equal(dayStatus('2026-01-01', null).source, 'official')
  assert.equal(dayStatus('2026-01-04').kind, 'work')
})

test('uncovered dates use the ordinary weekend rule without asserting official coverage', () => {
  assert.deepEqual(dayStatus('2028-01-01'), { kind: 'rest', source: 'weekday', label: null })
  assert.deepEqual(dayStatus('2028-01-03'), { kind: 'work', source: 'weekday', label: null })
  assert.deepEqual(dayStatus('1900-01-01'), { kind: 'work', source: 'weekday', label: null })
  assert.deepEqual(OFFICIAL_HOLIDAY_NOTICES.map(({ year }) => year), [2025, 2026, 2027])
  assert.ok(OFFICIAL_HOLIDAY_NOTICES.every(({ published }) => published <= '2026-11-16'))
  assert.equal(hasOfficialSchedule('2024-12-31'), false)
  assert.equal(hasOfficialSchedule('2025-01-01'), true)
  assert.equal(hasOfficialSchedule('2027-12-31'), true)
  assert.equal(hasOfficialSchedule('2028-01-01'), false)
  assert.equal(hasOfficialSchedule('2027-02-29'), false)
  assert.throws(() => dayStatus('2027-02-29'), RangeError)
})

test('new external years are accepted without an application update', () => {
  configureHolidayData({ version: 1, years: [{
    year: 2028,
    holidays: [{ name: '测试假期', start: '02-28', end: '02-29', workdays: ['03-04'] }],
  }] })
  assert.equal(hasOfficialSchedule('2028-12-31'), true)
  assert.equal(hasOfficialSchedule('2027-12-31'), false)
  assert.deepEqual(dayStatus('2028-02-29'), { kind: 'rest', source: 'official', label: '测试假期' })
  assert.deepEqual(dayStatus('2028-03-04'), { kind: 'work', source: 'official', label: '测试假期调休' })
  assert.deepEqual(dayStatus('2028-03-04', 'rest'), { kind: 'rest', source: 'manual', label: null })
})

test('missing external file loads official dates without writing anything to user data', t => {
  const folder = temporaryFolder(t)
  const result = loadHolidayData(folder)
  assert.equal(result.notice, '')
  assert.deepEqual(result.data, example)
  configureHolidayData(result.data)
  assert.equal(hasOfficialSchedule('2027-02-05'), true)
  assert.deepEqual(dayStatus('2027-02-05'), { kind: 'rest', source: 'official', label: '春节' })
  assert.deepEqual(dayStatus('2027-02-14'), { kind: 'work', source: 'official', label: '春节调休' })
  assert.equal(dayStatus('2028-01-03').source, 'weekday')
  assert.deepEqual(fs.readdirSync(folder), [])
})

test('loader reads replacement JSON and accepts UTF-8 BOM from Windows editors', t => {
  const folder = temporaryFolder(t)
  fs.writeFileSync(path.join(folder, 'holidays.json'), '\uFEFF' + JSON.stringify(example))
  const result = loadHolidayData(folder)
  assert.equal(result.notice, '')
  assert.deepEqual(result.data, example)
  configureHolidayData(result.data)
  assert.equal(dayStatus('2026-01-04').kind, 'work')
  fs.writeFileSync(path.join(folder, 'holidays.json'), JSON.stringify({ version: 1, years: [] }))
  configureHolidayData(loadHolidayData(folder).data)
  assert.equal(dayStatus('2026-01-04').kind, 'work')
})

test('invalid files produce an explanatory notice and leave original bytes intact', t => {
  const folder = temporaryFolder(t)
  const filename = path.join(folder, 'holidays.json')
  const invalidValues = [
    '{',
    'null',
    JSON.stringify({ version: 2, years: [] }),
    JSON.stringify({ version: 1, years: [{ year: 2027, holidays: [{ name: '错日', start: '02-29', end: '02-29' }] }] }),
    JSON.stringify({ version: 1, years: [{ year: 2028, holidays: [{ name: '倒序', start: '03-02', end: '03-01' }] }] }),
    JSON.stringify({ version: 1, years: [{ year: 2028, holidays: [{ name: '冲突', start: '03-02', end: '03-04', workdays: ['03-03'] }] }] }),
    JSON.stringify({ version: 1, years: [{ year: 2028, holidays: [] }, { year: 2028, holidays: [] }] }),
    JSON.stringify({ version: 1, years: [{ year: '2028', holidays: [] }] }),
  ]
  for (const contents of invalidValues) {
    fs.writeFileSync(filename, contents)
    const result = loadHolidayData(folder)
    assert.match(result.notice, /holidays\.json.*内置节假日/)
    assert.deepEqual(result.data, example)
    assert.equal(fs.readFileSync(filename, 'utf8'), contents)
  }
})

test('a failed configuration cannot partly replace the active calendar', () => {
  assert.throws(() => configureHolidayData({ version: 1, years: [
    { year: 2028, holidays: [{ name: '测试', start: '02-29', end: '02-29', workdays: [] }] },
    { year: 2029, holidays: [{ name: '无效', start: '02-29', end: '02-29', workdays: [] }] },
  ] }))
  assert.equal(hasOfficialSchedule('2026-01-01'), true)
  assert.equal(hasOfficialSchedule('2028-01-01'), false)
})

test('local replacement and newly published years leave the other bundled years intact', t => {
  const folder = temporaryFolder(t)
  fs.writeFileSync(path.join(folder, 'holidays.json'), JSON.stringify({ version: 1, years: [
    { year: 2026, holidays: [{ name: '元旦', start: '01-01', end: '01-01', workdays: [] }] },
    { year: 2028, holidays: [{ name: '测试假期', start: '01-03', end: '01-03', workdays: [] }] },
  ] }))
  const loaded = loadHolidayData(folder)
  assert.equal(loaded.notice, '')
  configureHolidayData(loaded.data)
  assert.equal(dayStatus('2026-01-04').source, 'weekday')
  assert.equal(dayStatus('2027-02-14').kind, 'work')
  assert.equal(dayStatus('2028-01-03').kind, 'rest')
})
