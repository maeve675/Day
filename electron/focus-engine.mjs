import { performance } from 'node:perf_hooks'
import { FOCUS_KINDS, addFocusTime, emptyTimer, nextDeadline, resolveLinkedProject } from '../shared/focus.mjs'

function countdownDeadline(preset, now) {
  if (preset.type === 'until') return nextDeadline(preset.time, new Date(now))
  if (preset.type === 'duration') return null
  const hour = new Date(now)
  hour.setHours(hour.getHours() + 1, 0, 0, 0)
  return hour.getTime()
}

export class FocusEngine {
  constructor(store, { wall = Date.now, monotonic = () => performance.now(), onSnapshot = () => {}, onFinished = () => {}, onCommit = () => {}, onError = () => {} } = {}) {
    Object.assign(this, { store, wall, monotonic, onSnapshot, onFinished, onCommit, onError })
    const state = store.snapshot()
    this.timers = structuredClone(state.focusTimers)
    this.sessions = structuredClone(state.focusSessions)
    this.kind = state.focusPreferences.defaultKind
    this.anchor = monotonic()
    this.lastSave = this.anchor
    let interrupted = false
    for (const timer of Object.values(this.timers)) if (timer.status === 'running') { timer.status = 'paused'; interrupted = true }
    this.applyPreferences({ publish: false })
    if (interrupted) {
      const result = this.persist()
      if (!result.ok) store.notice = result.error
    }
  }

  snapshot() {
    const timers = structuredClone(this.timers), timer = timers.countdown
    timer.remainingMs = timer.reached ? 0 : Math.max(0, timer.deadlineAt !== null ? timer.deadlineAt - this.wall() : timer.targetMs - timer.elapsedMs)
    return { kind: this.kind, timers }
  }
  publish() { this.onSnapshot(this.snapshot()) }
  record(timer, endingAt) {
    if (!timer.id || timer.elapsedMs < 1000) return
    const session = { id: timer.id, kind: timer.kind, durationMs: timer.elapsedMs, startedAt: timer.startedAt, endedAt: endingAt, projectId: timer.projectId, projectName: timer.projectName, slices: structuredClone(timer.slices) }
    const existing = this.sessions.findIndex(item => item.id === timer.id)
    if (existing === -1) this.sessions.push(session)
    else if (this.sessions[existing].durationMs < session.durationMs) this.sessions[existing] = session
  }

  advance() {
    const mono = this.monotonic(), endingAt = this.wall()
    const delta = Math.max(0, mono - this.anchor)
    this.anchor = mono
    const completed = []
    for (const timer of Object.values(this.timers)) {
      const running = timer.status === 'running'
      const paused = timer.status === 'paused'
      if (timer.kind === 'countdown' && timer.reached && (running || paused)) {
        // Finish an older session that was still accruing overtime when saved.
        timer.status = 'finished'
        this.record(timer, endingAt)
        continue
      }
      if (timer.deadlineAt !== null && (running || paused)) {
        const beforeBell = Math.min(delta, Math.max(0, timer.deadlineAt - (endingAt - delta)))
        if (running) addFocusTime(timer, beforeBell, endingAt - (delta - beforeBell))
        if (endingAt >= timer.deadlineAt) {
          timer.reached = true
          timer.status = 'finished'
          this.record(timer, timer.deadlineAt)
          completed.push(timer.id)
        }
        continue
      }
      if (!running) continue
      if (timer.kind === 'stopwatch') { addFocusTime(timer, delta, endingAt); continue }
      const remainder = Math.max(0, timer.targetMs - timer.elapsedMs)
      const beforeBell = Math.min(remainder, delta)
      const recordedAt = endingAt - (delta - beforeBell)
      addFocusTime(timer, beforeBell, recordedAt)
      if (timer.elapsedMs >= timer.targetMs) {
        timer.reached = true
        timer.status = 'finished'
        this.record(timer, recordedAt)
        completed.push(timer.id)
      }
    }
    return completed
  }

  persist(lastCountdown) {
    const result = this.store.commitFocus(this.timers, this.sessions, lastCountdown)
    if (result.ok) { this.lastSave = this.monotonic(); this.onCommit(result.state) }
    return result
  }

  checkpoint() {
    const completed = this.advance()
    const result = this.persist()
    if (result.ok) {
      completed.forEach(id => this.onFinished(id))
      this.publish()
    }
    return result
  }

  tick() {
    const statuses = Object.values(this.timers).map(timer => timer.status)
    const completed = this.advance()
    const stopped = Object.values(this.timers).some((timer, index) => timer.status === 'finished' && statuses[index] !== 'finished')
    if (completed.length || stopped || (Object.values(this.timers).some(t => t.status === 'running') && this.monotonic() - this.lastSave >= 15_000)) {
      const result = this.persist()
      if (result.ok) completed.forEach(id => this.onFinished(id))
      else {
        for (const timer of Object.values(this.timers)) if (timer.status === 'running') timer.status = 'paused'
        this.onError(result.error)
      }
    }
    this.publish()
  }

  applyPreferences({ publish = true, applyDefaultKind = false } = {}) {
    const p = this.store.snapshot().focusPreferences
    const timer = this.timers.countdown
    if (timer.status === 'idle') timer.targetMs = p.countdownMinutes * 60_000
    if (applyDefaultKind && Object.values(this.timers).every(t => t.status === 'idle' || t.status === 'finished')) this.kind = p.defaultKind
    if (publish) this.publish()
  }

