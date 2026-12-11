import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { countDays, dayOrdinal, localDay, nextRefreshDelay, validStartDate } from '../shared/calendar.mjs'
import { emptyState, normalizeState, reduceState } from '../shared/model.mjs'
import { DataStore } from '../electron/store.mjs'

const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'day-core-'))
const create = (name = '项目', startDate = localDay()) => ({ type: 'project:create', name, startDate })

test('natural calendar days include the first day, leap days, and year boundaries', () => {
  assert.equal(countDays('2026-11-02', '2026-11-02'), 1)
  assert.equal(countDays('2026-11-01', '2026-11-02'), 2)
  assert.equal(countDays('2024-02-28', '2024-03-01'), 3)
  assert.equal(countDays('2025-12-31', '2026-01-01'), 2)
  assert.equal(countDays('2026-03-07', '2026-03-09'), 3)
  assert.equal(countDays('2026-10-31', '2026-11-02'), 3)
  assert.equal(countDays('2026-11-02', '2026-11-01'), 1)
})

test('date validation rejects future, malformed, and impossible dates', () => {
  for (const invalid of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-01', '2026-01-00', '2026-1-1', 'invalid', null]) assert.equal(dayOrdinal(invalid), null)
  assert.notEqual(dayOrdinal('2024-02-29'), null)
  assert.equal(validStartDate('2026-11-03', '2026-11-02'), false)
  assert.equal(validStartDate('2026-11-02', '2026-11-02'), true)
  assert.equal(nextRefreshDelay(new Date(2026, 10, 2, 23, 59, 59, 800)), 230)
  assert.equal(nextRefreshDelay(new Date(2026, 10, 2, 12)), 60_000)
})

test('create/select/update/delete preserves one valid selection and remembers first creation', () => {
  let state = reduceState(emptyState(), create('第一个'), localDay())
  const firstId = state.selectedId
  state = reduceState(state, create('第二个'))
  state = reduceState(state, { type: 'project:select', id: firstId })
  state = reduceState(state, { type: 'project:update', id: firstId, name: '已修改', startDate: '2024-02-29' })
  assert.equal(state.projects[0].name, '已修改')
  state = reduceState(state, { type: 'project:delete', id: firstId })
  assert.equal(state.selectedId, state.projects[0].id)
  state = reduceState(state, { type: 'project:delete', id: state.selectedId })
  assert.equal(state.selectedId, null)
  assert.equal(state.projects.length, 0)
  assert.equal(state.hasCreatedProject, true)
  assert.throws(() => reduceState(state, create('将来', '9999-01-01')))
  assert.throws(() => reduceState(state, create('  ')))
  assert.throws(() => reduceState(state, { type: 'preferences:update', patch: { topmost: 'yes' } }))
  assert.throws(() => normalizeState({ projects: [{ id: 'a', name: 'A', startDate: '2026-01-01' }, { id: 'a', name: 'B', startDate: '2026-01-01' }] }))
})

test('projects, selection, and preferences survive reopening the on-disk store', () => {
  const directory = temporary()
  const store = new DataStore(directory)
  assert.equal(store.dispatch(create('本地项目')).ok, true)
  assert.equal(store.dispatch({ type: 'preferences:update', patch: { theme: 'dark', unit: 'zh', showName: false, topmost: false } }).ok, true)
  const reopened = new DataStore(directory)
  assert.deepEqual(reopened.snapshot(), store.snapshot())
  assert.equal(reopened.writable, true)
  assert.ok(fs.existsSync(store.backup))
  assert.equal(fs.readdirSync(directory).some((entry) => entry.endsWith('.tmp')), false)
})

test('corrupt primary recovers last good backup while keeping the damaged original', () => {
  const directory = temporary()
  const store = new DataStore(directory)
  store.dispatch(create('原项目'))
  store.dispatch({ type: 'preferences:update', patch: { theme: 'dark' } })
  fs.writeFileSync(store.filename, '{interrupted')
  const recovered = new DataStore(directory)
  assert.equal(recovered.writable, true)
  assert.equal(recovered.snapshot().projects[0].name, '原项目')
  assert.match(recovered.notice, /备份/)
  const damaged = fs.readdirSync(directory).find((name) => name.startsWith('data.damaged.'))
  assert.equal(fs.readFileSync(path.join(directory, damaged), 'utf8'), '{interrupted')
})

test('unrecoverable or newer data stays untouched and cannot be overwritten', () => {
  for (const contents of ['{broken', JSON.stringify({ schemaVersion: 99, projects: [] })]) {
    const directory = temporary()
    const filename = path.join(directory, 'data.json')
    fs.writeFileSync(filename, contents)
    const store = new DataStore(directory)
    assert.equal(store.writable, false)
    assert.equal(store.dispatch(create('不应该保存')).ok, false)
    assert.equal(fs.readFileSync(filename, 'utf8'), contents)
  }
})

test('failed atomic write does not apply the edit to memory or overwrite primary data', () => {
  const store = new DataStore(temporary())
  store.dispatch(create('原项目'))
  const state = store.snapshot(), contents = fs.readFileSync(store.filename, 'utf8')
  fs.mkdirSync(store.backup)
  const result = store.dispatch({ type: 'preferences:update', patch: { theme: 'dark' } })
  assert.equal(result.ok, false)
  assert.deepEqual(store.snapshot(), state)
  assert.equal(fs.readFileSync(store.filename, 'utf8'), contents)
})

test('old schema migrates while retaining the original file', () => {
  const directory = temporary()
  const filename = path.join(directory, 'data.json')
  const old = { projects: [{ id: 'old', name: '旧项目', startDate: '2024-02-29' }] }
  fs.writeFileSync(filename, JSON.stringify(old))
  const store = new DataStore(directory)
  assert.equal(store.snapshot().schemaVersion, 4)
  assert.equal(store.snapshot().selectedId, 'old')
  assert.equal(store.snapshot().preferences.topmost, true)
  const preserved = fs.readdirSync(directory).find((name) => name.startsWith('data.before-upgrade.'))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, preserved), 'utf8')), old)
})

