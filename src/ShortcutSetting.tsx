import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { DEFAULT_SHORTCUT, validShortcut } from '../shared/shortcut.mjs'

export function ShortcutSetting({ value, disabled, update }: {
  value: string
  disabled: boolean
  update: (value: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [hint, setHint] = useState('')
  const [busy, setBusy] = useState(false)

  function capture(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Tab') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') { setDraft(null); setHint(''); event.currentTarget.blur(); return }
    const letter = /^Key([A-Z])$/.exec(event.code)?.[1]
    const digit = /^Digit([0-9])$/.exec(event.code)?.[1]
    const key = letter ?? digit ?? event.key
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return
    const next = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super', key].filter(Boolean).join('+')
    if (!validShortcut(next)) { setHint('请按住 Ctrl、Alt 或 Windows 键，再按字母、数字或功能键'); return }
    setDraft(next)
    setHint('')
  }

  async function save(value: string) {
    setBusy(true)
    try { if (await update(value)) { setDraft(null); setHint('') } }
    finally { setBusy(false) }
  }

  return <div className="shortcut-setting">
    <label className="field-label" htmlFor="global-shortcut">显示／隐藏小窗</label>
    <form onSubmit={event => { event.preventDefault(); if (draft !== null) void save(draft) }}>
      <input id="global-shortcut" className="text-input" readOnly disabled={disabled || busy} aria-describedby="shortcut-help"
        value={draft ?? value} placeholder="未设置" onKeyDown={capture} />
      <button className="button primary" disabled={disabled || busy || draft === null || draft === value}>保存</button>
    </form>
    <p id="shortcut-help">{hint || '点击输入框，再按下想使用的组合键'}</p>
    <div className="shortcut-actions">
      <button className="text-button" disabled={disabled || busy || !value} onClick={() => void save('')}>停用</button>
      <button className="text-button" disabled={disabled || busy || value === DEFAULT_SHORTCUT} onClick={() => void save(DEFAULT_SHORTCUT)}>恢复默认</button>
    </div>
  </div>
}

