import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FocusEngine } from '../electron/focus-engine.mjs'
import { DataStore } from '../electron/store.mjs'
import { focusTotals, formatTimer, nextDeadline } from '../shared/focus.mjs'
import { localDay } from '../shared/calendar.mjs'

function setup(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'day-focus-core-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const store = new DataStore(directory)
  store.dispatch({ type: 'focus:preferences', patch: { countdownMinutes: 1, ...options.preferences } })
  let wall = options.start ?? new Date(2026, 10, 3, 10).getTime(), mono = 0
  const bells = [], errors = []
  const clock = { wall: () => wall, monotonic: () => mono, onFinished: id => bells.push(id), onError: e => errors.push(e) }
  const engine = new FocusEngine(store, clock)
  const moveClock = (ms, wallMs = ms) => { wall += wallMs; mono += ms }
  const advance = (ms, wallMs = ms) => { moveClock(ms, wallMs); engine.tick() }
  const command = value => { const result = engine.command(typeof value === 'string' ? { type: value } : value); assert.equal(result.ok, true, result.error); return result }
  return { engine, store, clock, bells, errors, advance, moveClock, command, directory }
}

test('tray 25 minutes pauses stopwatch and repeat uses last duration after reset and restart', t => {
  const { engine, store, clock, directory, advance, command } = setup(t)
  assert.equal(engine.quickStart('repeat').ok, false)
  command('start')
  advance(3000)
  assert.equal(engine.quickStart('25-minutes').ok, true)
  assert.equal(engine.snapshot().timers.stopwatch.status, 'paused')
  assert.equal(engine.snapshot().timers.stopwatch.elapsedMs, 3000)
  assert.equal(engine.snapshot().timers.countdown.targetMs, 25 * 60_000)
  assert.equal(store.snapshot().focusPreferences.countdownMinutes, 1)
  command('reset')
  const reopened = new FocusEngine(new DataStore(directory), clock)
  assert.equal(reopened.quickStart('repeat').focus.timers.countdown.targetMs, 25 * 60_000)
})

test('repeat recomputes the next hour at midnight and preserves replaced focus time', t => {
  const { engine, store, advance } = setup(t, { start: new Date(2026, 10, 3, 23, 55).getTime() })
  assert.equal(engine.quickStart('next-hour').focus.timers.countdown.deadlineAt, new Date(2026, 10, 4, 0).getTime())
  advance(2000)
  const replaced = engine.snapshot().timers.countdown.id
  assert.equal(engine.quickStart('next-hour').ok, true)
  assert.equal(store.snapshot().focusSessions.find(session => session.id === replaced).durationMs, 2000)
  advance(298_000)
  assert.equal(engine.quickStart('repeat').focus.timers.countdown.deadlineAt, new Date(2026, 10, 4, 1).getTime())
})

test('repeat follows manual countdowns and a failed tray start preserves the previous recipe', t => {
  const { engine, store, command, advance } = setup(t)
  command({ type: 'kind', kind: 'countdown' })
  command('start')
  assert.deepEqual(store.snapshot().lastCountdown, { type: 'duration', minutes: 1 })
  command({ type: 'until', time: '10:15' })
  advance(2000)
  const previous = store.snapshot().focusTimers.countdown.id
  const commit = store.commitFocus.bind(store)
  store.commitFocus = () => ({ ok: false, error: 'test failure' })
  assert.equal(engine.quickStart('25-minutes').ok, false)
  assert.equal(engine.snapshot().timers.countdown.id, previous)
  assert.deepEqual(store.snapshot().lastCountdown, { type: 'until', time: '10:15' })
  store.commitFocus = commit
  assert.equal(engine.quickStart('repeat').focus.timers.countdown.deadlineAt, new Date(2026, 10, 3, 10, 15).getTime())
})

test('stopwatch excludes pause and uses monotonic elapsed time despite wall-clock changes', t => {
  const { engine, store, advance, command } = setup(t)
  command('start'); advance(5_000); command('pause'); advance(90_000)
  assert.equal(engine.snapshot().timers.stopwatch.elapsedMs, 5_000)
  command('start'); advance(3_000, 3_603_000); command('reset')
  assert.equal(store.snapshot().focusSessions[0].durationMs, 8_000)
  assert.equal(engine.snapshot().timers.stopwatch.status, 'idle')
  command('reset')
  assert.equal(store.snapshot().focusSessions.length, 1)
})