  quickStart(choice) {
    let preset
    if (choice === '25-minutes') preset = { type: 'duration', minutes: 25 }
    if (choice === 'next-hour') preset = { type: 'next-hour' }
    if (choice === 'repeat') preset = this.store.snapshot().lastCountdown
    if (!preset) return { ok: false, error: '暂时没有可重复的倒计时。' }
    return this.startCountdown(preset)
  }

  syncSessions(sessions) {
    this.sessions = structuredClone(sessions)
  }

  startCountdown(preset) {
    const completed = this.advance()
    const before = structuredClone({ timers: this.timers, sessions: this.sessions, kind: this.kind })
    const now = this.wall()
    const deadlineAt = countdownDeadline(preset, now)
    const targetMs = deadlineAt === null ? preset.minutes * 60_000 : deadlineAt - now
    const linked = resolveLinkedProject(this.store.snapshot())

    this.record(this.timers.countdown, now)
    if (this.timers.stopwatch.status === 'running') this.timers.stopwatch.status = 'paused'
    this.timers.countdown = {
      ...emptyTimer('countdown', targetMs),
      deadlineAt,
      id: crypto.randomUUID(),
      startedAt: now,
      status: 'running',
      projectId: linked?.id ?? null,
      projectName: linked?.name ?? null,
    }
    this.kind = 'countdown'
    return this.saveCommand(before, completed, preset)
  }

  command(command) {
    if (!command || !['start', 'pause', 'reset', 'kind', 'until'].includes(command.type) || (command.type === 'kind' && !FOCUS_KINDS.includes(command.kind))) return { ok: false, error: '无法更改专注状态。' }
    if (command.type === 'until') {
      try { nextDeadline(command.time, new Date(this.wall())) }
      catch (error) { return { ok: false, error: error.message } }
      return this.startCountdown({ type: 'until', time: command.time })
    }
    const completed = this.advance()
    const before = structuredClone({ timers: this.timers, sessions: this.sessions, kind: this.kind })
    const now = this.wall()
    const state = this.store.snapshot()
    const { focusPreferences: p, lastCountdown } = state
    let timer = this.timers[this.kind]
    let startedCountdown
    if (command.type === 'kind') {
      if (command.kind !== this.kind && timer.status === 'running') timer.status = 'paused'
      this.kind = command.kind
    } else if (command.type === 'pause') {
      if (timer.status === 'running') timer.status = 'paused'
    } else if (command.type === 'reset') {
      if (timer.status !== 'finished') this.record(timer, now)
      this.timers[this.kind] = emptyTimer(this.kind, p.countdownMinutes * 60_000)
    } else if (timer.status !== 'running') {
      if (timer.status === 'finished') {
        const previousDeadline = timer.deadlineAt
        this.timers[this.kind] = timer = emptyTimer(this.kind, p.countdownMinutes * 60_000)
        if (previousDeadline !== null) {
          const date = new Date(previousDeadline)
          const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
          startedCountdown = lastCountdown?.type === 'next-hour' ? lastCountdown : { type: 'until', time }
          timer.deadlineAt = countdownDeadline(startedCountdown, now)
          timer.targetMs = timer.deadlineAt - now
        }
      }
      if (!timer.id) {
        const linked = resolveLinkedProject(state)
        Object.assign(timer, { id: crypto.randomUUID(), startedAt: now, projectId: linked?.id ?? null, projectName: linked?.name ?? null })
        if (this.kind === 'countdown' && !startedCountdown) {
          startedCountdown = { type: 'duration', minutes: timer.targetMs / 60_000 }
        }
      }
      timer.status = 'running'
    }
    return this.saveCommand(before, completed, startedCountdown)
  }

  saveCommand(before, completed, lastCountdown) {
    this.anchor = this.monotonic()
    const result = this.persist(lastCountdown)
    if (!result.ok) {
      Object.assign(this, before)
      for (const t of Object.values(this.timers)) if (t.status === 'running') t.status = 'paused'
      this.publish()
      return result
    }
    completed.forEach(id => this.onFinished(id))
    this.publish()
    return { ok: true, focus: this.snapshot() }
  }

  pauseAll() {
    const completed = this.advance()
    const hasRunning = Object.values(this.timers).some(t => t.status === 'running')
    for (const timer of Object.values(this.timers)) if (timer.status === 'running') timer.status = 'paused'
    if (hasRunning || completed.length) {
      const result = this.persist()
      if (!result.ok) this.onError(result.error)
      else completed.forEach(id => this.onFinished(id))
    }
    this.publish()
  }

  finishAll() {
    this.advance()
    if (Object.values(this.timers).every(t => t.status === 'idle')) return true
    const before = structuredClone({ timers: this.timers, sessions: this.sessions })
    for (const kind of FOCUS_KINDS) {
      this.record(this.timers[kind], this.wall())
      this.timers[kind] = emptyTimer(kind, this.store.snapshot().focusPreferences.countdownMinutes * 60_000)
    }
    const result = this.persist()
    if (!result.ok) {
      Object.assign(this, before)
      for (const timer of Object.values(this.timers)) if (timer.status === 'running') timer.status = 'paused'
      this.onError(result.error)
      this.publish()
    }
    return result.ok
  }
}
