import assert from 'node:assert/strict'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import os from 'node:os'
import path from 'node:path'
import electron from 'electron'
import { _electron } from 'playwright'

const root = path.resolve(import.meta.dirname, '..')
const directory = await mkdtemp(path.join(os.tmpdir(), 'day-clipboard-ui-'))
const output = path.join(root, 'output/playwright')
await mkdir(output, { recursive: true })
const source = directory + '.db'
const database = new DatabaseSync(source)
database.exec('CREATE TABLE Main (lID INTEGER, lDate INTEGER, lDontAutoDelete INTEGER, bIsGroup INTEGER); CREATE TABLE Data (lParentID INTEGER, strClipBoardFormat TEXT, ooData BLOB); INSERT INTO Main VALUES (1, 200, 0, 0), (2, 100, 1, 0)')
const insert = database.prepare('INSERT INTO Data VALUES (?, ?, ?)')
insert.run(1, 'CF_UNICODETEXT', Buffer.from('最近复制的链接\0', 'utf16le'))
insert.run(2, 'CF_UNICODETEXT', Buffer.from('每周复盘模板\0', 'utf16le'))
database.close()
const env = { ...process.env, DAY_TEST_USER_DATA: directory }
delete env.ELECTRON_RUN_AS_NODE
delete env.DAY_DEV_URL
delete env.NODE_OPTIONS
delete env.DAY_TEST_CLIPBOARD
const packaged = !!process.env.DAY_CHECK_PACKAGED
const launch = () => _electron.launch({ executablePath: packaged ? path.join(root, 'release/win-unpacked/Day.exe') : electron, args: packaged ? [] : [root], env })
let app = await launch()
try {
  let page = await app.firstWindow()
  page.setDefaultTimeout(10_000)
  await app.evaluate(({ dialog, clipboard }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    clipboard.writeText = async value => { globalThis.dayClipboardCopy = value }
  }, source)
  const runtime = await page.evaluate(() => window.desktop.clipboardReady())
  if (!process.env.DAY_CHECK_ALLOW_SHORTCUT_CONFLICT) assert(runtime.shortcuts.length > 0)
  assert(runtime.shortcuts.every(key => key === 'Ctrl+.' || key === 'Ctrl+' + String.fromCharCode(96)))
  const named = name => page.getByRole('button', { name, exact: true })
  await page.locator('.home-view').click({ button: 'right' })
  await named('更多').click()
  await named('剪贴板').click()
  await named('导入 Ditto').click()
  await named('复制 最近复制的链接').waitFor()
  const row = page.locator('.clipboard-row').filter({ hasText: '最近复制的链接' })
  await row.getByRole('button', { name: '收藏此记录' }).click()
  await row.getByRole('button', { name: '取消收藏' }).waitFor()
  await page.screenshot({ path: path.join(output, 'clipboard-recent.png') })
  await named('收起设置').click()
  await page.locator('.window-shell:not(.is-settings)').waitFor()
  await page.locator('.home-view').hover()
  await page.mouse.wheel(0, 100)
  await page.locator('.mode-focus').waitFor()
  await page.waitForTimeout(460)
  await page.mouse.wheel(0, 100)
  await page.locator('.mode-favorites').waitFor()
  await named('复制 最近复制的链接').click()
  assert.equal(await app.evaluate(() => globalThis.dayClipboardCopy), '最近复制的链接')
  await page.mouse.move(1, 1)
  await page.screenshot({ path: path.join(output, 'clipboard-favorites-widget.png') })
  await app.close()
  app = await launch()
  page = await app.firstWindow()
  const restored = await page.evaluate(() => window.desktop.clipboardReady())
  assert.equal(restored.entries.filter(item => item.favorite).length, 2)
  console.log('PASS Windows 注册快捷键、Ditto 导入、右侧星标、小窗第三页复制、重启保留。已注册 ' + (runtime.shortcuts.join(' / ') || '测试跳过冲突中的快捷键'))
} finally { await app.close().catch(() => {}) }