test('switching timer kinds pauses and retains progress; reselecting a kind does not pause', t => {
  const { engine, advance, command } = setup(t)
  command('start'); advance(2_000); command({ type: 'kind', kind: 'stopwatch' })
  assert.equal(engine.snapshot().timers.stopwatch.status, 'running')
  command({ type: 'kind', kind: 'countdown' }); advance(5_000)
  assert.equal(engine.snapshot().timers.stopwatch.elapsedMs, 2_000)
  command('start'); advance(3_000); command({ type: 'kind', kind: 'stopwatch' }); command('start'); advance(1_000)
  assert.equal(engine.snapshot().timers.countdown.elapsedMs, 3_000)
  assert.equal(engine.snapshot().timers.stopwatch.elapsedMs, 3_000)
})

test('countdown stops exactly at target and records/bells once even after reset or quit', t => {
  const { engine, store, advance, command, bells } = setup(t, { preferences: { defaultKind: 'countdown' } })
  command('start'); advance(59_000); advance(4_000)
  const timer = engine.snapshot().timers.countdown, saved = store.snapshot().focusSessions[0]
  assert.equal(timer.status, 'finished'); assert.equal(timer.elapsedMs, 60_000)
  assert.equal(saved.durationMs, 60_000); assert.equal(saved.endedAt - saved.startedAt, 60_000)
  assert.equal(bells.length, 1)
  advance(100_000); command('reset'); engine.finishAll()
  assert.deepEqual(store.snapshot().focusSessions, [saved]); assert.equal(bells.length, 1)
})

test('countdown across midnight stops at the target and splits recorded time', t => {
  const { engine, store, advance, command, bells } = setup(t, { start: new Date(2026, 10, 1, 23, 59, 30).getTime(), preferences: { defaultKind: 'countdown' } })
  command('start'); advance(70_000)
  assert.equal(engine.snapshot().timers.countdown.status, 'finished')
  advance(500_000); command('reset')
  const sessions = store.snapshot().focusSessions
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].durationMs, 60_000)
  assert.deepEqual(sessions[0].slices, [{ date: '2026-11-01', durationMs: 30_000 }, { date: '2026-11-02', durationMs: 30_000 }])
  assert.deepEqual(focusTotals(sessions, new Date(2026, 10, 2, 12)), { todayMs: 30_000, weekMs: 30_000 })
  assert.equal(bells.length, 1)
})


test('suspend pauses, crash reload restores checkpoint as paused, graceful quit records remaining time', t => {
  const { engine, store, directory, clock, advance, command } = setup(t)
  command('start'); advance(16_000)
  const recovered = new FocusEngine(new DataStore(directory), clock)
  assert.equal(recovered.snapshot().timers.stopwatch.status, 'paused')
  assert.equal(recovered.snapshot().timers.stopwatch.elapsedMs, 16_000)
  engine.pauseAll(); advance(3_600_000)
  assert.equal(engine.snapshot().timers.stopwatch.elapsedMs, 16_000)
  command('start'); advance(4_000)
  assert.equal(engine.finishAll(), true)
  assert.equal(store.snapshot().focusSessions[0].durationMs, 20_000)
  assert.equal(new DataStore(directory).snapshot().focusTimers.stopwatch.status, 'idle')
})

test('old project sessions keep their names and focus project linking follows selected, specific, or none', t => {
  const { store, directory, clock } = setup(t)
  store.dispatch({ type: 'project:create', name: '学习', startDate: localDay() })
  store.dispatch({ type: 'project:create', name: '写作', startDate: localDay() })
  const seed = store.snapshot()
  const [study, writing] = seed.projects
  seed.focusPreferences.overtime = true
  seed.focusSessions.push({ id: 'legacy', kind: 'stopwatch', projectName: '学习', projectId: study.id,
    durationMs: 2000, startedAt: clock.wall() - 2000, endedAt: clock.wall(), slices: [] })
  fs.writeFileSync(path.join(directory, 'data.json'), JSON.stringify(seed))
  const migrated = new DataStore(directory)
  const engine = new FocusEngine(migrated, clock)
  assert(!('overtime' in migrated.snapshot().focusPreferences))
  assert.equal(migrated.snapshot().focusPreferences.linkedProject, 'selected')
  assert.equal(migrated.snapshot().focusPreferences.pauseOnLock, true)

  // Default ('selected') attaches to currently selected project ('写作').
  engine.command({ type: 'start' })
  assert.equal(engine.snapshot().timers.stopwatch.projectId, writing.id)
  assert.equal(engine.snapshot().timers.stopwatch.projectName, '写作')
  engine.command({ type: 'reset' })

  // Pinning a specific project attaches to that project even when another is selected.
  assert.equal(migrated.dispatch({ type: 'focus:preferences', patch: { linkedProject: study.id } }).ok, true)
  engine.command({ type: 'start' })
  assert.equal(engine.snapshot().timers.stopwatch.projectId, study.id)
  assert.equal(engine.snapshot().timers.stopwatch.projectName, '学习')
  engine.command({ type: 'reset' })

  // Deleting a pinned project clears linkedProject to null while preserving historical session names.
  migrated.dispatch({ type: 'project:delete', id: study.id })
  assert.equal(migrated.snapshot().focusSessions[0].projectName, '学习')
  assert.equal(migrated.snapshot().focusSessions[0].projectId, study.id)
  assert.equal(migrated.snapshot().focusPreferences.linkedProject, null)
  engine.command({ type: 'start' })
  assert.equal(engine.snapshot().timers.stopwatch.projectId, null)
})

