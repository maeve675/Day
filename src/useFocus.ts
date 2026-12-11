import { useCallback, useEffect, useRef, useState } from 'react'
import { emptyFocus } from '../shared/focus.mjs'
import type { FocusCommand, FocusSnapshot } from './types'

export function useFocus(onError: (message: string) => void) {
  const [snapshot, setSnapshot] = useState<FocusSnapshot>(() => ({ kind: 'stopwatch', timers: emptyFocus().focusTimers }))
  const [pulse, setPulse] = useState(0)
  const error = useRef(onError)
  error.current = onError
  const sound = useRef<HTMLAudioElement | null>(null)
  useEffect(() => {
    const bridge = window.desktop
    if (!bridge) return
    let active = true
    const removeSnapshot = bridge.onFocus(setSnapshot)
    const removeFinished = bridge.onFocusFinished(() => {
      setPulse(value => value + 1)
      sound.current ??= new Audio(new URL('../assets/focus-chime.wav', import.meta.url).href)
      sound.current.volume = 0.3
      sound.current.currentTime = 0
      void sound.current.play().catch(() => {})
    })
    const removeError = bridge.onFocusError(message => error.current(message))
    bridge.focusReady().then(value => { if (active) setSnapshot(value) }).catch(() => { if (active) error.current('无法读取专注进度，请重新打开应用。') })
    return () => { active = false; removeSnapshot(); removeFinished(); removeError() }
  }, [])
  const command = useCallback(async (command: FocusCommand) => {
    if (!window.desktop) return false
    try {
      const result = await window.desktop.focusCommand(command)
      if (result.ok) { setSnapshot(result.focus); return true }
      else error.current(result.error)
    } catch { error.current('专注进度未能保存，请重试。') }
    return false
  }, [])
  return { snapshot, pulse, command }
}
