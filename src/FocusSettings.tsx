import { useEffect, useState } from 'react'
import { localDay as todayInput } from '../shared/calendar.mjs'
import { focusTotals, formatTimer, resolveLinkedProject } from '../shared/focus.mjs'
import { DateField, validDate } from './DateField'
import { Icon } from './icons'
import { Popover } from './Popover'
import { readFocusTime } from './FocusView'
import type { AppState, FocusPreferences, FocusSnapshot, FocusCommand } from './types'

export function FocusSettings({
  state,
  snapshot,
  pulse,
  writable,
  command,
  update,
  startUntil,
  addSession,
  deleteSession,
}: {
  pulse: number
  writable: boolean
  command: (action: FocusCommand) => Promise<boolean>
  state: AppState
  snapshot: FocusSnapshot
  update: (patch: Partial<FocusPreferences>) => Promise<boolean>
  startUntil: (time: string) => Promise<boolean>
  addSession: (date: string, minutes: number, projectId: string | null) => Promise<boolean>
  deleteSession: (id: string) => Promise<boolean>
}) {
  const clock = readFocusTime(snapshot)
  const [pulsing, setPulsing] = useState(false)
  useEffect(() => {
    if (!pulse) return
    setPulsing(true)
    const timeout = setTimeout(() => setPulsing(false), 320)
    return () => clearTimeout(timeout)
  }, [pulse])
  const [statistics, setStatistics] = useState(false)
  const [period, setPeriod] = useState<'today' | 'week'>('today')
  const [showAll, setShowAll] = useState(false)
  const [adding, setAdding] = useState(false)
  const [manualDate, setManualDate] = useState(() => todayInput())
  const [manualMinutes, setManualMinutes] = useState('30')
  const [manualProjectId, setManualProjectId] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [sessionBusy, setSessionBusy] = useState(false)
  const [hour, setHour] = useState(() => String(new Date(snapshot.timers.countdown.deadlineAt ?? Date.now() + 25 * 60_000).getHours()).padStart(2, '0'))
  const [minute, setMinute] = useState(() => String(new Date(snapshot.timers.countdown.deadlineAt ?? Date.now() + 25 * 60_000).getMinutes()).padStart(2, '0'))
  const [starting, setStarting] = useState(false)
  const validTime = /^\d{1,2}$/.test(hour) && Number(hour) < 24 && /^\d{1,2}$/.test(minute) && Number(minute) < 60
  const targetTime = `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`
  const p = state.focusPreferences
  const linked = resolveLinkedProject(state)
  const selectedProject = state.projects.find(item => item.id === state.selectedId)
  const linkLabel = p.linkedProject === null
    ? '不关联项目'
    : linked
      ? `关联 · ${linked.name}`
      : '跟随当前项目'
  const [minutes, setMinutes] = useState(String(p.countdownMinutes))
  useEffect(() => setMinutes(String(p.countdownMinutes)), [p.countdownMinutes])
  const valid = /^\d+$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 1440
  const validManual = writable && !sessionBusy && validDate(manualDate) && /^\d+$/.test(manualMinutes) && Number(manualMinutes) >= 1 && Number(manualMinutes) <= 1440
  const totals = focusTotals(state.focusSessions)
  const busy = ['running', 'paused'].includes(snapshot.timers.countdown.status)
  const allSessions = [...state.focusSessions].reverse()
  const visibleSessions = showAll ? allSessions : allSessions.slice(0, 4)

  const openManualAdd = () => {
    setAdding(current => {
      if (!current) {
        setManualDate(todayInput())
        setManualMinutes('30')
        setManualProjectId(linked?.id ?? '')
      }
      return !current
    })
    setDeletingId(null)
  }

  if (statistics) return <div className="focus-statistics page-enter">
    <button className="text-back" onClick={() => { setStatistics(false); setAdding(false); setDeletingId(null) }}><Icon name="arrow" size={16} />专注计时</button>
    <div className="stats-header">
      <h1>专注记录</h1>
      <button type="button" className="planner-quiet" disabled={!writable} onClick={openManualAdd}>
        <Icon name="plus" size={16} />{adding ? '收起' : '补录'}
      </button>
    </div>
    {adding && <form className="session-add-form page-enter" onSubmit={async event => {
      event.preventDefault()
      if (!validManual) return
      setSessionBusy(true)
      try {
        if (await addSession(manualDate, Number(manualMinutes), manualProjectId || null)) setAdding(false)
      } finally { setSessionBusy(false) }
    }}>
      <div className="session-add-grid">
        <div>
          <label className="field-label" htmlFor="manual-focus-date">专注日期</label>
          <DateField id="manual-focus-date" label="专注日期" value={manualDate} disabled={!writable || sessionBusy} onChange={setManualDate} />
        </div>
        <div>
          <label className="field-label" htmlFor="manual-focus-minutes">专注时长</label>
          <label className="custom-duration-field">
            <input id="manual-focus-minutes" className="text-input" aria-label="补录专注分钟数" inputMode="numeric" maxLength={4}
              disabled={!writable || sessionBusy} value={manualMinutes} onChange={event => setManualMinutes(event.target.value.replace(/[^0-9]/g, ''))} />
            <span aria-hidden="true">分钟</span>
          </label>
        </div>
      </div>
      {state.projects.length > 0 && <div className="session-add-project">
        <label className="field-label" htmlFor="manual-focus-project">关联项目</label>
        <select id="manual-focus-project" aria-label="补录关联项目" className="text-input" disabled={!writable || sessionBusy}
          value={manualProjectId} onChange={event => setManualProjectId(event.target.value)}>
          <option value="">不关联项目</option>
          {state.projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </div>}
      <div className="session-add-actions">
        <button type="button" className="button secondary" disabled={sessionBusy} onClick={() => setAdding(false)}>取消</button>
        <button type="submit" className="button primary" disabled={!validManual}>保存记录</button>
      </div>
    </form>}
    <div className="stats-period small-segment" role="group" aria-label="统计周期"><button className={period === 'today' ? 'active' : ''} aria-pressed={period === 'today'} onClick={() => setPeriod('today')}>今日</button><button className={period === 'week' ? 'active' : ''} aria-pressed={period === 'week'} onClick={() => setPeriod('week')}>本周</button></div>
    <div className="stats-value" aria-label={`${period === 'today' ? '今日' : '本周'}累计专注`}>{formatTimer(period === 'today' ? totals.todayMs : totals.weekMs)}</div>
    <div className="stats-caption">累计专注</div>
    {allSessions.length > 0 ? <>
      <div className="section-title"><span>最近记录</span><span className="section-count">{allSessions.length}</span></div>
      <div className="session-list">
        {visibleSessions.map(session => <div className="session-row" key={session.id}>
          <div>
            <span>{new Date(session.startedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</span>
            {session.projectName && <small>{session.projectName}</small>}
          </div>
          <div className="session-row-end">
            <span>{formatTimer(session.durationMs)}</span>
            {deletingId === session.id ? <span className="session-confirm">
              <button type="button" className="text-button" disabled={sessionBusy} onClick={() => setDeletingId(null)}>取消</button>
              <button type="button" className="text-button danger" disabled={!writable || sessionBusy} onClick={async () => {
                setSessionBusy(true)
                try { if (await deleteSession(session.id)) setDeletingId(null) }
                finally { setSessionBusy(false) }
              }}>确认删除</button>
            </span> : <button type="button" className="icon-button session-delete" aria-label="删除专注记录" disabled={!writable || sessionBusy} onClick={() => setDeletingId(session.id)}>
              <Icon name="trash" size={14} />
            </button>}
          </div>
        </div>)}
      </div>
      {allSessions.length > 4 && <button type="button" className="text-button session-toggle-all" onClick={() => setShowAll(value => !value)}>
        {showAll ? '收起记录' : `查看全部（共 ${allSessions.length} 条）`}
      </button>}
    </> : <p className="history-empty session-empty">还没有专注记录</p>}
  </div>
  return <div className="focus-settings page-enter">
    <div className="focus-kind-options" role="group" aria-label="计时方式">
      <button className={snapshot.kind === 'stopwatch' ? 'active' : ''} aria-pressed={snapshot.kind === 'stopwatch'} onClick={() => void command({ type: 'kind', kind: 'stopwatch' })}>正计时</button>
      <button className={snapshot.kind === 'countdown' ? 'active' : ''} aria-pressed={snapshot.kind === 'countdown'} onClick={() => void command({ type: 'kind', kind: 'countdown' })}>倒计时</button>
    </div>
    <div className="workspace-timer">
      <Popover className="focus-project-picker" label="关联项目" text={linkLabel} showChevron disabled={!writable}>
        {close => <>
          <button type="button" aria-pressed={p.linkedProject === 'selected'} onClick={() => { void update({ linkedProject: 'selected' }); close() }}>
            {selectedProject ? `跟随当前项目（${selectedProject.name}）` : '跟随当前项目'}
          </button>
          <button type="button" aria-pressed={p.linkedProject === null} onClick={() => { void update({ linkedProject: null }); close() }}>
            不关联项目
          </button>
          {state.projects.length > 0 && <div className="popover-divider" />}
          {state.projects.map(project => <button type="button" key={project.id} aria-pressed={p.linkedProject === project.id}
            onClick={() => { void update({ linkedProject: project.id }); close() }}>
            {project.name}
          </button>)}
        </>}
      </Popover>
      <div className={`workspace-time${pulsing ? ' completion-pulse' : ''}`}><span key={p.digitAnimation ? clock.text : 'time'} className={p.digitAnimation ? 'timer-tick' : undefined}>{clock.text}</span></div>
      <button className="button primary" disabled={!window.desktop} onClick={() => void command({ type: clock.running ? 'pause' : 'start' })}>{clock.running ? '暂停专注' : '开始专注'}</button>
      <button className="button secondary" disabled={snapshot.timers[snapshot.kind].status === 'idle'} onClick={() => void command({ type: 'reset' })}>保存并重置</button>
    </div>
    <button className="statistics-entry" onClick={() => setStatistics(true)}><span>专注记录</span><Icon name="chevron" size={16} /></button>
    {snapshot.kind === 'countdown' && <>
    <div className="section-title countdown-heading">{busy ? '倒计时时长 · 下次生效' : '倒计时时长'}</div>
    <div className="duration-presets" role="group" aria-label="常用专注时长">{[25, 45].map(value => <button key={value} aria-pressed={p.countdownMinutes === value} className={p.countdownMinutes === value ? 'active' : ''} onClick={() => void update({ countdownMinutes: value })}>{value}<span> 分钟</span></button>)}</div>
    <form className="custom-duration" onSubmit={async event => {
      event.preventDefault()
      if (valid && Number(minutes) !== p.countdownMinutes) await update({ countdownMinutes: Number(minutes) })
    }}>
      <label className="custom-duration-field">
        <input className="text-input" aria-label="自定义专注分钟数" inputMode="numeric" maxLength={4}
          value={minutes} onChange={event => setMinutes(event.target.value)} />
        <span aria-hidden="true">分钟</span>
      </label>
      <button type="submit" className="icon-button duration-confirm" aria-label="保存专注时长"
        disabled={!valid || Number(minutes) === p.countdownMinutes}><Icon name="check" size={16} /></button>
    </form>
    <div className="section-title countdown-heading">到指定时间</div>
    <form className="until-form" onSubmit={async event => {
      event.preventDefault()
      if (!validTime || starting || !window.desktop) return
      setStarting(true)
      try { await startUntil(targetTime) } finally { setStarting(false) }
    }}>
      <div className="until-inputs">
        <label className="until-field">
          <input className="text-input" aria-label="目标小时" inputMode="numeric" maxLength={2} value={hour}
            onChange={event => setHour(event.target.value.replace(/[^0-9]/g, ''))}
            onBlur={() => { if (hour) setHour(hour.padStart(2, '0')) }} />
          <span>时</span>
        </label>
        <span className="time-colon">:</span>
        <label className="until-field">
          <input className="text-input" aria-label="目标分钟" inputMode="numeric" maxLength={2} value={minute}
            onChange={event => setMinute(event.target.value.replace(/[^0-9]/g, ''))}
            onBlur={() => { if (minute) setMinute(minute.padStart(2, '0')) }} />
          <span>分</span>
        </label>
        <button className="button primary" type="submit" disabled={!validTime || starting || !window.desktop}>开始倒计时</button>
      </div>
    </form>
    </>}
  </div>
}
