import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { dayOrdinal, localDay } from '../shared/calendar.mjs'
import { dayStatus } from '../shared/work-calendar.mjs'
import type { Action, AppState, PlannerDay, PlannerNote } from './types'
import { DateField } from './DateField'
import { Icon } from './icons'
import './planner.css'

type Area = 'calendar' | 'notes'
type Override = PlannerDay['override']
type Draft = { id?: string; title: string; body: string; date: string; area: Area }
type Run = (action: Action, after?: () => void) => Promise<void>

const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const overrides: { value: Override; label: string }[] = [
  { value: null, label: '自动' },
  { value: 'work', label: '工作日' },
  { value: 'rest', label: '休息日' },
]

function shortDate(date: string) {
  const [, month, day] = date.split('-').map(Number)
  return `${month} 月 ${day} 日`
}

function noteOrder(a: PlannerNote, b: PlannerNote) {
  return Number(a.completed) - Number(b.completed) || b.updatedAt.localeCompare(a.updatedAt)
}

function NoteList({ notes, busy, writable, edit, toggle, showDate }: {
  notes: PlannerNote[]
  busy: boolean
  writable: boolean
  edit: (note: PlannerNote) => void
  toggle: (note: PlannerNote) => void
  showDate?: (date: string) => void
}) {
  return <ul className="planner-list">
    {notes.map(note => <li key={note.id} className={note.completed ? 'planner-note done' : 'planner-note'}>
      <button
        type="button"
        className="planner-check"
        aria-label={`${note.completed ? '重新打开' : '标为完成'} ${note.title}`}
        aria-pressed={note.completed}
        disabled={busy || !writable}
        onClick={() => toggle(note)}
      >{note.completed && <Icon name="check" size={13} />}</button>
      <div className="planner-note-details">
        <button type="button" className="planner-note-open" aria-label={`编辑 ${note.title}`} onClick={() => edit(note)}>
          <strong>{note.title}</strong>
          {note.body && <span>{note.body}</span>}
        </button>
        {showDate && (note.date
          ? <button type="button" className="planner-date-link" aria-label={`查看 ${note.date} 的日历`} onClick={() => showDate(note.date!)}>
            <Icon name="calendar" size={13} />{note.date}
          </button>
          : <span className="planner-unscheduled">未排期</span>)}
      </div>
    </li>)}
  </ul>
}

function NoteEditor({ draft, note, active, writable, busy, change, cancel, save, remove }: {
  draft: Draft
  note?: PlannerNote
  active: boolean
  writable: boolean
  busy: boolean
  change: (draft: Draft) => void
  cancel: () => void
  save: () => void
  remove: () => void
}) {
  const title = useRef<HTMLInputElement>(null)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (active && writable) title.current?.focus({ preventScroll: true })
  }, [active, writable])

  const canSave = writable && !busy && Boolean(draft.title.trim()) && (!draft.date || dayOrdinal(draft.date) !== null)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (canSave) save()
  }

  return <div className="planner-editor page-enter">
    <div className="planner-row">
      <h2>{note ? '编辑备忘录' : '新建备忘录'}</h2>
      <button type="button" className="planner-quiet" onClick={cancel} disabled={busy}>返回</button>
    </div>
    <form className="planner-fields" onSubmit={submit}>
      <label htmlFor="planner-note-title">标题</label>
      <input ref={title} id="planner-note-title" className="text-input" value={draft.title} maxLength={80}
        disabled={!writable || busy} autoComplete="off" required
        onChange={event => change({ ...draft, title: event.target.value })} />
      <label htmlFor="planner-note-body">内容</label>
      <textarea id="planner-note-body" className="text-input planner-note-body" value={draft.body} maxLength={4000}
        disabled={!writable || busy} rows={4} onChange={event => change({ ...draft, body: event.target.value })} />
      <label htmlFor="planner-note-date">关联日期</label>
      <div className="planner-date-field">
        <DateField id="planner-note-date" label="关联日期" value={draft.date} allowFuture required={false}
          disabled={!writable || busy} onChange={date => change({ ...draft, date })} />
        {draft.date && <button type="button" className="planner-quiet" disabled={!writable || busy} onClick={() => change({ ...draft, date: '' })}>取消日期</button>}
      </div>
      <div className="planner-editor-actions">
        {note && !confirm && <button type="button" className="planner-delete" disabled={!writable || busy} onClick={() => setConfirm(true)}>删除备忘录</button>}
        <button type="submit" className="button primary" disabled={!canSave}>保存备忘录</button>
      </div>
    </form>
    {confirm && <div className="planner-confirm">
      <span>删除这条备忘录？</span>
      <button type="button" className="planner-quiet" disabled={busy} onClick={() => setConfirm(false)}>取消</button>
      <button type="button" className="planner-delete" disabled={!writable || busy} onClick={remove}>确认删除</button>
    </div>}
  </div>
}