test('manual focus log and session delete sync with FocusEngine and reject invalid inputs', t => {
  const { engine, store, advance, command } = setup(t, { preferences: { defaultKind: 'countdown' } })
  const today = localDay()
  store.dispatch({ type: 'project:create', name: '阅读', startDate: today })
  const projectId = store.snapshot().selectedId

  // Complete a countdown, then delete its session and ensure reset does not resurrect it.
  command('start'); advance(60_000)
  const completedId = store.snapshot().focusSessions[0].id
  const deleted = store.dispatch({ type: 'focus:session-delete', id: completedId })
  assert.equal(deleted.ok, true)
  engine.syncSessions(deleted.state.focusSessions)
  command('reset')
  assert.equal(store.snapshot().focusSessions.length, 0)

  // Add a manual focus session linked to a project and verify totals.
  const added = store.dispatch({ type: 'focus:session-add', date: today, minutes: 45, projectId })
  assert.equal(added.ok, true)
  engine.syncSessions(added.state.focusSessions)
  assert.equal(store.snapshot().focusSessions.length, 1)
  assert.equal(store.snapshot().focusSessions[0].durationMs, 45 * 60_000)
  assert.equal(store.snapshot().focusSessions[0].projectId, projectId)
  assert.equal(store.snapshot().focusSessions[0].projectName, '阅读')
  assert.equal(focusTotals(store.snapshot().focusSessions).todayMs, 45 * 60_000)

  // Subsequent engine tick preserves manually added session.
  command({ type: 'kind', kind: 'stopwatch' })
  command('start'); advance(2_000); command('reset')
  assert.equal(store.snapshot().focusSessions.length, 2)

  // Reject invalid inputs.
  assert.equal(store.dispatch({ type: 'focus:session-add', date: '2999-01-01', minutes: 30 }).ok, false)
  assert.equal(store.dispatch({ type: 'focus:session-add', date: today, minutes: 0 }).ok, false)
  assert.equal(store.dispatch({ type: 'focus:session-add', date: today, minutes: 1441 }).ok, false)
  assert.equal(store.dispatch({ type: 'focus:session-add', date: today, minutes: 30, projectId: 'missing' }).ok, false)
  assert.equal(store.dispatch({ type: 'focus:session-delete', id: 'missing' }).ok, false)

  // Lock-screen pause preference validates boolean and persists.
  assert.equal(store.dispatch({ type: 'focus:preferences', patch: { pauseOnLock: false } }).ok, true)
  assert.equal(store.snapshot().focusPreferences.pauseOnLock, false)
  assert.equal(store.dispatch({ type: 'focus:preferences', patch: { pauseOnLock: 'yes' } }).ok, false)
})


test('duration changes affect the next countdown and invalid durations cannot persist', t => {
  const { engine, store, advance, command } = setup(t, { preferences: { defaultKind: 'countdown' } })
  command('start'); advance(5_000)
  assert.equal(store.dispatch({ type: 'focus:preferences', patch: { countdownMinutes: 45 } }).ok, true)
  engine.applyPreferences()
  assert.equal(engine.snapshot().timers.countdown.targetMs, 60_000)
  command('reset')
  assert.equal(engine.snapshot().timers.countdown.targetMs, 45 * 60_000)
  for (const value of [0, -1, 1441, 1.5, '25']) assert.equal(store.dispatch({ type: 'focus:preferences', patch: { countdownMinutes: value } }).ok, false)
})

