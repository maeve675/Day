import type { AppState, FocusKind, FocusSession, FocusTimer } from '../src/types'
export const FOCUS_KINDS: FocusKind[]
export function emptyTimer(kind: FocusKind, targetMs?: number): FocusTimer
export function nextDeadline(time: string, now?: Date): number
export function emptyFocus(): Pick<AppState, 'focusPreferences' | 'focusTimers' | 'focusSessions' | 'lastCountdown'>
export function normalizeFocus(value: unknown): ReturnType<typeof emptyFocus>
export function addFocusTime(timer: FocusTimer, durationMs: number, endingAt: number): void
export function resolveLinkedProject(state: Pick<AppState, 'projects' | 'selectedId' | 'focusPreferences'>): { id: string; name: string } | null
export function formatTimer(milliseconds: number, roundUp?: boolean): string
export function focusTotals(sessions: FocusSession[], now?: Date): { todayMs: number; weekMs: number }