function Calendar({ selected, today, state, choose, run, writable, busy, add, edit, toggle }: {
  selected: string
  today: string
  state: AppState['planner']
  choose: (date: string) => void
  run: Run
  writable: boolean
  busy: boolean
  add: () => void
  edit: (note: PlannerNote) => void
  toggle: (note: PlannerNote) => void
}) {
  const [year, month, day] = selected.split('-').map(Number)
  const monthIndex = month - 1
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7
  const lastDay = new Date(year, month, 0).getDate()
  const selectedDay = state.days[selected]
  const selectedStatus = dayStatus(selected, selectedDay?.override)
  const noteCount = new Map<string, number>()
  for (const note of state.notes) {
    if (note.date) noteCount.set(note.date, (noteCount.get(note.date) ?? 0) + 1)
  }
  const notes = state.notes.filter(note => note.date === selected).sort(noteOrder)
  const statusText = selectedStatus.kind === 'rest' ? '休息日' : '工作日'

  const changeMonth = (delta: number) => {
    const next = new Date(year, monthIndex + delta, 1)
    const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
    next.setDate(Math.min(day, last))
    choose(localDay(next))
  }

  return <div className="planner-calendar page-enter">
    <div className="planner-row planner-month">
      <div className="planner-month-nav">
        <button type="button" className="icon-button" aria-label="上个月" disabled={year <= 1900 && month === 1}
          onClick={() => changeMonth(-1)}><Icon name="chevron" size={16} style={{ transform: 'rotate(180deg)' }} /></button>
        <strong aria-live="polite">{year} 年 {month} 月</strong>
        <button type="button" className="icon-button" aria-label="下个月" disabled={year >= 9999 && month === 12}
          onClick={() => changeMonth(1)}><Icon name="chevron" size={16} /></button>
      </div>
      <button type="button" className="planner-quiet" onClick={() => choose(today)}>今天</button>
    </div>
    <div className="planner-grid" role="group" aria-label="日期">
      {weekdays.map(weekday => <span key={weekday} className="planner-weekday">{weekday}</span>)}
      {Array.from({ length: offset }, (_, index) => <span key={`space-${index}`} />)}
      {Array.from({ length: lastDay }, (_, index) => {
        const indexDay = index + 1
        const date = localDay(new Date(year, monthIndex, indexDay))
        const value = state.days[date]
        const status = dayStatus(date, value?.override)
        const count = noteCount.get(date) ?? 0
        const kind = status.kind === 'rest' ? '休息日' : '工作日'
        const detail = [kind, status.label, value?.marked && '已标记', count && `${count} 条备忘录`].filter(Boolean).join(' · ')
        return <button type="button" key={date} className="planner-day" aria-label={date} aria-description={detail}
          title={detail} aria-pressed={date === selected} aria-current={date === today ? 'date' : undefined}
          onClick={() => choose(date)}>
          <span className="planner-day-number">{indexDay}</span>
          <span className="planner-day-flags" aria-hidden="true">
            {status.kind === 'rest' && <span className="planner-day-code is-rest">休</span>}
            {status.kind === 'work' && status.source !== 'weekday' && <span className="planner-day-code is-work">班</span>}
            {count > 0 && <i className="planner-note-dot" />}
            {value?.marked && <i className="planner-mark-dot" />}
          </span>
        </button>
      })}
    </div>

    <section className="planner-agenda" aria-label="当日安排">
      <div className="planner-row">
        <div className="planner-day-caption">
          <h2>{shortDate(selected)}</h2>
          <span>{statusText}{selectedStatus.label && ` · ${selectedStatus.label}`}{selectedStatus.source === 'manual' && ' · 手动'}</span>
        </div>
        <button type="button" className="planner-quiet planner-mark-button" aria-label="标记日期"
          aria-pressed={Boolean(selectedDay?.marked)} disabled={!writable || busy}
          onClick={() => void run({ type: 'planner:day', date: selected, patch: { marked: !selectedDay?.marked } })}>
          {selectedDay?.marked ? '取消标记' : '标记日期'}
        </button>
      </div>
      <div className="planner-options" role="group" aria-label="工作日与休息日">
        {overrides.map(option => <button type="button" key={option.label}
          aria-pressed={(selectedDay?.override ?? null) === option.value} disabled={!writable || busy}
          onClick={() => void run({ type: 'planner:day', date: selected, patch: { override: option.value } })}>{option.label}</button>)}
      </div>
      <div className="planner-row planner-agenda-notes">
        <h2>备忘录 <span>{notes.length}</span></h2>
        <button type="button" className="planner-quiet" onClick={add} disabled={!writable || busy}>
          <Icon name="plus" size={16} />添加备忘录
        </button>
      </div>
      {notes.length > 0
        ? <NoteList notes={notes} busy={busy} writable={writable} edit={edit} toggle={toggle} />
        : <p className="planner-empty">这天没有备忘录</p>}
    </section>
  </div>
}

