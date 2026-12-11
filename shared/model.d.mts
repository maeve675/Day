import type { AppState, Action } from '../src/types'
export function emptyState(): AppState
export function normalizeState(value: unknown): AppState
export function reduceState(current: AppState, action: Action, today?: string): AppState
export const SCHEMA_VERSION: 4
export function supportsSchema(version: unknown): boolean

export const TEXT_WIDGET_LIMITS: Readonly<{ minSize: number; maxSize: number; maxLength: number }>
