import { dayOrdinal } from './calendar.mjs'

const dayOverrides = [null, 'work', 'rest']

export function emptyPlanner() {
  return { notes: [], days: {} }
}

function noteFields(note) {
  if (typeof note.title !== 'string' || !note.title.trim() || note.title.trim().length > 80) {
    throw new Error('备忘标题需要 1–80 个字符。')
  }
  if (typeof note.body !== 'string' || note.body.length > 4000) {
    throw new Error('备忘正文最多 4000 个字符。')
  }
  if (note.date !== null && dayOrdinal(note.date) === null) {
    throw new Error('请选择有效的备忘日期。')
  }
  return { title: note.title.trim(), body: note.body, date: note.date }
}

function isTimestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function validDayControls(day) {
  return day && typeof day.marked === 'boolean' && dayOverrides.includes(day.override)
}

export function normalizePlanner(value) {
  if (value === undefined) return emptyPlanner()
  if (!value || !Array.isArray(value.notes) || !value.days || typeof value.days !== 'object' || Array.isArray(value.days)) {
    throw new Error('无法读取日历与备忘录。')
  }
  const ids = new Set()
  const notes = value.notes.map(note => {
    if (!note || typeof note.id !== 'string' || !note.id || note.id.length > 128 || ids.has(note.id) ||
      typeof note.completed !== 'boolean' || !isTimestamp(note.createdAt) || !isTimestamp(note.updatedAt)) {
      throw new Error('备忘数据不完整。')
    }
    ids.add(note.id)
    return {
      id: note.id,
      ...noteFields(note),
      completed: note.completed,
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
    }
  })
  const days = {}
  for (const [date, day] of Object.entries(value.days)) {
    if (dayOrdinal(date) === null || !validDayControls(day)) throw new Error('日期标记数据不完整。')
    if (day.marked || day.override !== null) days[date] = { marked: day.marked, override: day.override }
  }
  return { notes, days }
}

// The caller supplies the writable clone of the app state.
export function applyPlannerAction(planner, action) {
  if (action.type === 'planner:day') {
    if (dayOrdinal(action.date) === null || !action.patch || typeof action.patch !== 'object' ||
      Array.isArray(action.patch) || Object.keys(action.patch).some(key => !['marked', 'override'].includes(key))) {
      throw new Error('请选择有效的日历日期。')
    }
    const day = { marked: false, override: null, ...planner.days[action.date], ...action.patch }
    if (!validDayControls(day)) throw new Error('无法保存这项日期标记。')
    if (day.marked || day.override !== null) planner.days[action.date] = day
    else delete planner.days[action.date]
    return
  }

  const now = new Date().toISOString()
  if (action.type === 'planner:note-save' && action.id === undefined) {
    planner.notes.push({
      id: crypto.randomUUID(),
      ...noteFields(action),
      completed: false,
      createdAt: now,
      updatedAt: now,
    })
    return
  }
  const index = planner.notes.findIndex(note => note.id === action.id)
  if (index === -1) throw new Error('这条备忘已不存在。')
  const note = planner.notes[index]

  switch (action.type) {
    case 'planner:note-save':
      Object.assign(note, noteFields(action), { updatedAt: now })
      break
    case 'planner:note-complete':
      if (typeof action.completed !== 'boolean') throw new Error('无法更新这条备忘。')
      note.completed = action.completed
      note.updatedAt = now
      break
    case 'planner:note-delete':
      planner.notes.splice(index, 1)
      break
  }
}