test('failed save retains completed work and pauses safely so retry does not lose or duplicate time', t => {
  const { engine, store, advance, command } = setup(t)
  command('start'); advance(5_000)
  const commit = store.commitFocus.bind(store)
  store.commitFocus = () => ({ ok: false, error: 'test write failure' })
  assert.equal(engine.command({ type: 'reset' }).ok, false)
  assert.equal(engine.snapshot().timers.stopwatch.status, 'paused')
  assert.equal(engine.snapshot().timers.stopwatch.elapsedMs, 5_000)
  assert.equal(engine.finishAll(), false)
  store.commitFocus = commit
  command('reset')
  assert.equal(store.snapshot().focusSessions.length, 1)
  assert.equal(store.snapshot().focusSessions[0].durationMs, 5_000)
})

test('time formatting crosses minute/hour boundaries and countdown rounds up', () => {
  assert.equal(formatTimer(0), '00:00'); assert.equal(formatTimer(999), '00:00')
  assert.equal(formatTimer(999, true), '00:01'); assert.equal(formatTimer(59_999), '00:59')
  assert.equal(formatTimer(3_600_000), '01:00:00'); assert.equal(formatTimer(100 * 3_600_000), '100:00:00')
})

test('target time resolves today or tomorrow with strict 24-hour input', () => {
  const now = new Date(2026, 10, 3, 23, 59, 30)
  assert.equal(nextDeadline('00:05', now), new Date(2026, 10, 4, 0, 5).getTime())
  assert.equal(nextDeadline('23:59', now), new Date(2026, 10, 4, 23, 59).getTime())
  assert.equal(nextDeadline('10:01', new Date(2026, 10, 3, 10)), new Date(2026, 10, 3, 10, 1).getTime())
  for (const value of ['24:00', '12:60', '9:30', '12:30:00', '', null]) assert.throws(() => nextDeadline(value, now))
})

test('target countdown may be shorter than a minute and finishes at the exact wall time', t => {
  const { engine, store, advance, command, bells } = setup(t, { start: new Date(2026, 10, 3, 10, 0, 58).getTime() })
  command({ type: 'until', time: '10:01' })
  assert.equal(engine.snapshot().kind, 'countdown')
  assert.equal(engine.snapshot().timers.countdown.targetMs, 2000)
  advance(3500)
  assert.equal(engine.snapshot().timers.countdown.status, 'finished')
  assert.equal(store.snapshot().focusSessions[0].durationMs, 2000)
  assert.equal(engine.snapshot().timers.countdown.remainingMs, 0)
  assert.equal(bells.length, 1)
  advance(10000); command('reset')
  assert.equal(store.snapshot().focusSessions.length, 1)
  assert.equal(bells.length, 1)
})

test('pausing a target countdown preserves deadline, excludes paused time, and still completes', t => {
  const { engine, store, advance, command, bells } = setup(t)
  command({ type: 'until', time: '10:01' }); advance(10_000); command('pause')
  const deadline = engine.snapshot().timers.countdown.deadlineAt
  advance(60_000)
  assert.equal(engine.snapshot().timers.countdown.status, 'finished')
  assert.equal(engine.snapshot().timers.countdown.deadlineAt, deadline)
  assert.equal(store.snapshot().focusSessions[0].durationMs, 10_000)
  assert.equal(bells.length, 1)
})

test('target countdown stops even when the next tick arrives after its deadline', t => {
  const { engine, store, advance, command, bells } = setup(t)
  command({ type: 'until', time: '10:01' }); advance(63_000)
  assert.equal(engine.snapshot().timers.countdown.remainingMs, 0)
  assert.equal(engine.snapshot().timers.countdown.status, 'finished')
  advance(20_000); command('reset')
  assert.equal(store.snapshot().focusSessions.length, 1)
  assert.equal(store.snapshot().focusSessions[0].durationMs, 60_000)
  assert.equal(bells.length, 1)
})


test('wall-clock changes adjust target remaining time without adding fake focus duration', t => {
  const { engine, store, advance, command } = setup(t)
  command({ type: 'until', time: '10:01' }); advance(5000, -5000)
  assert.equal(engine.snapshot().timers.countdown.remainingMs, 65_000)
  advance(2000, 3_600_000)
  assert.equal(engine.snapshot().timers.countdown.status, 'finished')
  assert.ok(store.snapshot().focusSessions[0].durationMs <= 7000)
})

