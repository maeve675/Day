import { version } from '../package.json'
import brandImage from '../assets/brand.gif'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { localDay as todayInput, countDays } from '../shared/calendar.mjs'
import { formatTimer } from '../shared/focus.mjs'
import { MILESTONES } from '../shared/milestones.mjs'
import { Popover } from './Popover'
import './workspace.css'
import { ShortcutSetting } from './ShortcutSetting'
import { configureHolidayData } from '../shared/work-calendar.mjs'
import { emptyState, reduceState } from '../shared/model.mjs'
import { useCalendarDay } from './useCalendarDay'
import { Icon } from './icons'
import { DateField, validDate } from './DateField'
import { Switch } from './Switch'
import { FocusView } from './FocusView'
import { FocusSettings } from './FocusSettings'
import { TextWidgetDisplay, TextWidgetEditor } from './TextWidget'
import { ClipboardPanel } from './ClipboardPanel'
import './clipboard.css'
import { Calculator } from './Calculator'
import { Planner } from './Planner'
import { useFocus } from './useFocus'
import type { ClipboardData, Action, Edge, PlannerArea, Preferences, Project, Theme, Unit } from './types'

const params = new URLSearchParams(location.search)
const PANEL_EXIT_MS = 100
type PanelArea = 'home' | 'preferences' | 'calculator' | 'clipboard' | PlannerArea
const widgetModes = ['days', 'focus', 'favorites', 'text'] as const
const widgetLabels = { days: '项目坚持天数', focus: '专注', favorites: '剪贴板收藏', text: '自定义文本' }
const panelAreas = [
  { id: 'home', label: '首页', menuLabel: '首页' },
  { id: 'calendar', label: '日历', menuLabel: '日历' },
  { id: 'notes', label: '备忘', menuLabel: '备忘录' },
  { id: 'clipboard', label: '剪贴板', menuLabel: '剪贴板' },
  { id: 'calculator', label: '计算器', menuLabel: '计算器' },
  { id: 'preferences', label: '设置', menuLabel: '偏好设置' },
] as const
const preferenceSections = [
  { id: 'appearance', title: '外观', description: '主题、天数单位、数字动画' },
  { id: 'text-widget', title: '小窗文本', description: '编辑显示内容和字号' },
  { id: 'window', title: '窗口与启动', description: '置顶、自启动、锁屏暂停、快捷键' },
  { id: 'data', title: '数据与备份', description: '数据位置、备份与恢复' },
  { id: 'about', title: '关于 Day', description: '版本、使用手册' },
] as const
type PreferenceSection = (typeof preferenceSections)[number]['id'] | 'guide'
const edges: Edge[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']

function DayNumber({ days, unit, name, showName, pulse, picker }: { picker?: React.ReactNode; pulse: boolean; days: number; unit: Unit; name: string; showName: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const [fontSize, setFontSize] = useState(96)
  const [previous, setPrevious] = useState<{ days: number; unit: Unit; name: string } | null>(null)
  const prior = useRef({ days, unit, name })

  useLayoutEffect(() => {
    const node = container.current!
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')!
    const fit = () => {
      const { width, height } = node.getBoundingClientRect()
      context.font = '350 100px "Inter Variable"'
      const widest = Math.max(context.measureText(String(days)).width, context.measureText(String(previous?.days ?? days)).width)
      // Keep the digits in their original proportions; only change the font size.
      setFontSize(Math.max(18, Math.min(height * (showName ? 0.44 : 0.49), (width - 36) / (widest / 100))))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(node)
    document.fonts.ready.then(fit)
    return () => observer.disconnect()
  }, [days, previous?.days, showName])

  useEffect(() => {
    if (prior.current.days === days && prior.current.unit === unit && prior.current.name === name) return
    setPrevious(prior.current)
    prior.current = { days, unit, name }
    const timer = window.setTimeout(() => setPrevious(null), 280)
    return () => window.clearTimeout(timer)
  }, [days, unit, name])

  const content = (value: { days: number; unit: Unit; name: string }, pulsing = false) => <>
    <div className={pulsing ? "day-value completion-pulse" : "day-value"}>{value.days}</div>
    <div className="day-unit">{value.unit === 'zh' ? '天' : value.days === 1 ? 'Day' : 'Days'}</div>
    {showName && <div className="project-caption">{value.name}</div>}
  </>

  return <div ref={container} className="day-display" style={{ '--number-size': `${fontSize}px` } as CSSProperties}>
    <div className={`day-content ${previous ? 'number-enter' : ''}`} key={`${days}-${unit}-${name}`} aria-label={`${name} ${days} ${unit === 'zh' ? '天' : days === 1 ? 'Day' : 'Days'}`}>{content({ days, unit, name }, pulse)}</div>
    {picker}
    {previous && <div className="day-content number-exit" aria-hidden="true">{content(previous)}</div>}
  </div>
}

function ProjectForm({ project, onSave, onBack, onDelete, disabled, focusMs, projects }: { projects: Project[]; focusMs: number; project: Project | null; onSave: (name: string, date: string) => void; onBack: () => void; onDelete?: () => void; disabled: boolean }) {
  const [name, setName] = useState(project?.name ?? '')
  const [date, setDate] = useState(project?.startDate ?? todayInput())
  const [deleting, setDeleting] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => { const timer = setTimeout(() => nameRef.current?.focus(), 300); return () => clearTimeout(timer) }, [])
  const duplicate = name.trim() !== project?.name && projects.some(item => item.id !== project?.id && item.name.trim().toLowerCase() === name.trim().toLowerCase())
  const validName = name.trim().length <= 20 || name.trim() === project?.name
  const valid = !disabled && !duplicate && validName && name.trim().length > 0 && validDate(date)
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && deleting && !event.defaultPrevented) {
        event.preventDefault()
        setDeleting(false)
      }
    }
    document.addEventListener('keydown', keydown)
    return () => document.removeEventListener('keydown', keydown)
  }, [deleting])
  return <div className="form-page page-enter">
    <button className="text-back" onClick={onBack}><Icon name="arrow" size={16} />项目</button>
    <h2>{project ? '编辑项目' : '新建项目'}</h2>
    <form onSubmit={(event) => { event.preventDefault(); if (valid) onSave(name.trim(), date) }}>
      <label className="field-label" htmlFor="project-name">项目名称</label>
      <input id="project-name" ref={nameRef} className="text-input" autoComplete="off" maxLength={Math.max(20, project?.name.length ?? 0)} placeholder="项目名称" value={name} onChange={(event) => setName(event.target.value)} required />
      {duplicate && <p className="field-error" role="status">已有同名项目</p>}
      {!validName && <p className="field-error" role="status">项目名称最多 20 个字符</p>}
      <label className="field-label date-label" htmlFor="start-date">开始日期</label>
      <DateField value={date} onChange={setDate} />
      <div className="form-actions"><button className="button secondary" type="button" onClick={onBack}>取消</button><button className="button primary" type="submit" disabled={!valid}>{project ? '保存修改' : '创建项目'}</button></div>
    </form>
    {project && <div className="preference-row project-focus-total"><span>该项目累计专注时长</span><strong>{formatTimer(focusMs)}</strong></div>}
    {project && <div className="delete-area">{deleting ? <div className="delete-confirm page-enter"><span>删除并归档这个项目？</span><div><button className="text-button" onClick={() => setDeleting(false)}>取消</button><button className="text-button danger" disabled={disabled} onClick={onDelete}>确认删除</button></div></div> : <button className="text-button danger" disabled={disabled} onClick={() => setDeleting(true)}>删除项目</button>}</div>}
  </div>
}

