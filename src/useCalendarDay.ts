import { useEffect, useState } from 'react'
import { localDay, nextRefreshDelay } from '../shared/calendar.mjs'

export function useCalendarDay() {
  const [today, setToday] = useState(localDay)
  useEffect(() => {
    let timer: number
    const refresh = () => {
      clearTimeout(timer)
      setToday(localDay())
      timer = window.setTimeout(refresh, nextRefreshDelay())
    }
    const removeNative = window.desktop?.onRefresh(refresh)
    refresh()
    addEventListener('focus', refresh)
    addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      removeNative?.()
      removeEventListener('focus', refresh)
      removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return today
}
