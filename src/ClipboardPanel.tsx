import { useRef, useState } from 'react'
import { Icon } from './icons'
import type { ClipboardAction, ClipboardData } from './types'

export function ClipboardPanel({ data, compact = false }: { data: ClipboardData; compact?: boolean }) {
  const [favorites, setFavorites] = useState(false)
  const [query, setQuery] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const pendingCopy = useRef<Promise<void> | null>(null)
  const needle = compact ? '' : query.trim().toLocaleLowerCase()
  const regularCount = data.entries.filter(entry => !entry.favorite).length
  const entries = data.entries.filter(entry => {
    if ((compact || favorites) && !entry.favorite) return false
    if (needle && !entry.preview.toLocaleLowerCase().includes(needle)) return false
    return true
  })
  async function act(action: ClipboardAction, id?: string) {
    if (!window.desktop) return
    if (action === 'import' || action === 'clear') setBusy(true)
    try {
      const result = await window.desktop.clipboardAction(action, id)
      if (!result.ok) setFeedback(result.error)
      else if (action === 'copy') setFeedback('已复制')
      else if (action === 'paste') setFeedback('已发送粘贴')
      else if (action === 'delete') setFeedback('已删除')
      else if (action === 'clear') { setConfirmClear(false); setFeedback(result.removed ? `已清空 ${result.removed} 条非收藏记录` : '') }
      else if (result.imported !== undefined) setFeedback(`已导入 ${result.imported} 条文字记录`)
      else setFeedback('')
    } catch { setFeedback('剪贴板操作未完成，请重试') }
    finally { setBusy(false) }
  }
  return <section className={compact ? 'clipboard-panel clipboard-compact' : 'clipboard-panel'} aria-label={compact ? '剪贴板收藏' : '剪贴板'}>
    {compact ? <h2>收藏</h2> : <>
      <header className="clipboard-heading"><h1>剪贴板</h1><kbd className={data.shortcuts.length ? 'keycap' : 'keycap-muted'}>{data.shortcuts.includes('Ctrl+\x60') ? 'Ctrl + ·' : data.shortcuts.length ? 'Ctrl + .' : '快捷键未注册'}</kbd></header>
      <input type="search" className="text-input clipboard-search" aria-label="搜索剪贴板" placeholder="搜索剪贴板"
        value={query} onChange={event => setQuery(event.target.value)} autoComplete="off" />
      <div className="clipboard-toolbar">
        <div className="small-segment clipboard-switch" role="group" aria-label="剪贴板筛选">
          <button aria-pressed={!favorites} className={!favorites ? 'active' : ''} onClick={() => { setFavorites(false); setConfirmClear(false); setFeedback('') }}>最近</button>
          <button aria-pressed={favorites} className={favorites ? 'active' : ''} onClick={() => { setFavorites(true); setConfirmClear(false); setFeedback('') }}>收藏</button>
        </div>
        {!favorites && regularCount > 0 && (confirmClear ? <div className="clipboard-clear-confirm">
          <button type="button" className="text-button" disabled={busy} onClick={() => setConfirmClear(false)}>取消</button>
          <button type="button" className="text-button danger" disabled={busy || !window.desktop} onClick={() => void act('clear')}>确认清空</button>
        </div> : <button type="button" className="text-button clipboard-clear" disabled={busy || !window.desktop} onClick={() => setConfirmClear(true)}>清空非收藏</button>)}
      </div>
    </>}
    <div className="clipboard-rows" data-no-drag onWheel={event => {
      if (!compact || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      const list = event.currentTarget
      if (event.deltaY > 0 ? list.scrollTop + list.clientHeight < list.scrollHeight - 1 : list.scrollTop > 0) event.stopPropagation()
    }}>
      {entries.map(item => <div className="clipboard-row" key={item.id}>
        <button className="clipboard-copy" onClick={event => {
          if (compact && event.detail > 1) return
          pendingCopy.current = act('copy', item.id)
        }} onDoubleClick={compact ? () => {
          void (async () => {
            await pendingCopy.current
            await act('paste', item.id)
          })()
        } : undefined} aria-label={`复制 ${item.preview}`}>{item.preview}</button>
        {!compact && <div className="clipboard-row-actions">
          <button className="clipboard-star" aria-pressed={item.favorite}
            aria-label={item.favorite ? '取消收藏' : '收藏此记录'} onClick={() => void act('favorite', item.id)}>
            <Icon name={item.favorite ? 'star-filled' : 'star'} size={16} />
          </button>
          <button className="clipboard-delete" aria-label={`删除 ${item.preview}`} onClick={() => void act('delete', item.id)}>
            <Icon name="trash" size={16} />
          </button>
        </div>}
      </div>)}
      {!entries.length && <p className="clipboard-empty">{needle ? '没有匹配的剪贴板记录' : compact || favorites ? '暂无收藏' : '复制的文字或图片会显示在这里'}</p>}
    </div>
    <div className="clipboard-footer">
      <span role="status">{feedback || data.notice}</span>
      {!compact && <button className="text-button" disabled={busy || !window.desktop} onClick={() => void act('import')}>导入 Ditto</button>}
    </div>
  </section>
}

