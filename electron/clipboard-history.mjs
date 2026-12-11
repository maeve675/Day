import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { atomicWrite } from './store.mjs'

const RECENT_LIMIT = 80
const MAX_BYTES = 24 * 1024 ** 2
const MAX_ITEM = 4 * 1024 ** 2
const MAX_TEXT = 512 * 1024

function clipId(kind, value) {
  return createHash('sha256').update(kind).update(value).digest('hex')
}

function makeEntry(kind, value, favorite = false, date = Date.now()) {
  return { id: clipId(kind, value), kind, value, favorite, date }
}

function allowedValue(kind, value) {
  if (typeof value !== 'string' || !value) return false
  if (kind === 'text') return value.length <= MAX_TEXT && !!value.trim()
  return kind === 'image' && value.length <= MAX_ITEM && value.startsWith('iVBORw0KGgo')
}

export class ClipboardHistory {
  constructor(directory, clipboard, ClipboardItem) {
    this.filename = path.join(directory, 'clipboard.json')
    this.clipboard = clipboard
    this.ClipboardItem = ClipboardItem
    this.entries = []
    this.last = null
    this.capturePending = false
    this.copying = false
    this.captureNotice = ""
    this.error = ''
    try {
      if (fs.statSync(this.filename).size > MAX_BYTES * 2) throw new Error()
      const entries = JSON.parse(fs.readFileSync(this.filename, 'utf8'))
      if (!Array.isArray(entries) || entries.some(item => !item || !allowedValue(item.kind, item.value) ||
        item.id !== clipId(item.kind, item.value) || typeof item.favorite !== 'boolean' || !Number.isFinite(item.date))) throw new Error()
      this.entries = entries
    } catch (error) {
      if (error.code !== 'ENOENT') this.error = '剪贴板历史文件无法读取，原文件已保留。'
    }
  }

  summary() {
    return this.entries.map(({ id, favorite, kind, value }) => ({
      id, favorite, kind, preview: kind === 'image' ? '图片' : value.slice(0, 300),
    }))
  }

  save(entries) {
    if (this.error) throw new Error(this.error)
    let remaining = MAX_BYTES
    let regular = 0
    for (const item of entries) if (item.favorite) remaining -= Buffer.byteLength(JSON.stringify(item)) + 1
    if (remaining < 0) throw new Error('收藏空间已满，请先取消部分收藏。')
    const filtered = entries.filter(item => {
      if (item.favorite) return true
      const size = Buffer.byteLength(JSON.stringify(item)) + 1
      if (size > remaining || regular === RECENT_LIMIT) return false
      remaining -= size
      regular++
      return true
    })
    atomicWrite(this.filename, JSON.stringify(filtered))
    this.entries = filtered
  }

  async capture(canSave = () => true) {
    if (this.error || this.capturePending || this.copying) return false
    this.capturePending = true
    try {
      const items = await this.clipboard.read()
      const types = items.flatMap(item => item.types)
      const rawFormat = (type, name) => type.toLowerCase() === ('electron application/osclipboard;format="' + name.toLowerCase() + '"')
      if (types.some(type => rawFormat(type, 'ExcludeClipboardContentFromMonitorProcessing'))) return this.updateCaptureNotice('')
      for (const item of items) {
        const flag = item.types.find(type => rawFormat(type, 'CanIncludeInClipboardHistory'))
        if (!flag) continue
        const payload = Buffer.from(await (await item.getType(flag)).arrayBuffer())
        if (payload.length > 0 && payload.every(byte => byte === 0)) return this.updateCaptureNotice('')
      }

      let record
      const text = items.find(item => item.types.includes('text/plain'))
      if (text) {
        const payload = await text.getType('text/plain')
        if (payload.size <= MAX_ITEM) {
          const value = await payload.text()
          if (allowedValue('text', value)) record = makeEntry('text', value)
        }
      }
      if (!record) {
        const image = items.find(item => item.types.includes('image/png'))
        if (image) {
          const payload = await image.getType('image/png')
          if (payload.size <= Math.floor(MAX_ITEM * 3 / 4)) {
            const png = Buffer.from(await payload.arrayBuffer()).toString('base64')
            if (allowedValue('image', png)) record = makeEntry('image', png)
          }
        }
      }

      if (!canSave() || this.copying) return false
      if (!record) { this.last = null; return this.updateCaptureNotice('') }
      if (this.last === record.id || this.entries[0]?.id === record.id) {
        this.last = record.id
        return this.updateCaptureNotice('')
      }
      const existing = this.entries.find(entry => entry.id === record.id)
      record.favorite = existing?.favorite ?? false
      this.save([record, ...this.entries.filter(entry => entry.id !== record.id)])
      this.last = record.id
      this.updateCaptureNotice('')
      return true
    } catch {
      return this.updateCaptureNotice('暂时无法读取或保存剪贴板，Day 会自动重试。')
    } finally { this.capturePending = false }
  }

