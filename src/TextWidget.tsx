import { useState } from 'react'
import type { CSSProperties, WheelEvent } from 'react'
import { TEXT_WIDGET_LIMITS } from '../shared/model.mjs'
import type { TextWidgetSettings } from './types'
import './text-widget.css'

export function TextWidgetDisplay({ value, preview = false }: { value: TextWidgetSettings; preview?: boolean }) {
  function scrollText(event: WheelEvent<HTMLDivElement>) {
    if (preview || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
    const text = event.currentTarget
    if (event.deltaY > 0 ? text.scrollTop + text.clientHeight < text.scrollHeight - 1 : text.scrollTop > 0) event.stopPropagation()
  }

  return <div className={`text-widget-display${preview ? ' text-widget-preview' : ''}`}>
    <div className="text-widget-content" style={{ '--widget-text-size': `${value.fontSize}px` } as CSSProperties}
      onWheel={scrollText}>{value.text}</div>
  </div>
}

export function TextWidgetEditor({ value, disabled, save }: {
  value: TextWidgetSettings
  disabled: boolean
  save: (value: TextWidgetSettings) => Promise<void>
}) {
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState(false)
  const { minSize, maxSize, maxLength } = TEXT_WIDGET_LIMITS
  return <form className="text-widget-editor" onSubmit={async event => {
    event.preventDefault()
    if (disabled || saving) return
    setSaving(true)
    try { await save(draft) } finally { setSaving(false) }
  }}>
    <label className="field-label" htmlFor="widget-text">显示内容</label>
    <textarea id="widget-text" className="text-input" rows={3} maxLength={maxLength} value={draft.text}
      onChange={event => setDraft({ ...draft, text: event.target.value })} />
    <div className="text-widget-size-label"><label htmlFor="widget-text-size">字号</label><output htmlFor="widget-text-size">{draft.fontSize} px</output></div>
    <input id="widget-text-size" className="text-widget-range" type="range" min={minSize} max={maxSize} value={draft.fontSize}
      onChange={event => setDraft({ ...draft, fontSize: event.target.valueAsNumber })} />
    <div className="field-label">预览</div>
    <TextWidgetDisplay value={draft.text ? draft : { ...draft, text: '在这里显示你的文字' }} preview />
    <div className="form-actions"><button type="submit" className="button primary" disabled={disabled || saving}>保存并显示</button></div>
  </form>
}

