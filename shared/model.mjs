import { countDays, dayOrdinal, localDay, validStartDate } from './calendar.mjs'
import { DEFAULT_SHORTCUT, validShortcut } from './shortcut.mjs'
import { MILESTONES } from './milestones.mjs'
import { emptyFocus, normalizeFocus } from './focus.mjs'
import { applyPlannerAction, emptyPlanner, normalizePlanner } from './planner.mjs'

export const TEXT_WIDGET_LIMITS = Object.freeze({ minSize: 12, maxSize: 72, maxLength: 500 })
const defaultTextWidget = { text: '', fontSize: 28 }

function normalizeTextWidget(value) {
  if (value === undefined) return { ...defaultTextWidget }
  const { minSize, maxSize, maxLength } = TEXT_WIDGET_LIMITS
  if (!value || typeof value.text !== 'string' || value.text.length > maxLength ||
      !Number.isInteger(value.fontSize) || value.fontSize < minSize || value.fontSize > maxSize) {
    throw new Error('小窗文本或字号无效。')
  }
  return { text: value.text, fontSize: value.fontSize }
}

export const SCHEMA_VERSION = 4
export function supportsSchema(version) {
  return version === undefined || [0, 1, 2, 3, SCHEMA_VERSION].includes(version)
}

export function emptyState() {
  return { schemaVersion: SCHEMA_VERSION, projects: [], archivedProjects: [], milestoneDates: {}, selectedId: null, hasCreatedProject: false, preferences: { theme: 'light', unit: 'en', showName: true, topmost: true, shortcut: DEFAULT_SHORTCUT, textWidget: { ...defaultTextWidget } }, ...emptyFocus(), planner: emptyPlanner() }
}

function nameValue(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60) throw new Error('项目名称需要 1–60 个字符。')
  return value.trim()
}

export function normalizeState(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.projects)) throw new Error('无法读取项目数据。')
  if (!supportsSchema(value.schemaVersion)) throw new Error('数据来自较新版本，请使用较新版本的 Day 打开。')
  const defaults = emptyState()
  const ids = new Set()
  const projects = value.projects.map((project) => {
    if (!project || typeof project.id !== 'string' || !project.id || project.id.length > 128 || ids.has(project.id) || dayOrdinal(project.startDate) === null) throw new Error('项目数据不完整。')
    ids.add(project.id)
    return { id: project.id, name: nameValue(project.name), startDate: project.startDate }
  })
  const archives = value.archivedProjects === undefined ? [] : value.archivedProjects
  if (!Array.isArray(archives)) throw new Error('历史项目数据不完整。')
  const archivedProjects = archives.map((project) => {
    if (!project || typeof project.id !== 'string' || !project.id || project.id.length > 128 || ids.has(project.id) ||
        dayOrdinal(project.startDate) === null || dayOrdinal(project.endDate) === null ||
        !Number.isInteger(project.days) || project.days !== countDays(project.startDate, project.endDate)) {
      throw new Error('历史项目数据不完整。')
    }
    ids.add(project.id)
    return { id: project.id, name: nameValue(project.name), startDate: project.startDate, endDate: project.endDate, days: project.days }
  })
  const prefs = value.preferences ?? {}
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) throw new Error('偏好数据不完整。')
  for (const [key, allowed] of [['theme', ['light', 'dark', 'system']], ['unit', ['en', 'zh']]]) {
    if (prefs[key] !== undefined && !allowed.includes(prefs[key])) throw new Error('偏好数据不完整。')
  }
  for (const key of ['showName', 'topmost']) {
    if (prefs[key] !== undefined && typeof prefs[key] !== 'boolean') throw new Error('偏好数据不完整。')
  }
  if (prefs.shortcut !== undefined && !validShortcut(prefs.shortcut)) throw new Error('全局快捷键无效。')
  const storedMilestones = value.milestoneDates ?? {}
  if (typeof storedMilestones !== 'object' || Array.isArray(storedMilestones)) throw new Error('里程碑数据不完整。')
  const milestoneDates = Object.fromEntries(projects.flatMap(project => {
    if (!Object.hasOwn(storedMilestones, project.id)) return []
    const dates = storedMilestones[project.id]
    if (!Array.isArray(dates) || dates.length > MILESTONES.length || dates.some(date => !MILESTONES.includes(countDays(project.startDate, date)))) throw new Error('里程碑日期无效。')
    return [[project.id, [...new Set(dates)]]]
  }))
  const focus = normalizeFocus(value)
  if (focus.focusPreferences.linkedProject !== null && focus.focusPreferences.linkedProject !== 'selected' && !projects.some(project => project.id === focus.focusPreferences.linkedProject)) {
    focus.focusPreferences.linkedProject = null
  }
  return { ...defaults, projects, archivedProjects, milestoneDates, selectedId: projects.some((project) => project.id === value.selectedId) ? value.selectedId : projects[0]?.id ?? null,
    hasCreatedProject: projects.length > 0 || value.hasCreatedProject === true,
    preferences: { theme: prefs.theme ?? defaults.preferences.theme, unit: prefs.unit ?? defaults.preferences.unit, showName: prefs.showName ?? defaults.preferences.showName, topmost: prefs.topmost ?? defaults.preferences.topmost, shortcut: prefs.shortcut ?? DEFAULT_SHORTCUT, textWidget: normalizeTextWidget(prefs.textWidget) }, ...focus, planner: normalizePlanner(value.planner) }
}

function changedProjectName(projects, value, current) {
  const name = nameValue(value)
  if (name === current?.name) return name
  if (name.length > 20) throw new Error('项目名称最多 20 个字符。')
  if (projects.some(project => project.id !== current?.id && project.name.toLowerCase() === name.toLowerCase())) throw new Error('已有同名项目。')
  return name
}