export function Planner({ area, state, today, apply, setArea, active, writable = true }: {
  area: Area
  state: AppState['planner']
  today: string
  apply: (action: Action) => Promise<boolean>
  setArea: (area: Area) => void
  active: boolean
  writable?: boolean
}) {
  const [selected, setSelected] = useState(today)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'全部' | '待完成' | '已完成'>('全部')
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  const editor = draft?.area === area ? draft : null
  const isEditing = Boolean(editor)

  useEffect(() => {
    if (!active) return
    const scroll = root.current?.closest('.settings-scroll')
    if (scroll) scroll.scrollTop = 0
  }, [area, isEditing, active])

  const run: Run = async (action, after) => {
    if (saving.current || !writable) return
    saving.current = true
    setBusy(true)
    try {
      if (await apply(action)) after?.()
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  const add = () => setDraft({ title: '', body: '', date: area === 'calendar' ? selected : '', area })
  const edit = (note: PlannerNote) => setDraft({ id: note.id, title: note.title, body: note.body, date: note.date ?? '', area })
  const toggle = (note: PlannerNote) => void run({ type: 'planner:note-complete', id: note.id, completed: !note.completed })
  const showDate = (date: string) => {
    setDraft(null)
    setSelected(date)
    setArea('calendar')
  }

  function save(value: Draft) {
    void run({ type: 'planner:note-save', id: value.id, title: value.title.trim(), body: value.body, date: value.date || null }, () => {
      if (value.area === 'calendar' && value.date) setSelected(value.date)
      setDraft(current => current === value ? null : current)
    })
  }

  const query = search.trim().toLocaleLowerCase()
  const notes = state.notes.filter(note => {
    if (filter !== '全部' && note.completed !== (filter === '已完成')) return false
    return !query || `${note.title}\n${note.body}\n${note.date ?? ''}`.toLocaleLowerCase().includes(query)
  }).sort(noteOrder)

  return <div className="planner" ref={root}>
    {editor ? <NoteEditor
      key={editor.id ?? `${area}-new`}
      draft={editor}
      note={state.notes.find(note => note.id === editor.id)}
      active={active}
      writable={writable}
      busy={busy}
      change={setDraft}
      cancel={() => setDraft(null)}
      save={() => save(editor)}
      remove={() => {
        if (editor.id) {
          void run({ type: 'planner:note-delete', id: editor.id }, () => setDraft(current => current === editor ? null : current))
        }
      }}
    /> : area === 'calendar' ? <Calendar
      selected={selected} today={today} state={state} choose={setSelected} run={run}
      writable={writable} busy={busy} add={add} edit={edit} toggle={toggle}
    /> : <div className="planner-notes page-enter">
      <div className="planner-row">
        <input type="search" className="text-input planner-search" aria-label="搜索备忘录" placeholder="搜索备忘录"
          value={search} onChange={event => setSearch(event.target.value)} autoComplete="off" />
        <button type="button" className="button primary planner-add-note" onClick={add} disabled={!writable || busy}>
          <Icon name="plus" size={16} />新建备忘录
        </button>
      </div>
      <div className="planner-options" role="group" aria-label="筛选备忘录">
        {(['全部', '待完成', '已完成'] as const).map(option =>
          <button type="button" key={option} aria-pressed={filter === option} onClick={() => setFilter(option)}>{option}</button>)}
      </div>
      {notes.length > 0
        ? <NoteList notes={notes} busy={busy} writable={writable} edit={edit} toggle={toggle} showDate={showDate} />
        : <p className="planner-empty">{query || filter !== '全部' ? '没有匹配的备忘录' : '还没有备忘录'}</p>}
    </div>}
  </div>
}