test('digit animation defaults on for older data, saves off across restart, and rejects invalid values', () => {
  const directory = temporary(), legacy = emptyState()
  delete legacy.focusPreferences.digitAnimation
  fs.writeFileSync(path.join(directory, 'data.json'), JSON.stringify(legacy))
  const store = new DataStore(directory)
  assert.equal(store.snapshot().focusPreferences.digitAnimation, true)
  assert.equal(store.dispatch({ type: 'focus:preferences', patch: { digitAnimation: false } }).ok, true)
  assert.equal(new DataStore(directory).snapshot().focusPreferences.digitAnimation, false)
  for (const value of ['false', 0, null]) assert.equal(store.dispatch({ type: 'focus:preferences', patch: { digitAnimation: value } }).ok, false)
  assert.equal(new DataStore(directory).snapshot().focusPreferences.digitAnimation, false)
})

test('deleting a project freezes its identity, name, dates and inclusive day count', () => {
  let state = reduceState(emptyState(), create('阅读', '2024-02-28'), '2024-03-01')
  const id = state.selectedId
  state = reduceState(state, { type: 'project:delete', id }, '2024-03-01')
  assert.deepEqual(state.archivedProjects, [{ id, name: '阅读', startDate: '2024-02-28', endDate: '2024-03-01', days: 3 }])
  assert.equal(state.projects.length, 0)
  assert.equal(state.selectedId, null)
  assert.throws(() => reduceState(state, { type: 'project:delete', id }, '2024-03-02'))
  assert.throws(() => reduceState(state, { type: 'project:update', id, name: '覆盖历史', startDate: '2024-02-28' }))
  state = reduceState(state, create('阅读', '2024-03-02'), '2024-03-02')
  assert.notEqual(state.selectedId, id)
  assert.equal(state.archivedProjects[0].days, 3)
})

test('version 3 migration starts with no invented archives and retains an original backup', () => {
  const directory = temporary()
  const previous = { ...emptyState(), schemaVersion: 3, hasCreatedProject: true }
  delete previous.archivedProjects
  fs.writeFileSync(path.join(directory, 'data.json'), JSON.stringify(previous))
  const store = new DataStore(directory)
  assert.deepEqual(store.snapshot().archivedProjects, [])
  assert.equal(store.snapshot().schemaVersion, 4)
  const backup = fs.readdirSync(directory).find(name => name.startsWith('data.before-upgrade.'))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, backup), 'utf8')), previous)
})

test('project archives survive reopening and leave linked focus sessions intact', () => {
  const directory = temporary()
  const store = new DataStore(directory)
  store.dispatch(create('专注项目'))
  const id = store.snapshot().selectedId
  const timestamp = Date.now()
  const session = { id: 'focus-archive-test', kind: 'stopwatch', durationMs: 60000, startedAt: timestamp - 60000, endedAt: timestamp, projectId: id, projectName: '专注项目', slices: [{ date: localDay(), durationMs: 60000 }] }
  assert.equal(store.commitFocus(store.snapshot().focusTimers, [session]).ok, true)
  assert.equal(store.dispatch({ type: 'project:delete', id }).ok, true)
  const reopened = new DataStore(directory).snapshot()
  assert.equal(reopened.archivedProjects[0].id, id)
  assert.equal(reopened.archivedProjects[0].days, 1)
  assert.deepEqual(reopened.focusSessions, [session])
})

test('invalid archives are rejected and a failed save preserves the active project', () => {
  const archive = { id: 'archive', name: '历史', startDate: '2024-01-01', endDate: '2024-01-07', days: 7 }
  for (const patch of [{ days: 6 }, { endDate: '2024-02-30' }, { startDate: null }, { id: '' }, { name: '' }]) {
    assert.throws(() => normalizeState({ ...emptyState(), archivedProjects: [{ ...archive, ...patch }] }))
  }
  assert.throws(() => normalizeState({ ...emptyState(), archivedProjects: [archive, archive] }))
  assert.throws(() => normalizeState({ ...emptyState(), archivedProjects: {} }))
  assert.throws(() => normalizeState({ ...emptyState(), archivedProjects: null }))
  const store = new DataStore(temporary())
  store.dispatch(create('保留项目'))
  const before = store.snapshot()
  fs.mkdirSync(store.backup)
  assert.equal(store.dispatch({ type: 'project:delete', id: before.selectedId }).ok, false)
  assert.deepEqual(store.snapshot(), before)
  assert.deepEqual(new DataStore(store.directory).snapshot().projects, before.projects)
})
