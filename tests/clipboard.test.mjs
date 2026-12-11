import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ClipboardHistory } from '../electron/clipboard-history.mjs'

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'day-clipboard-'))
  t.after(() => {
    assert(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep + 'day-clipboard-'))
    fs.rmSync(directory, { recursive: true, force: true })
  })
  const clipboard = {
    value: '',
    async read() { return [{ types: ['text/plain'], getType: async () => new Blob([this.value]) }] },
    async writeText(value) { this.value = value },
  }
  return { directory, clipboard, history: new ClipboardHistory(directory, clipboard) }
}

test('records recent text, preserves favorites through history eviction and copies original text', async t => {
  const { directory, clipboard, history } = fixture(t)
  clipboard.value = '常用内容\n第二行'
  assert.equal(await history.capture(), true)
  assert.equal(await history.capture(), false)
  const saved = history.summary()[0].id
  history.favorite(saved)
  for (let index = 0; index < 85; index++) {
    clipboard.value = '复制记录 ' + index
    await history.capture()
  }
  const restarted = new ClipboardHistory(directory, clipboard)
  const entries = restarted.summary()
  assert.equal(entries.length, 81)
  assert.equal(entries.find(item => item.id === saved).favorite, true)
  await restarted.copy(saved)
  assert.equal(clipboard.value, '常用内容\n第二行')
  assert.equal(await restarted.capture(), false)
})

test('can retain and copy image clips without exposing PNG content in summaries', async t => {
  const { directory, clipboard } = fixture(t)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xFr8AAAAASUVORK5CYII=', 'base64')
  clipboard.read = async () => [{ types: ['image/png'], getType: async () => new Blob([png]) }]
  clipboard.write = async items => { clipboard.copied = Buffer.from(await items[0].value['image/png'].arrayBuffer()) }
  class ClipboardItem { constructor(value) { this.value = value } }
  const history = new ClipboardHistory(directory, clipboard, ClipboardItem)
  assert.equal(await history.capture(), true)
  const item = history.summary()[0]
  assert.equal(item.preview, '图片')
  await history.copy(item.id)
  assert.deepEqual(clipboard.copied, png)
})

test('skips Windows clipboard entries explicitly excluded from history', async t => {
  const { clipboard, history } = fixture(t)
  for (const name of ['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory']) {
    const flag = 'electron application/osclipboard;format="' + name + '"'
    clipboard.read = async () => [{
      types: ['text/plain', flag],
      getType: async type => new Blob([type === flag ? Buffer.alloc(4) : 'private']),
    }]
    assert.equal(await history.capture(), false)
  }
  assert.equal(history.summary().length, 0)
})

test('shows a transient capture error and retries after the clipboard is available', async t => {
  const { clipboard, history } = fixture(t)
  const read = clipboard.read
  clipboard.read = async () => { throw new Error('busy') }
  assert.equal(await history.capture(), true)
  assert.match(history.captureNotice, /自动重试/)
  clipboard.read = read
  clipboard.value = '复制恢复'
  assert.equal(await history.capture(), true)
  assert.equal(history.captureNotice, '')
  assert.equal(history.summary()[0].preview, '复制恢复')
})

test('waits for system writes and rejects failed writes', async t => {
  const { clipboard, history } = fixture(t)
  clipboard.value = '要复制的内容'
  await history.capture()
  clipboard.writeText = async () => { throw new Error('clipboard locked') }
  await assert.rejects(history.copy(history.summary()[0].id), /clipboard locked/)
  assert.equal(history.copying, false)
})

test('imports Ditto Unicode clips and stars by original flag without modifying database', async t => {
  const { directory, history } = fixture(t)
  const filename = path.join(directory, 'ditto.db')
  const db = new DatabaseSync(filename)
  db.exec('CREATE TABLE Main (lID INTEGER, lDate INTEGER, lDontAutoDelete INTEGER, bIsGroup INTEGER); CREATE TABLE Data (lParentID INTEGER, strClipBoardFormat TEXT, ooData BLOB);')
  db.exec('INSERT INTO Main VALUES (1,100,1,0),(2,300,0,0),(3,400,1,1)')
  const insert = db.prepare('INSERT INTO Data VALUES (?, ?, ?)')
  for (const [id, text] of [[1, '收藏模板'], [2, '最近记录'], [3, '忽略分组']]) {
    insert.run(id, 'CF_UNICODETEXT', Buffer.from(text + '\0', 'utf16le'))
  }
  db.close()
  const before = fs.readFileSync(filename)
  assert.equal(await history.importDitto(filename), 2)
  assert.deepEqual(history.summary().map(item => [item.preview, item.favorite]), [['最近记录', false], ['收藏模板', true]])
  assert.equal(await history.importDitto(filename), 0)
  assert.deepEqual(fs.readFileSync(filename), before)
})

test('removes a single clip and clears non-favorites without immediately re-capturing the deleted item', async t => {
  const { directory, clipboard, history } = fixture(t)
  clipboard.value = '保留的收藏'
  await history.capture()
  const favId = history.summary()[0].id
  history.favorite(favId)

  clipboard.value = '普通记录'
  await history.capture()
  clipboard.value = '临时验证码 839201'
  await history.capture()
  const secretId = history.summary()[0].id

  history.remove(secretId)
  assert.equal(history.summary().some(item => item.id === secretId), false)
  // Deleting the latest clip should not immediately re-capture the same OS clipboard content.
  assert.equal(await history.capture(), false)
  assert.throws(() => history.remove('missing'), /不在剪贴板历史中/)

  assert.equal(history.clearRegular(), 1)
  assert.equal(history.clearRegular(), 0)
  const restarted = new ClipboardHistory(directory, clipboard)
  assert.deepEqual(restarted.summary().map(item => [item.preview, item.favorite]), [['保留的收藏', true]])
})

