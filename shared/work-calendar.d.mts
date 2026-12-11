export type DayKind = 'work' | 'rest'
export type DayStatus = Readonly<{ kind: DayKind; source: 'manual' | 'official' | 'weekday'; label: string | null }>
export interface Holiday { name: string; start: string; end: string; workdays: string[] }
export interface HolidayYear { year: number; published?: string; url?: string; holidays: Holiday[] }
export interface HolidayData { version: 1; years: HolidayYear[] }
export let OFFICIAL_HOLIDAY_NOTICES: ReadonlyArray<Readonly<{ year: number; published?: string; url?: string }>>
export function normalizeHolidayData(value: unknown): HolidayData
export function configureHolidayData(value: HolidayData): void
export function hasOfficialSchedule(date: string): boolean
export function dayStatus(date: string, override?: DayKind | null): DayStatus