test('starting another target saves the previous countdown and pauses an active stopwatch', t => {
  const { engine, store, advance, command } = setup(t)
  command('start'); advance(2000)
  command({ type: 'until', time: '10:01' })
  assert.equal(engine.snapshot().timers.stopwatch.status, 'paused')
  advance(3000); command({ type: 'until', time: '10:02' })
  assert.equal(store.snapshot().focusSessions.length, 1)
  assert.equal(store.snapshot().focusSessions[0].durationMs, 3000)
  assert.equal(engine.snapshot().timers.countdown.elapsedMs, 0)
})

test('deadline survives recovery, and an overdue paused timer completes after reopening', t => {
  const { engine, store, clock, advance, moveClock, command, bells } = setup(t)
  command({ type: 'until', time: '10:01' }); advance(16000)
  const recovered = new FocusEngine(store, clock)
  assert.equal(recovered.snapshot().timers.countdown.deadlineAt, engine.snapshot().timers.countdown.deadlineAt)
  moveClock(60_000)
  recovered.tick()
  assert.equal(recovered.snapshot().timers.countdown.status, 'finished')
  assert.equal(store.snapshot().focusSessions[0].durationMs, 16000)
  assert.equal(bells.length, 1)
})

test('failed or invalid target start does not replace the current countdown', t => {
  const { engine, store, advance, command } = setup(t)
  command({ type: 'until', time: '10:01' }); advance(2000)
  const before = engine.snapshot().timers.countdown
  assert.equal(engine.command({ type: 'until', time: '99:99' }).ok, false)
  store.commitFocus = () => ({ ok: false, error: 'test failure' })
  assert.equal(engine.command({ type: 'until', time: '10:02' }).ok, false)
  assert.equal(engine.snapshot().timers.countdown.id, before.id)
  assert.equal(engine.snapshot().timers.countdown.deadlineAt, before.deadlineAt)
  assert.equal(engine.snapshot().timers.countdown.elapsedMs, before.elapsedMs)
})

test('a legacy timer stopped during overtime saves its already accrued duration once', t => {
  const { store, directory, clock } = setup(t)
  const seed = store.snapshot()
  const start = clock.wall() - 63_000
  const timer = seed.focusTimers.countdown
  Object.assign(timer, { id: 'legacy', status: 'running', elapsedMs: 63_000, targetMs: 60_000, startedAt: start,
    reached: true, deadlineAt: start + 60_000, overtimeMs: 3000, slices: [{ date: localDay(new Date(start)), durationMs: 63_000 }] })
  fs.writeFileSync(path.join(directory, 'data.json'), JSON.stringify(seed))
  const migrated = new DataStore(directory)
  const engine = new FocusEngine(migrated, clock)
  engine.tick()
  assert.equal(engine.snapshot().timers.countdown.status, 'finished')
  assert.equal(migrated.snapshot().focusSessions.length, 1)
  assert.equal(migrated.snapshot().focusSessions[0].durationMs, 63_000)
})


test('restarting a finished target repeats the time of day at its next occurrence', t => {
  const { engine, advance, command } = setup(t)
  command({ type: 'until', time: '10:01' }); advance(65_000); command('start')
  const timer = engine.snapshot().timers.countdown
  assert.equal(timer.deadlineAt, new Date(2026, 10, 4, 10, 1).getTime())
  assert.equal(timer.status, 'running')
  assert.equal(timer.elapsedMs, 0)
})

test('a minute boundary during start resolves against the actual start time', t => {
  const { engine, command } = setup(t)
  let reads = 0
  engine.wall = () => new Date(2026, 10, 3, 10, 0, 59, 999).getTime() + reads++ * 2
  command({ type: 'until', time: '10:01' })
  assert.equal(engine.snapshot().timers.countdown.deadlineAt, new Date(2026, 10, 4, 10, 1).getTime())
  assert.ok(engine.snapshot().timers.countdown.targetMs > 0)
})

test('saving a new countdown duration keeps the manually selected countdown mode', t => {
  const { engine, store } = setup(t)
  assert.equal(engine.command({ type: 'kind', kind: 'countdown' }).ok, true)
  assert.equal(store.dispatch({ type: 'focus:preferences', patch: { countdownMinutes: 66 } }).ok, true)
  engine.applyPreferences()
  assert.equal(engine.snapshot().kind, 'countdown')
  assert.equal(engine.snapshot().timers.countdown.targetMs, 66 * 60_000)
})