  updateCaptureNotice(notice) {
    if (notice === this.captureNotice) return false
    this.captureNotice = notice
    return true
  }

  favorite(id) {
    const item = this.entries.find(entry => entry.id === id)
    if (!item) throw new Error('这条记录已不在剪贴板历史中。')
    this.save(this.entries.map(entry => entry.id === id ? { ...entry, favorite: !entry.favorite } : entry))
  }

  remove(id) {
    const item = this.entries.find(entry => entry.id === id)
    if (!item) throw new Error('这条记录已不在剪贴板历史中。')
    const wasLatest = this.entries[0]?.id === id
    this.save(this.entries.filter(entry => entry.id !== id))
    if (wasLatest) this.last = id
  }

  clearRegular() {
    const kept = this.entries.filter(entry => entry.favorite)
    const removed = this.entries.length - kept.length
    if (!removed) return 0
    const latest = this.entries[0]
    this.save(kept)
    if (latest && !latest.favorite) this.last = latest.id
    return removed
  }

  async copy(id) {
    const item = this.entries.find(entry => entry.id === id)
    if (!item) throw new Error('这条记录已不在剪贴板历史中。')
    if (this.copying) throw new Error('正在复制另一条记录，请稍后再试。')
    this.copying = true
    try {
      if (item.kind === 'text') await this.clipboard.writeText(item.value)
      else {
        const image = new Blob([Buffer.from(item.value, 'base64')], { type: 'image/png' })
        await this.clipboard.write([new this.ClipboardItem({ 'image/png': image })])
      }
      this.last = item.id
    } finally { this.copying = false }
  }

  async importDitto(file) {
    const { DatabaseSync } = await import('node:sqlite')
    const database = new DatabaseSync(file, { readOnly: true, allowExtension: false })
    const imported = new Map(this.entries.map(entry => [entry.id, entry]))
    let count = 0
    try {
      // Ditto stores starred clips in Main.lDontAutoDelete and raw UTF-16LE in Data.
      const rows = database.prepare("SELECT lID, lDate, lDontAutoDelete FROM Main WHERE bIsGroup = 0 ORDER BY lDontAutoDelete > 0 DESC, lDate DESC LIMIT 5000")
      const read = database.prepare("SELECT ooData FROM Data WHERE lParentID = ? AND strClipBoardFormat = 'CF_UNICODETEXT' AND length(ooData) <= ? LIMIT 1")
      let importBytes = 0
      for (const row of rows.iterate()) {
        const favorite = row.lDontAutoDelete > 0
        if (!favorite && count >= RECENT_LIMIT) break
        const raw = read.get(row.lID, MAX_TEXT * 2)?.ooData
        if (!raw) continue
        const value = Buffer.from(raw).toString('utf16le').replace(/\0.*$/s, '')
        if (!allowedValue('text', value)) continue
        const item = makeEntry('text', value, favorite, Number(row.lDate) * 1000 || 0)
        const existing = imported.get(item.id)
        if (existing && (!favorite || existing.favorite)) continue
        importBytes += Buffer.byteLength(JSON.stringify(item))
        if (importBytes > MAX_BYTES) throw new Error('Ditto 记录超过 Day 的导入容量。')
        imported.set(item.id, existing ? { ...existing, favorite: true } : item)
        count++
      }
      if (count) this.save([...imported.values()].sort((a, b) => b.date - a.date))
      return count
    } finally { database.close() }
  }
}