export function App() {
  const [state, setState] = useState(emptyState)
  const [loaded, setLoaded] = useState(!window.desktop)
  const [writable, setWritable] = useState(true)
  const [saving, setSaving] = useState(false)
  const [visible, setVisible] = useState(!window.desktop)
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupNotice, setBackupNotice] = useState('')
  const [pulseKey, setPulseKey] = useState('')
  const pulseTimer = useRef<number | undefined>(undefined)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const today = useCalendarDay()
  const { projects, selectedId, preferences: { theme, unit, showName, topmost, shortcut, textWidget } } = state
  const [open, setOpen] = useState(params.has('settings'))
  const [panelLeaving, setPanelLeaving] = useState(false)
  const panelOpen = useRef(open)
  const panelTimer = useRef<number | null>(null)
  const [preference, setPreference] = useState<PreferenceSection | null>(null)
  const [navOffset, setNavOffset] = useState(0)
  const [navTick, setNavTick] = useState(0)
  const [navDirection, setNavDirection] = useState(1)
  const navLastWheel = useRef(0)
  const visibleNav = Array.from({ length: 3 }, (_, index) => panelAreas[(navOffset + index) % panelAreas.length])
  const overflowNav = panelAreas.filter(item => !visibleNav.some(visible => visible.id === item.id))
  const [area, setArea] = useState<PanelArea>(params.has('settings') ? 'preferences' : 'home')
  const [mode, setMode] = useState<(typeof widgetModes)[number]>('days')
  const [clipboardData, setClipboardData] = useState<ClipboardData>({ entries: [], shortcuts: [], notice: '' })
  const [clipboardVisit, setClipboardVisit] = useState(0)
  const moveWidget = (direction: number) => setMode(current => {
    const index = widgetModes.indexOf(current) + direction
    return widgetModes[Math.min(widgetModes.length - 1, Math.max(0, index))]
  })
  const lastWheel = useRef(0)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const [managing, setManaging] = useState(false)
  const [projectFeedback, setProjectFeedback] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const [form, setForm] = useState<Project | 'new' | null>(null)
  const [startup, setStartup] = useState(false)
  const [startupAvailable, setStartupAvailable] = useState(false)
  const [systemDark, setSystemDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches)
  const [gesture, setGesture] = useState(false)
  const [pinFeedback, setPinFeedback] = useState(false)
  const selected = projects.find((project) => project.id === selectedId)
  const days = selected ? countDays(selected.startDate, today) : 0
  const milestone = selected && MILESTONES.includes(days) ? selected.id + ':' + today + ':' + selected.startDate : ''
  const recorded = selected && Object.hasOwn(state.milestoneDates, selected.id) && state.milestoneDates[selected.id].includes(today)
  const pulse = pulseKey !== '' && pulseKey === milestone && mode === 'days' && !open && visible

  useEffect(() => {
    if (!window.desktop || !selected || !milestone || recorded || !loaded || !writable || !visible || open || panelLeaving || mode !== 'days') return
    void window.desktop.dispatch({ type: 'project:milestone', id: selected.id, date: today }).then(result => {
      if (!result.ok) return
      setPulseKey(milestone)
      window.clearTimeout(pulseTimer.current)
      pulseTimer.current = window.setTimeout(() => setPulseKey(''), 340)
    }).catch(() => {})
  }, [milestone, recorded, loaded, writable, visible, open, panelLeaving, mode, selected?.id, today])

  useEffect(() => () => window.clearTimeout(pulseTimer.current), [])
  const panelTitle = area === 'preferences' ? '偏好设置' : area === 'calculator' ? '计算器' : area === 'clipboard' ? '剪贴板' : area === 'notes' ? '备忘录' : panelAreas.find(item => item.id === area)!.label
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (scroll.current) scroll.current.scrollTop = 0 }, [area, mode, managing, form, showHistory, preference])
  const actualTheme = theme === 'system' ? systemDark ? 'dark' : 'light' : theme

  const setPanel = useCallback((value: boolean) => {
    if (value === panelOpen.current) {
      if (panelTimer.current !== null) {
        window.clearTimeout(panelTimer.current)
        panelTimer.current = null
        setPanelLeaving(false)
      }
      return
    }
    if (panelTimer.current !== null) return

    function switchView() {
      panelTimer.current = null
      document.querySelectorAll<HTMLElement>(':popover-open').forEach(panel => panel.hidePopover())
      panelOpen.current = value
      setPanelLeaving(false)
      setOpen(value)
      void window.desktop?.setPanel(value)
      if (!value) { setNavOffset(0); setNavTick(0); setForm(null); setShowHistory(false); setManaging(false); setPreference(null) }
    }

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      switchView()
    } else {
      setPanelLeaving(true)
      panelTimer.current = window.setTimeout(switchView, PANEL_EXIT_MS)
    }
  }, [])
  useEffect(() => () => {
    if (panelTimer.current !== null) window.clearTimeout(panelTimer.current)
    panelTimer.current = null
  }, [])
  const selectArea = useCallback((next: PanelArea) => {
    setArea(next)
    if (next === 'clipboard') setClipboardVisit(visit => visit + 1)
    if (next === 'home') setMode(current => current === 'days' || current === 'focus' ? current : 'days')
    setManaging(false)
    setPreference(null)
    setProjectFeedback('')
    setForm(null)
    setShowHistory(false)
  }, [])
  const openSettings = useCallback((target?: 'preferences' | 'calculator' | 'clipboard' | PlannerArea) => {
    selectArea(target ?? 'home')
    setPanel(true)
  }, [selectArea, setPanel])
  const openTextWidget = () => {
    selectArea('preferences')
    setPreference('text-widget')
    setPanel(true)
  }
  const showFocus = useCallback(() => {
    setMode('focus')
    setPanel(false)
    setError('')
  }, [setPanel])
  const focus = useFocus(message => { setError(message); setPanel(true) })
  const openNew = () => {
    setArea('home')
    setMode('days')
    setManaging(true)
    setForm('new')
    setPanel(true)
  }

  useEffect(() => {
    document.documentElement.dataset.theme = actualTheme
  }, [actualTheme])

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const change = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    const bridge = window.desktop
    if (!bridge) return
    let active = true
    const unsubscribe = bridge.onClipboard(setClipboardData)
    bridge.clipboardReady().then(data => { if (active) setClipboardData(data) }).catch(() => {})
    return () => { active = false; unsubscribe() }
  }, [])

  useEffect(() => {
    const bridge = window.desktop
    if (!bridge) return
    let active = true
    const refresh = () => bridge.ready().then((result) => {
      if (!active) return
      configureHolidayData(result.holidays)
      setState(result.state)
      setWritable(result.writable)
      setNotice(result.notice)
      setVisible(result.visible)
      setStartup(result.startup)
      setStartupAvailable(result.startupAvailable)
      setLoaded(true)
      if (!result.writable) openSettings('preferences')
    }).catch(() => { if (active) { setError('无法读取本地数据，请重新打开应用。'); setWritable(false); setLoaded(true); setPanel(true) } })
    void refresh()
    const removeRestored = bridge.onRestored(() => { setForm(null); setShowHistory(false); void refresh() })
    const removeVisibility = bridge.onVisibility(setVisible)
    const removeState = bridge.onState(setState)
    const removeSettings = bridge.onSettings(openSettings)
    const removeShowFocus = bridge.onShowFocus(showFocus)
    const removeStartup = bridge.onStartup(setStartup)
    const removeGesture = bridge.onGestureEnd(() => setGesture(false))
    return () => { active = false; removeSettings(); removeShowFocus(); removeStartup(); removeGesture(); removeState(); removeRestored(); removeVisibility() }
  }, [openSettings, setPanel, showFocus])

  useEffect(() => {
    const stop = () => { setGesture(false); window.desktop?.stopGesture() }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector(':popover-open')) return
      if (open && showHistory) setShowHistory(false)
      else if (open && form && panelTimer.current === null) setForm(null)
      else if (open && area === 'home' && managing) setManaging(false)
      else if (open && area === 'preferences' && preference) setPreference(preference === 'guide' ? 'about' : null)
      else if (open && (area === 'preferences' || area === 'calculator' || area === 'clipboard')) selectArea('home')
      else setPanel(false)
    }
    addEventListener('pointerup', stop)
    addEventListener('pointercancel', stop)
    addEventListener('blur', stop)
    addEventListener('keydown', key)
    return () => { removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); removeEventListener('blur', stop); removeEventListener('keydown', key) }
  }, [open, form, showHistory, area, managing, preference, selectArea, setPanel])

  function startGesture(event: ReactPointerEvent<HTMLElement>, edge?: Edge) {
    if (event.pointerType === 'touch' || event.button !== 0 || (event.target as HTMLElement).closest('button,input,form,label,[role="tablist"],[data-no-drag]')) return
    if (!window.desktop) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setGesture(true)
    window.desktop.startGesture(edge)
  }

  async function applyAction(action: Action) {
    try {
      const result = window.desktop ? await window.desktop.dispatch(action) : { ok: true as const, state: reduceState(state, action) }
      if (!result.ok) { setError(result.error); return false }
      setState(result.state)
      setError('')
      return true
    } catch { setError('保存失败，修改尚未写入，请重试。'); return false }
  }

  async function saveProject(name: string, startDate: string) {
    setSaving(true)
    const action: Action = form && form !== 'new' ? { type: 'project:update', id: form.id, name, startDate } : { type: 'project:create', name, startDate }
    if (await applyAction(action)) { setForm(null); setProjectFeedback(action.type === 'project:create' ? '项目已创建并选中' : '已保存修改') }
    setSaving(false)
  }

  async function deleteProject() {
    if (!form || form === 'new') return
    setSaving(true)
    if (await applyAction({ type: 'project:delete', id: form.id })) { setForm(null); setProjectFeedback('项目已归档') }
    setSaving(false)
  }

  async function runBackup(restore: boolean) {
    if (!window.desktop || backupBusy) return
    setBackupBusy(true)
    setBackupNotice('')
    setError('')
    try {
      const result = await (restore ? window.desktop.restoreBackup() : window.desktop.exportBackup())
      if ('canceled' in result) return
      if (!result.ok) { setBackupNotice(result.error); return }
      setBackupNotice((restore ? '恢复完成。恢复前的数据已备份到 ' : '备份已保存到 ') + result.path)
    } catch { setBackupNotice('备份操作未完成，请重试。') }
    finally { setBackupBusy(false) }
  }

  const updatePreferences = (patch: Partial<Preferences>) => applyAction({ type: 'preferences:update', patch })
  const setTheme = (theme: Theme) => updatePreferences({ theme })
  const setUnit = (unit: Unit) => updatePreferences({ unit })
  const setShowName = (showName: boolean) => { void updatePreferences({ showName }) }

  async function changeTopmost(value: boolean) {
    if (!await updatePreferences({ topmost: value })) return
    setPinFeedback(true)
    setTimeout(() => setPinFeedback(false), 280)
  }

  async function selectProject(id: string, close?: () => void) {
    if (selectedId === id) { close?.(); return }
    if (await applyAction({ type: 'project:select', id })) {
      setProjectFeedback('已切换项目')
      close?.()
    }
  }

  const projectOptions = (close: () => void) => projects.map(project => <button type="button" key={project.id}
    aria-pressed={project.id === selectedId} disabled={!writable || saving} onClick={() => void selectProject(project.id, close)}>
    {project.name}
  </button>)

  return <main
    className={`window-shell ${open ? 'is-settings' : ''} ${panelLeaving ? 'is-panel-leaving' : ''} ${gesture ? 'is-dragging' : ''} ${pinFeedback ? 'pin-feedback' : ''}`}
    style={{ '--panel-exit-duration': `${PANEL_EXIT_MS}ms` } as CSSProperties}
    onContextMenu={event => {
      event.preventDefault()
      if (open) return
      if (mode === 'text') openTextWidget()
      else openSettings(mode === 'favorites' ? 'clipboard' : undefined)
    }}
  >
    <div className="window-surface">
      <section className={`home-view mode-${mode}`} aria-label={widgetLabels[mode]} inert={open} onPointerDown={(event) => startGesture(event)}
        onWheel={event => { const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY; if (Math.abs(delta) < 8 || Date.now() - lastWheel.current < 400) return; lastWheel.current = Date.now(); moveWidget(delta > 0 ? 1 : -1) }}
        onTouchStart={event => { const t = event.touches[0]; touchStart.current = { x: t.clientX, y: t.clientY } }}
        onTouchEnd={event => { const start = touchStart.current; touchStart.current = null; if (!start) return; const t = event.changedTouches[0], dx = t.clientX - start.x, dy = t.clientY - start.y; if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy) * 1.5) moveWidget(dx < 0 ? 1 : -1) }}>
        <div className="mode-page days-page" inert={mode !== 'days'} aria-hidden={mode !== 'days'}>{loaded && (selected ? <DayNumber days={days} unit={unit} name={selected.name} showName={false} pulse={pulse}
          picker={showName && mode === 'days' && !open ? <Popover className="widget-project-picker project-caption" label="切换项目" text={selected.name} disabled={!writable || projects.length < 2}>{projectOptions}</Popover> : undefined} /> : <button className="empty-add" aria-label="新建项目" onClick={openNew}><Icon name="plus" size={46} /></button>)}</div>
        <div className="mode-page focus-page" inert={mode !== 'focus'} aria-hidden={mode !== 'focus'}><FocusView {...focus} animateDigits={state.focusPreferences.digitAnimation} /></div>
        <div className="mode-page favorite-page" inert={mode !== 'favorites'} aria-hidden={mode !== 'favorites'}>
          {mode === 'favorites' && !open && <ClipboardPanel data={clipboardData} compact />}
        </div>
        <div className="mode-page text-page" inert={mode !== 'text'} aria-hidden={mode !== 'text'}>
          {loaded && (textWidget.text.trim()
            ? <TextWidgetDisplay value={textWidget} />
            : <button className="empty-add" aria-label="添加小窗文本" onClick={openTextWidget}><Icon name="plus" size={42} /></button>)}
        </div>
        <div className="mode-dots" aria-hidden="true">{widgetModes.map(item => <i className={mode === item ? 'active' : ''} key={item} />)}</div>
      </section>

      <section className="settings-view" aria-label={panelTitle} inert={!open} aria-hidden={!open}>
        <header className="settings-header" onPointerDown={event => startGesture(event)} onWheel={event => {
          if (!(event.target instanceof Element) || !event.target.closest('.panel-nav, .workspace-more')) return
          if (event.target.closest('.popover-items')) return
          const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX
          const time = performance.now()
          if (Math.abs(delta) < 5 || time - navLastWheel.current < 200) return
          navLastWheel.current = time
          const direction = delta > 0 ? 1 : -1
          setNavDirection(direction)
          setNavOffset(offset => (offset + direction + panelAreas.length) % panelAreas.length)
          setNavTick(tick => tick + 1)
        }}>
          <img className="brand" src={brandImage} alt="Day" draggable={false} />
          <nav className="panel-nav" aria-label="小窗工具" title="滚轮切换工具入口">
            <div key={navTick} className="panel-nav-track" data-direction={navTick ? navDirection : undefined}>
            {visibleNav.map(item => <button
              type="button"
              key={item.id}
              aria-pressed={area === item.id}
              onClick={() => selectArea(item.id)}
            >{item.label}</button>)}
            </div>
          </nav>
          <Popover className="workspace-more" label="更多" icon={<Icon name="more" size={16} />} selected={!visibleNav.some(item => item.id === area)}>
            {close => <>{overflowNav.map(item => <button key={item.id} type="button" aria-pressed={area === item.id} onClick={() => { selectArea(item.id); close() }}>{item.menuLabel}</button>)}</>}
          </Popover>
          <button className="icon-button close-settings" aria-label="收起设置" onClick={() => setPanel(false)}><Icon name="close" size={16} /></button>
        </header>
        <div className="settings-body">
          {area === 'home' && !managing && <div className="tabs workspace-tabs" role="group" aria-label="首页模式">
            <span className="tab-indicator" style={{ transform: mode === 'focus' ? 'translateX(100%)' : undefined }} />
            <button aria-pressed={mode === 'days'} onClick={() => setMode('days')}>项目天数</button>
            <button aria-pressed={mode === 'focus'} onClick={() => setMode('focus')}>专注计时</button>
          </div>}
          <div className={`settings-scroll${area === 'home' && managing && !form && !showHistory ? ' project-scroll' : ''}`} ref={scroll}>
            {(error || notice) && <div className="data-notice" role={error ? 'alert' : 'status'}>{error || notice}</div>}
            {area === 'clipboard' ? <ClipboardPanel key={clipboardVisit} data={clipboardData} /> : area === 'calculator' ? <><h1>计算器</h1><Calculator active={open} /></> : area === 'calendar' || area === 'notes' ? <>
              <h1>{panelTitle}</h1><Planner
              area={area}
              state={state.planner}
              today={today}
              apply={applyAction}
              setArea={selectArea}
              active={open}
              writable={loaded && writable}
            /></> : area === 'home' && mode === 'days' ? <div className={managing && !form && !showHistory ? 'project-manager' : 'page-enter'} key="projects">
              {!managing ? <div className="project-overview">
                {selected ? <><div className="project-summary">
                  <Popover className="summary-picker" label="切换项目" text={selected.name} showChevron disabled={!writable || projects.length < 2}>{projectOptions}</Popover>
                  <div className="overview-days"><strong>{days}</strong><span>{unit === 'zh' ? '天' : days === 1 ? 'Day' : 'Days'}</span></div>
                  <p>开始于 {selected.startDate}</p>
                </div></> : <div className="project-summary empty-summary"><button className="button primary" disabled={!loaded || !writable} onClick={openNew}><Icon name="plus" size={16} />新建项目</button></div>}
                <button className="statistics-entry" onClick={() => { setManaging(true); setProjectFeedback('') }}><span>管理我的项目</span><Icon name="chevron" size={16} /></button>
              </div> : showHistory ? <div className="page-enter">
                <button className="text-back" onClick={() => setShowHistory(false)}><Icon name="arrow" size={16} />项目</button>
                <h2>历史项目</h2>
                {state.archivedProjects.length === 0 ? <p className="history-empty">还没有历史项目</p> : <div className="project-history">
                  {[...state.archivedProjects].reverse().map(project => <div className="history-project" key={project.id}>
                    <div><strong>{project.name}</strong><span>{project.startDate} — {project.endDate}</span></div>
                    <span>{project.days}<small> 天</small></span>
                  </div>)}
                </div>}
              </div> : form ? <ProjectForm key={form === 'new' ? 'new' : form.id} project={form === 'new' ? null : form} focusMs={form === 'new' ? 0 : state.focusSessions.reduce((sum, session) => sum + (session.projectId === form.id ? session.durationMs : 0), 0)}
                onSave={saveProject} projects={projects} onBack={() => setForm(null)} onDelete={deleteProject} disabled={!loaded || !writable || saving} /> : <>
                <div className="project-toolbar">
                  <button className="text-back" onClick={() => setManaging(false)}><Icon name="arrow" size={16} />首页</button>
                  <div><h1>项目管理</h1><button className="button primary" disabled={!loaded || !writable} onClick={openNew}><Icon name="plus" size={16} />新建</button></div>
                  <div role="status" className="project-feedback">{projectFeedback || `共 ${projects.length} 个项目`}</div>
                </div>
                <div className="project-list" role="radiogroup" aria-label="主页显示的项目">
                  {projects.map((project) => <div key={project.id} className={`project-row ${selectedId === project.id ? 'selected' : ''}`}>
                    <button role="radio" aria-checked={selectedId === project.id} aria-label={project.name} className="project-select" disabled={!writable || saving} onClick={() => void selectProject(project.id)}><span className="radio-mark">{selectedId === project.id && <span />}</span><span className="project-meta"><span className="project-title">{project.name}</span><span className="project-date">{project.startDate.replaceAll('-', '.')} 开始</span></span><span className="project-days">{countDays(project.startDate, today)}<span> 天</span></span></button>
                    <button className="icon-button edit-project" aria-label={`编辑${project.name}`} onClick={() => setForm(project)}><Icon name="edit" size={16} /></button>
                  </div>)}
                </div>
                <button className="statistics-entry" onClick={() => setShowHistory(true)}>历史项目<Icon name="chevron" size={16} /></button>
              </>}
            </div> : area === 'home' ? <FocusSettings state={state} snapshot={focus.snapshot} pulse={focus.pulse} command={focus.command} writable={loaded && writable}
              update={patch => applyAction({ type: 'focus:preferences', patch })} startUntil={time => focus.command({ type: 'until', time })}
              addSession={(date, minutes, projectId) => applyAction({ type: 'focus:session-add', date, minutes, projectId })}
              deleteSession={id => applyAction({ type: 'focus:session-delete', id })} /> : <div className="page-enter" key={preference ?? 'preferences'}>
              <button className="text-back" onClick={() => preference ? setPreference(preference === 'guide' ? 'about' : null) : selectArea('home')}><Icon name="arrow" size={16} />{preference ? preference === 'guide' ? '关于 Day' : '偏好设置' : '首页'}</button>
              <h1>{preference === 'guide' ? '使用手册' : preferenceSections.find(section => section.id === preference)?.title ?? '偏好设置'}</h1>
              {!preference && <div className="preference-sections">{preferenceSections.map(section => <button key={section.id} aria-label={section.title} onClick={() => setPreference(section.id)}>
                <span>{section.title}<small>{section.description}</small></span><Icon name="chevron" size={16} />
              </button>)}</div>}
              {preference === 'text-widget' && <TextWidgetEditor value={textWidget} disabled={!loaded || !writable} save={async value => {
                if (await updatePreferences({ textWidget: value })) { setMode('text'); setPanel(false) }
              }} />}
              {preference === 'appearance' && <>
              <div className="theme-options" role="group" aria-label="主题">
                {([{ value: 'light', label: '浅色', icon: 'sun' }, { value: 'dark', label: '深色', icon: 'moon' }, { value: 'system', label: '跟随系统', icon: 'system' }] as const).map((option) => <button key={option.value} className={`theme-option ${theme === option.value ? 'active' : ''}`} aria-label={option.label} aria-pressed={theme === option.value} onClick={() => setTheme(option.value)}><span className={`theme-sample sample-${option.value}`} aria-hidden="true"><span>12</span><i /></span><span className="theme-label"><Icon name={option.icon} size={16} />{option.label}</span></button>)}
              </div>
              <div className="preference-row unit-row"><span>天数单位</span><div className="small-segment" role="group" aria-label="天数单位"><button className={unit === 'en' ? 'active' : ''} aria-pressed={unit === 'en'} onClick={() => setUnit('en')}>Day</button><button className={unit === 'zh' ? 'active' : ''} aria-pressed={unit === 'zh'} onClick={() => setUnit('zh')}>天</button></div></div>
              <div className="preference-row"><span>显示项目名称</span><Switch label="显示项目名称" value={showName} onChange={setShowName} /></div>
              <div className="preference-row"><span>计时数字跳动动画</span><Switch label="数字跳动动画" value={state.focusPreferences.digitAnimation} onChange={digitAnimation => void applyAction({ type: 'focus:preferences', patch: { digitAnimation } })} /></div>
              </>}
              {preference === 'window' && <>
              <div className="preference-row"><span>始终置顶</span><Switch label="始终置顶" value={topmost} onChange={changeTopmost} /></div>
              <div className="preference-row"><span>开机自启动</span><Switch label="开机自启动" value={startup} disabled={!startupAvailable} onChange={async (value) => { try { setStartup(window.desktop ? await window.desktop.setStartup(value) : value) } catch { setError('自启动设置未能保存，请重试。') } }} /></div>
              <div className="preference-row"><span>锁屏时自动暂停专注</span><Switch label="锁屏时自动暂停专注" value={state.focusPreferences.pauseOnLock} onChange={pauseOnLock => void applyAction({ type: 'focus:preferences', patch: { pauseOnLock } })} /></div>
              <ShortcutSetting value={shortcut} disabled={!loaded || !writable || !window.desktop} update={async shortcut => {
                const saved = await updatePreferences({ shortcut })
                if (saved && notice.includes('全局快捷键')) setNotice(notice.replace('全局快捷键未能注册，请在窗口与启动中更换。', '').trim())
                return saved
              }} />
              </>}
              {preference === 'data' && <>
              <div className="preference-row"><span>数据位置</span><code>%APPDATA%\Day</code></div>
              <div className="backup-actions">
                <button className="button secondary" onClick={() => void runBackup(false)} disabled={backupBusy || !loaded || !window.desktop}>导出备份</button>
                <button className="button secondary" onClick={() => void runBackup(true)} disabled={backupBusy || !loaded || !window.desktop}>恢复备份</button>
              </div>
              {backupNotice && <p className="backup-notice" role="status">{backupNotice}</p>}
              </>}
              {preference === 'about' && <><div className="preference-row"><span>版本</span><span>{version}</span></div>
                <button className="statistics-entry" onClick={() => setPreference('guide')}>使用手册<Icon name="chevron" size={16} /></button></>}
              {preference === 'guide' && <dl className="workspace-guide">
                <dt>小窗</dt><dd>右键打开面板，滚轮依次切换天数、专注、剪贴板收藏和自定义文本。右键文本小窗可编辑内容和字号。</dd>
                <dt>项目天数</dt><dd>在首页点「管理我的项目」。开始当天计为第 1 天，删除的项目进入历史。</dd>
                <dt>专注计时</dt><dd>在首页选择正计时或倒计时，开始后可暂停或保存并重置。专注记录显示今日与本周的累计时长。</dd>
                <dt>日历与备忘</dt><dd>选日期可标记、修改排班和添加备忘。备忘录中的日期可跳回月历。</dd>
                <dt>更多</dt><dd>从右上角打开剪贴板、计算器或偏好设置。数据与备份可为当前数据导出 ZIP 或恢复备份。</dd>
              </dl>}
            </div>}
          </div>
        </div>
      </section>
    </div>
    {!open && edges.map((edge) => <div key={edge} className={`resize-edge resize-${edge}`} onPointerDown={(event) => { event.stopPropagation(); startGesture(event, edge) }} aria-hidden="true" />)}
  </main>
}
