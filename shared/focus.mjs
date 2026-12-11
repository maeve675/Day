import { dayOrdinal, localDay } from './calendar.mjs'

export const FOCUS_KINDS = ['stopwatch', 'countdown']
export function emptyTimer(kind, targetMs = 25 * 60_000) {
  return { kind, id: null, status: 'idle', elapsedMs: 0, targetMs: kind === 'countdown' ? targetMs : 0, startedAt: null, projectId: null, projectName: null, slices: [], reached: false, deadlineAt: null, overtimeMs: 0 }
}
export function nextDeadline(time, now = new Date()) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('请输入有效的目标时间（00:00–23:59）。')
  const [hour, minute] = time.split(':').map(Number)
  const target = new Date(now)
  target.setHours(hour, minute, 0, 0)
  if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1)
  return target.getTime()
}
export function emptyFocus() {
  return { focusPreferences: { defaultKind: 'stopwatch', countdownMinutes: 25, digitAnimation: true, linkedProject: 'selected', pauseOnLock: true }, focusTimers: { stopwatch: emptyTimer('stopwatch'), countdown: emptyTimer('countdown') }, focusSessions: [], lastCountdown: null }
}
export function resolveLinkedProject(state) {
  const link = state.focusPreferences?.linkedProject
  if (link === null) return null
  const targetId = link === undefined || link === 'selected' ? state.selectedId : link
  if (!targetId) return null
  const project = state.projects.find(item => item.id === targetId)
  return project ? { id: project.id, name: project.name } : null
}
function normalizeLastCountdown(value) {
  if (value?.type === 'duration' && Number.isInteger(value.minutes) && value.minutes >= 1 && value.minutes <= 1440) {
    return { type: 'duration', minutes: value.minutes }
  }
  if (value?.type === 'until' && typeof value.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.time)) {
    return { type: 'until', time: value.time }
  }
  return value?.type === 'next-hour' ? { type: 'next-hour' } : null
}

const finite = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0
function slicesValue(slices) {
  if (!Array.isArray(slices) || slices.some(item => !item || dayOrdinal(item.date) === null || !finite(item.durationMs))) throw new Error('专注记录不完整。')
  return slices.map(({ date, durationMs }) => ({ date, durationMs }))
}
export function normalizeFocus(value) {
  const defaults = emptyFocus()
  const p = value.focusPreferences ?? defaults.focusPreferences
  const digitAnimation = p?.digitAnimation === undefined ? true : p.digitAnimation
  if (typeof digitAnimation !== 'boolean') throw new Error('数字动画偏好不完整。')
  const pauseOnLock = p?.pauseOnLock === undefined ? true : p.pauseOnLock
  if (typeof pauseOnLock !== 'boolean') throw new Error('锁屏暂停偏好不完整。')
  const linkedProject = p?.linkedProject === undefined ? 'selected' : p.linkedProject
  if (linkedProject !== null && (typeof linkedProject !== 'string' || !linkedProject || linkedProject.length > 128)) throw new Error('专注关联项目偏好不完整。')
  if (!p || !FOCUS_KINDS.includes(p.defaultKind) || !Number.isInteger(p.countdownMinutes) || p.countdownMinutes < 1 || p.countdownMinutes > 1440) throw new Error('专注偏好不完整。')
  const timers = {}
  for (const kind of FOCUS_KINDS) {
    const t = value.focusTimers?.[kind] ?? emptyTimer(kind, p.countdownMinutes * 60_000)
    const deadlineAt = t?.deadlineAt ?? null, overtimeMs = t?.overtimeMs ?? 0
    if (deadlineAt !== null && (kind !== 'countdown' || !finite(deadlineAt))) throw new Error('目标时间不完整。')
    if (!t || t.kind !== kind || !['idle', 'running', 'paused', 'finished'].includes(t.status) || !finite(t.elapsedMs) || !finite(t.targetMs) || !finite(overtimeMs) || (kind === 'countdown' && (t.targetMs < (deadlineAt === null ? 60_000 : 1) || t.targetMs > (deadlineAt === null ? 86_400_000 : 172_800_000))) || (t.id !== null && typeof t.id !== 'string') || (t.startedAt !== null && !finite(t.startedAt)) || typeof t.reached !== 'boolean') throw new Error('专注进度不完整。')
    if (t.status !== 'idle' && (!t.id || t.startedAt === null)) throw new Error('专注进度不完整。')
    timers[kind] = { ...t, deadlineAt, overtimeMs, slices: slicesValue(t.slices), projectId: typeof t.projectId === 'string' ? t.projectId : null, projectName: typeof t.projectName === 'string' ? t.projectName.slice(0, 60) : null }
  }
  const sessions = value.focusSessions ?? []
  const ids = new Set()
  if (!Array.isArray(sessions)) throw new Error('专注记录不完整。')
  const normalizedSessions = sessions.map(s => {
    if (!s || typeof s.id !== 'string' || !s.id || ids.has(s.id) || !FOCUS_KINDS.includes(s.kind) || !finite(s.durationMs) || !finite(s.startedAt) || !finite(s.endedAt)) throw new Error('专注记录不完整。')
    ids.add(s.id)
    return { id: s.id, kind: s.kind, durationMs: s.durationMs, startedAt: s.startedAt, endedAt: s.endedAt, projectId: typeof s.projectId === 'string' ? s.projectId : null, projectName: typeof s.projectName === 'string' ? s.projectName.slice(0, 60) : null, slices: slicesValue(s.slices) }
  })
  return { focusPreferences: { defaultKind: p.defaultKind, countdownMinutes: p.countdownMinutes, digitAnimation, linkedProject, pauseOnLock }, focusTimers: timers, focusSessions: normalizedSessions, lastCountdown: normalizeLastCountdown(value.lastCountdown) }
}

export function addFocusTime(timer, durationMs, endingAt) {
  let cursor = endingAt - durationMs
  while (cursor < endingAt) {
    const date = new Date(cursor)
    const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime()
    const end = Math.min(endingAt, midnight)
    const key = localDay(date)
    let slice = timer.slices.find(item => item.date === key)
    if (!slice) { slice = { date: key, durationMs: 0 }; timer.slices.push(slice) }
    slice.durationMs += end - cursor
    cursor = end
  }
  timer.elapsedMs += durationMs
}

export function formatTimer(milliseconds, roundUp = false) {
  const seconds = Math.max(0, (roundUp ? Math.ceil : Math.floor)(milliseconds / 1000))
  const hour = Math.floor(seconds / 3600), minute = Math.floor(seconds / 60) % 60, second = seconds % 60
  return hour ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}` : `${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`
}

export function focusTotals(sessions, now = new Date()) {
  const today = localDay(now), ordinal = dayOrdinal(today)
  const monday = ordinal - (now.getDay() + 6) % 7
  let todayMs = 0, weekMs = 0
  for (const session of sessions) for (const slice of session.slices) {
    const day = dayOrdinal(slice.date)
    if (slice.date === today) todayMs += slice.durationMs
    if (day >= monday && day <= ordinal) weekMs += slice.durationMs
  }
  return { todayMs, weekMs }
}
