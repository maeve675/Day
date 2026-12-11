import fs from 'node:fs'
import path from 'node:path'
import { emptyState, normalizeState, reduceState, supportsSchema } from '../shared/model.mjs'

export function atomicWrite(filename, contents) {
  const temporary = `${filename}.${process.pid}.tmp`
  let descriptor
  try {
    descriptor = fs.openSync(temporary, 'w', 0o600)
    fs.writeFileSync(descriptor, contents, 'utf8')
    fs.fsyncSync(descriptor)
    fs.closeSync(descriptor)
    descriptor = undefined
    fs.renameSync(temporary, filename)
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor)
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary)
  }
}

export class DataStore {
  constructor(directory) {
    this.directory = directory
    this.filename = path.join(directory, 'data.json')
    this.backup = `${this.filename}.bak`
    this.state = emptyState()
    this.writable = true
    this.notice = ''
    this.load()
  }

  load() {
    try {
      fs.mkdirSync(this.directory, { recursive: true })
      if (!fs.existsSync(this.filename)) {
        // A backup can outlive an accidentally removed primary file.
        if (fs.existsSync(this.backup)) return this.recoverBackup()
        return
      }
      const raw = fs.readFileSync(this.filename, 'utf8')
      const value = JSON.parse(raw)
      if (!supportsSchema(value.schemaVersion)) {
        this.writable = false
        this.notice = '数据来自较新版本，请使用较新版本的 Day 打开。'
        return
      }
      const normalized = normalizeState(value)
      if (JSON.stringify(value) !== JSON.stringify(normalized)) {
        // Keep an untouched copy before migrating/repairing old data.
        fs.copyFileSync(this.filename, path.join(this.directory, `data.before-upgrade.${Date.now()}.json`))
        atomicWrite(this.filename, JSON.stringify(normalized, null, 2))
      }
      this.state = normalized
    } catch (error) {
      console.warn('Day: data load failed:', error.message)
      try { this.recoverBackup() }
      catch {
        this.writable = false
        this.notice = '无法读取本地数据。原文件已保留，暂时不能保存。'
      }
    }
  }

  recoverBackup() {
    const restored = normalizeState(JSON.parse(fs.readFileSync(this.backup, 'utf8')))
    if (fs.existsSync(this.filename)) fs.copyFileSync(this.filename, path.join(this.directory, `data.damaged.${Date.now()}.json`))
    atomicWrite(this.filename, JSON.stringify(restored, null, 2))
    this.state = restored
    this.notice = '已从本地备份恢复项目。'
  }

  snapshot() { return structuredClone(this.state) }

  dispatch(action) {
    if (!this.writable) return { ok: false, error: this.notice }
    let next
    try { next = reduceState(this.state, action) }
    catch (error) { return { ok: false, error: error.message } }
    return this.save(next)
  }

  commitFocus(focusTimers, focusSessions, lastCountdown = this.state.lastCountdown) {
    if (!this.writable) return { ok: false, error: this.notice }
    try { return this.save(normalizeState({ ...this.state, focusTimers, focusSessions, lastCountdown })) }
    catch (error) { return { ok: false, error: error.message } }
  }

  save(next) {
    try {
      if (fs.existsSync(this.filename)) atomicWrite(this.backup, JSON.stringify(this.state, null, 2))
      atomicWrite(this.filename, JSON.stringify(next, null, 2))
      this.state = next
      return { ok: true, state: this.snapshot() }
    } catch (error) {
      console.warn('Day: data save failed:', error.message)
      return { ok: false, error: '保存失败，修改尚未写入。请检查存储空间或目录权限后重试。' }
    }
  }
}

