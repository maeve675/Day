import type { HolidayData } from '../shared/work-calendar.mjs'
export type Theme = 'light' | 'dark' | 'system'
export type Unit = 'en' | 'zh'
export type Edge = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

export interface Project {
  id: string
  name: string
  startDate: string
}

export interface ArchivedProject extends Project { endDate: string; days: number }

export interface TextWidgetSettings { text: string; fontSize: number }
export interface Preferences { theme: Theme; unit: Unit; showName: boolean; topmost: boolean; shortcut: string; textWidget: TextWidgetSettings }
export type FocusKind = 'stopwatch' | 'countdown'
export type FocusProjectLink = 'selected' | string | null
export interface FocusPreferences { defaultKind: FocusKind; countdownMinutes: number; digitAnimation: boolean; linkedProject: FocusProjectLink; pauseOnLock: boolean }
export interface FocusSlice { date: string; durationMs: number }
export interface FocusTimer { kind: FocusKind; id: string | null; status: 'idle' | 'running' | 'paused' | 'finished'; elapsedMs: number; targetMs: number; startedAt: number | null; projectId: string | null; projectName: string | null; slices: FocusSlice[]; reached: boolean; deadlineAt: number | null; overtimeMs: number; remainingMs?: number }
export interface FocusSession { id: string; kind: FocusKind; durationMs: number; startedAt: number; endedAt: number; projectId: string | null; projectName: string | null; slices: FocusSlice[] }
export interface FocusSnapshot { kind: FocusKind; timers: Record<FocusKind, FocusTimer> }
export type FocusCommand = { type: 'start' | 'pause' | 'reset' } | { type: 'kind'; kind: FocusKind } | { type: 'until'; time: string }
export type FocusResult = { ok: true; focus: FocusSnapshot } | { ok: false; error: string }
type LastCountdown = { type: 'duration'; minutes: number } | { type: 'until'; time: string } | { type: 'next-hour' }
export type PlannerArea = 'calendar' | 'notes'
export interface PlannerNote {
  id: string
  title: string
  body: string
  date: string | null
  completed: boolean
  createdAt: string
  updatedAt: string
}
export interface PlannerDay { marked: boolean; override: 'work' | 'rest' | null }
export interface PlannerState { notes: PlannerNote[]; days: Record<string, PlannerDay> }
export interface AppState { schemaVersion: 4; projects: Project[]; archivedProjects: ArchivedProject[]; milestoneDates: Record<string, string[]>; selectedId: string | null; hasCreatedProject: boolean; preferences: Preferences; focusPreferences: FocusPreferences; focusTimers: Record<FocusKind, FocusTimer>; focusSessions: FocusSession[]; lastCountdown: LastCountdown | null; planner: PlannerState }
export type Action =
  | { type: 'project:create'; name: string; startDate: string }
  | { type: 'project:update'; id: string; name: string; startDate: string }
  | { type: 'project:delete'; id: string }
  | { type: 'project:milestone'; id: string; date: string }
  | { type: 'project:select'; id: string }
  | { type: 'preferences:update'; patch: Partial<Preferences> }
  | { type: 'focus:preferences'; patch: Partial<FocusPreferences> }
  | { type: 'focus:session-add'; date: string; minutes: number; projectId?: string | null }
  | { type: 'focus:session-delete'; id: string }
  | { type: 'planner:day'; date: string; patch: Partial<PlannerDay> }
  | { type: 'planner:note-save'; id?: string; title: string; body: string; date: string | null }
  | { type: 'planner:note-complete'; id: string; completed: boolean }
  | { type: 'planner:note-delete'; id: string }
export type SaveResult = { ok: true; state: AppState } | { ok: false; error: string }

export type BackupResult = { ok: true; path: string } | { ok: false; error: string } | { canceled: true }

export interface ClipboardEntry { id: string; favorite: boolean; kind: 'text' | 'image'; preview: string }
export interface ClipboardData { entries: ClipboardEntry[]; shortcuts: string[]; notice: string }
export type ClipboardAction = 'copy' | 'paste' | 'favorite' | 'delete' | 'clear' | 'import'
export type ClipboardResult = { ok: true; imported?: number; removed?: number } | { ok: false; error: string }

export interface DesktopBridge {
  clipboardReady(): Promise<ClipboardData>
  clipboardAction(action: ClipboardAction, id?: string): Promise<ClipboardResult>
  onClipboard(callback: (data: ClipboardData) => void): () => void
  exportBackup(): Promise<BackupResult>
  restoreBackup(): Promise<BackupResult>
  onRestored(callback: () => void): () => void
  onVisibility(callback: (visible: boolean) => void): () => void
  ready(): Promise<{ state: AppState; holidays: HolidayData; visible: boolean; writable: boolean; notice: string; startup: boolean; startupAvailable: boolean }>
  dispatch(action: Action): Promise<SaveResult>
  setPanel(open: boolean): Promise<void>
  setTopmost(value: boolean): Promise<boolean>
  setStartup(value: boolean): Promise<boolean>
  startGesture(edge?: Edge): void
  stopGesture(): void
  onShowFocus(callback: () => void): () => void
  onSettings(callback: (target?: 'preferences' | 'calculator' | 'clipboard' | PlannerArea) => void): () => void
  onStartup(callback: (value: boolean) => void): () => void
  onGestureEnd(callback: () => void): () => void
  onState(callback: (state: AppState) => void): () => void
  onRefresh(callback: () => void): () => void
  focusReady(): Promise<FocusSnapshot>
  focusCommand(command: FocusCommand): Promise<FocusResult>
  onFocus(callback: (snapshot: FocusSnapshot) => void): () => void
  onFocusFinished(callback: (id: string) => void): () => void
  onFocusError(callback: (error: string) => void): () => void
}

declare global {
  interface Window { desktop?: DesktopBridge }
}
