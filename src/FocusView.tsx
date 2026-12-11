import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { formatTimer } from '../shared/focus.mjs'
import { Icon } from './icons'
import type { FocusCommand, FocusSnapshot } from './types'

export function readFocusTime(snapshot: FocusSnapshot) {
  const timer = snapshot.timers[snapshot.kind]
  const countdown = snapshot.kind === 'countdown'
  const remainingValue = timer.remainingMs ?? timer.targetMs - timer.elapsedMs
  const remaining = Math.max(0, remainingValue)
  const text = formatTimer(countdown ? remaining : timer.elapsedMs, countdown)
  return { timer, countdown, remaining, text, running: timer.status === 'running' }
}

export function FocusView({ snapshot, pulse, command, animateDigits }: { snapshot: FocusSnapshot; pulse: number; command: (command: FocusCommand) => void; animateDigits: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const { timer, countdown, remaining, text, running } = readFocusTime(snapshot)
  const [size, setSize] = useState(52)
  const [revealed, setRevealed] = useState(false)
  const revealTimer = useRef<number | undefined>(undefined)
  const [pulsing, setPulsing] = useState(false)
  useEffect(() => { if (!pulse) return; setPulsing(true); const timeout = setTimeout(() => setPulsing(false), 320); return () => clearTimeout(timeout) }, [pulse])
  useEffect(() => () => clearTimeout(revealTimer.current), [])
  useLayoutEffect(() => {
    const node = ref.current!
    const context = document.createElement('canvas').getContext('2d')!
    const fit = () => {
      const { width, height } = node.getBoundingClientRect()
      context.font = '350 100px "Inter Variable"'
      const space = countdown ? (Math.min(width, height) - 36) * .78 : width - 42
      const maximum = context.measureText(text.replace(/[0-9]/g, '8')).width / 100
      setSize(Math.max(16, Math.min(height * .29, space / maximum)))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(node)
    document.fonts.ready.then(fit)
    return () => observer.disconnect()
  }, [countdown, text.length])
  const reveal = () => {
    setRevealed(true)
    clearTimeout(revealTimer.current)
    revealTimer.current = window.setTimeout(() => setRevealed(false), 1800)
  }
  const progress = timer.targetMs ? Math.min(1, remaining / timer.targetMs) : 0
  return <div ref={ref} className={`focus-view ${timer.status} ${countdown ? 'is-countdown' : ''} ${revealed ? 'controls-revealed' : ''}`} style={{ '--timer-size': `${size}px` } as CSSProperties} onPointerLeave={() => { setRevealed(false); clearTimeout(revealTimer.current) }}>
    {countdown && <svg className="focus-ring" viewBox="0 0 100 100" aria-hidden="true"><circle className="ring-track" cx="50" cy="50" r="47" /><circle className="ring-progress" cx="50" cy="50" r="47" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - progress} /></svg>}
    <button className="timer-side timer-left" aria-label="切换为正计时" onClick={() => { command({ type: 'kind', kind: 'stopwatch' }); reveal() }}><Icon name="chevron" size={16} style={{ transform: 'rotate(180deg)' }} /></button>
    <div className="focus-face" data-no-drag="true" onClick={reveal}>
      <div className={`focus-time ${pulsing ? 'completion-pulse' : ''}`} aria-label={`${countdown ? '倒计时' : '正计时'} ${text}`}><span key={animateDigits ? `${snapshot.kind}-${text}` : snapshot.kind} className={`timer-digits${animateDigits ? ' timer-tick' : ''}`}>{text}</span></div>
    </div>
    <button className="timer-side timer-right" aria-label="切换为倒计时" onClick={() => { command({ type: 'kind', kind: 'countdown' }); reveal() }}><Icon name="chevron" size={16} /></button>
    <div className="focus-controls" data-no-drag="true">
      <button className="icon-button" aria-label={running ? '暂停专注' : '开始专注'} disabled={!window.desktop} onClick={() => { command({ type: running ? 'pause' : 'start' }); reveal() }}><Icon name={running ? 'pause' : 'play'} size={16} /></button>
      <button className="icon-button" aria-label="保存并重置专注" disabled={!window.desktop || timer.status === 'idle'} onClick={() => { command({ type: 'reset' }); reveal() }}><Icon name="reset" size={16} /></button>
    </div>
  </div>
}
