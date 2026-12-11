import { useId, useRef, useState } from 'react'
import { dayOrdinal, localDay as todayInput, validStartDate } from '../shared/calendar.mjs'
import { Icon } from './icons'

function dateString(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function validDate(value: string) {
  return validStartDate(value)
}

export function DateField({
  value,
  onChange,
  id = 'start-date',
  label = '开始日期',
  allowFuture = false,
  required = true,
  disabled = false,
}: {
  value: string
  onChange: (value: string) => void
  id?: string
  label?: string
  allowFuture?: boolean
  required?: boolean
  disabled?: boolean
}) {
  const calendarId = useId()
  const isValid = allowFuture ? dayOrdinal(value) !== null : validDate(value)
  const initial = isValid ? value : todayInput()
  const [month, setMonth] = useState(() => { const [year, month] = initial.split('-').map(Number); return new Date(year, month - 1, 1) })
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  const year = month.getFullYear(), monthIndex = month.getMonth()
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7
  const now = new Date()
  const nextDisabled = allowFuture
    ? year >= 9999 && monthIndex === 11
    : year > now.getFullYear() || (year === now.getFullYear() && monthIndex >= now.getMonth())

  return <div className="date-field">
    <input id={id} aria-label={label} className="text-input date-input" type="text" inputMode="numeric" placeholder="YYYY-MM-DD" maxLength={10} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} required={required} autoComplete="off" />
    <button type="button" ref={trigger} className="icon-button calendar-trigger" aria-label={`选择${label}`} disabled={disabled}
      popoverTarget={calendarId} onClick={() => {
        if (!popover.current?.matches(':popover-open')) {
          const base = (allowFuture ? dayOrdinal(value) !== null : validDate(value)) ? value : todayInput()
          const [y, m] = base.split('-').map(Number)
          setMonth(new Date(y, m - 1, 1))
        }
      }}><Icon name="calendar" size={16} /></button>
    <div ref={popover} popover="auto" className="date-popover" id={calendarId} role="dialog" aria-label={`选择${label}`}>
      <div className="calendar-heading"><button type="button" className="icon-button" aria-label="上个月" disabled={year === 1900 && monthIndex === 0} onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><Icon name="chevron" size={16} style={{ transform: 'rotate(180deg)' }} /></button><span>{year} 年 {monthIndex + 1} 月</span><button type="button" className="icon-button" aria-label="下个月" disabled={nextDisabled} onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><Icon name="chevron" size={16} /></button></div>
      <div className="calendar-grid">{['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day} className="calendar-weekday">{day}</span>)}{Array.from({ length: offset }, (_, index) => <span key={`empty-${index}`} />)}{Array.from({ length: daysInMonth }, (_, index) => {
        const day = index + 1
        const date = dateString(year, monthIndex, day)
        return <button type="button" key={day} disabled={!allowFuture && date > todayInput()} aria-label={date} aria-pressed={date === value} className={`calendar-day ${date === value ? 'chosen' : ''} ${date === todayInput() ? 'today' : ''}`} onClick={() => { onChange(date); popover.current?.hidePopover(); trigger.current?.focus() }}>{day}</button>
      })}</div>
    </div>
  </div>
}
