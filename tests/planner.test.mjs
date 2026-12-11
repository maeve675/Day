import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DataStore } from '../electron/store.mjs'
import { emptyState, reduceState } from '../shared/model.mjs'

const date = '2027-02-05'
const note = { type: 'planner:note-save', title: '    回家行程  ', body: '确认车票\n收拾行李', date }

test('date marking and work-day override are independent and clearing both removes the entry', () => {
  let data = reduceState(emptyState(), { type: 'planner:day', date, patch: { marked: true } })
  data = reduceState(data, { type: 'planner:day', date, patch: { override: 'work' } })
  assert.deepEqual(data.planner.days[date], { marked: true, override: 'work' })
  data = reduceState(data, { type: 'planner:day', date, patch: { marked: false } })
  assert.deepEqual(data.planner.days[date], { marked: false, override: 'work' })
  data = reduceState(data, { type: 'planner:day', date, patch: { override: null } })
  assert.equal(Object.hasOwn(data.planner.days, date), false)
})

test('a note keeps its identity and completion when moved or unscheduled', () => {
  let data = reduceState(emptyState(), note)
  const original = data.planner.notes[0]
  const { id } = original
  assert.equal(original.title, '回家行程')
  assert.equal(original.body, note.body)
  data = reduceState(data, { type: 'planner:note-complete', id, completed: true })
  data = reduceState(data, { ...note, id, date: '2027-02-06' })
  assert.equal(data.planner.notes[0].date, '2027-02-06')
  data = reduceState(data, { ...note, id, date: null })
  assert.equal(data.planner.notes[0].date, null)
  assert.equal(data.planner.notes[0].completed, true)
  assert.equal(data.planner.notes[0].createdAt, original.createdAt)
  data = reduceState(data, { type: 'planner:note-delete', id })
  assert.deepEqual(data.planner.notes, [])
})

test('invalid dates, notes and missing edits are rejected without altering data', () => {
  const data = emptyState()
  for (const action of [
    { ...note, title: ' ' },
    { ...note, body: '字'.repeat(4001) },
    { ...note, date: '2027-02-29' },
    { ...note, id: 'unknown' },
    { type: 'planner:day', date: '1999-02-29', patch: { marked: true } },
    { type: 'planner:day', date, patch: { override: 'maybe' } },
  ]) assert.throws(() => reduceState(data, action))
  assert.deepEqual(data.planner, { notes: [], days: {} })
})

test('schema 2 migrates with backup and planner data survives focus commits and reopening', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'day-planner-store-'))
  const previous = { ...emptyState(), schemaVersion: 2 }
  previous.projects.push({ id: 'old', name: '之前的项目', startDate: '2026-04-01' })
  delete previous.planner
  fs.writeFileSync(path.join(folder, 'data.json'), JSON.stringify(previous))
  const store = new DataStore(folder)
  assert.equal(store.snapshot().schemaVersion, 4)
  assert.deepEqual(store.snapshot().projects, previous.projects)
  const backup = fs.readdirSync(folder).find(name => name.startsWith('data.before-upgrade.'))
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder, backup))), previous)
  assert.equal(store.dispatch(note).ok, true)
  assert.equal(store.dispatch({ type: 'planner:day', date, patch: { marked: true, override: 'rest' } }).ok, true)
  const { focusTimers, focusSessions, lastCountdown, planner } = store.snapshot()
  assert.equal(store.commitFocus(focusTimers, focusSessions, lastCountdown).ok, true)
  assert.deepEqual(new DataStore(folder).snapshot().planner, planner)
})