export function reduceState(current, action, today = localDay()) {
  if (!action || typeof action !== 'object') throw new Error('无法保存这项修改。')
  const next = structuredClone(current)
  switch (action.type) {
    case 'project:create': {
      if (!validStartDate(action.startDate, today)) throw new Error('请选择今天或过去的有效日期。')
      const project = { id: crypto.randomUUID(), name: changedProjectName(next.projects, action.name), startDate: action.startDate }
      next.projects.push(project)
      next.selectedId = project.id
      next.hasCreatedProject = true
      break
    }
    case 'project:update': {
      const project = next.projects.find((project) => project.id === action.id)
      if (!project) throw new Error('这个项目已不存在。')
      if (!validStartDate(action.startDate, today)) throw new Error('请选择今天或过去的有效日期。')
      project.name = changedProjectName(next.projects, action.name, project)
      if (project.startDate !== action.startDate) delete next.milestoneDates[project.id]
      project.startDate = action.startDate
      break
    }
    case 'project:select':
      if (!next.projects.some((project) => project.id === action.id)) throw new Error('这个项目已不存在。')
      next.selectedId = action.id
      break
    case 'project:delete': {
      const project = next.projects.find((project) => project.id === action.id)
      if (!project) throw new Error('这个项目已不存在。')
      if (dayOrdinal(today) === null) throw new Error('当前日期无效，项目尚未归档。')
      next.archivedProjects ??= []
      next.archivedProjects.push({ ...project, endDate: today, days: countDays(project.startDate, today) })
      const index = next.projects.findIndex(item => item.id === action.id)
      next.projects.splice(index, 1)
      if (next.selectedId === action.id) next.selectedId = (next.projects[index] ?? next.projects[index - 1])?.id ?? null
      if (next.focusPreferences.linkedProject === action.id) next.focusPreferences.linkedProject = null
      break
    }
    case 'project:milestone': {
      const project = next.projects.find(item => item.id === action.id && item.id === next.selectedId)
      if (!project || action.date !== today || !MILESTONES.includes(countDays(project.startDate, today))) throw new Error('当前项目还未到达该里程碑。')
      const dates = Object.hasOwn(next.milestoneDates, project.id) ? next.milestoneDates[project.id] : []
      next.milestoneDates = { ...next.milestoneDates, [project.id]: [...new Set([...dates, today])] }
      break
    }
    case 'preferences:update': {
      if (!action.patch || typeof action.patch !== 'object' || Array.isArray(action.patch) || Object.keys(action.patch).some((key) => !['theme', 'unit', 'showName', 'topmost', 'shortcut', 'textWidget'].includes(key))) throw new Error('无法保存这项偏好。')
      next.preferences = { ...next.preferences, ...action.patch }
      break
    }
    case 'focus:preferences': {
      if (!action.patch || typeof action.patch !== 'object' || Array.isArray(action.patch) || Object.keys(action.patch).some(key => !['defaultKind', 'countdownMinutes', 'digitAnimation', 'linkedProject', 'pauseOnLock'].includes(key))) throw new Error('无法保存这项专注偏好。')
      if (Object.hasOwn(action.patch, 'linkedProject')) {
        const link = action.patch.linkedProject
        if (link !== null && link !== 'selected' && !next.projects.some(project => project.id === link)) throw new Error('所选关联项目已不存在。')
      }
      next.focusPreferences = { ...next.focusPreferences, ...action.patch }
      break
    }
    case 'focus:session-add': {
      if (!validStartDate(action.date, today)) throw new Error('请选择今天或过去的有效日期。')
      if (!Number.isInteger(action.minutes) || action.minutes < 1 || action.minutes > 1440) throw new Error('专注时长需要为 1–1440 分钟。')
      let project = null
      if (action.projectId !== undefined && action.projectId !== null) {
        project = next.projects.find(item => item.id === action.projectId) ?? null
        if (!project) throw new Error('所选项目已不存在。')
      }
      const durationMs = action.minutes * 60_000
      const [year, month, day] = action.date.split('-').map(Number)
      const startOfDay = new Date(year, month - 1, day, 0, 0, 0, 0).getTime()
      let startedAt, endedAt
      if (action.date === today) {
        const now = Date.now()
        endedAt = now - startOfDay >= durationMs ? now : startOfDay + durationMs
        startedAt = endedAt - durationMs
      } else {
        const noon = startOfDay + 12 * 3_600_000
        startedAt = durationMs <= 12 * 3_600_000 ? noon : startOfDay
        endedAt = startedAt + durationMs
      }
      next.focusSessions.push({
        id: crypto.randomUUID(),
        kind: 'stopwatch',
        durationMs,
        startedAt,
        endedAt,
        projectId: project?.id ?? null,
        projectName: project?.name ?? null,
        slices: [{ date: action.date, durationMs }],
      })
      next.focusSessions.sort((a, b) => a.startedAt - b.startedAt)
      break
    }
    case 'focus:session-delete': {
      if (typeof action.id !== 'string' || !action.id) throw new Error('这条专注记录已不存在。')
      const index = next.focusSessions.findIndex(session => session.id === action.id)
      if (index === -1) throw new Error('这条专注记录已不存在。')
      next.focusSessions.splice(index, 1)
      break
    }
    case 'planner:day':
    case 'planner:note-save':
    case 'planner:note-complete':
    case 'planner:note-delete':
      applyPlannerAction(next.planner, action)
      break
    default: throw new Error('无法保存这项修改。')
  }
  return normalizeState(next)
}
