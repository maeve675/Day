import { _electron } from 'playwright'
import electron from 'electron'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { localDay, countDays } from '../shared/calendar.mjs'

const root = path.resolve(import.meta.dirname, '..')
const output = path.join(root, 'output/playwright')
await mkdir(output, { recursive: true })
const directory = await mkdtemp(path.join(os.tmpdir(), 'day-data-check-'))
const base = new Date()
const dateAt = (offset, hour = 12, minute = 0, second = 0, ms = 0) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset, hour, minute, second, ms)
const today = localDay(base), yesterday = localDay(dateAt(-1))
const checks = [], errors = []
let app, page, firstId

async function launch(location = directory) {
  const env = { ...process.env, DAY_TEST_USER_DATA: location }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.DAY_DEV_URL
  app = await _electron.launch({ executablePath: electron, args: [root], env })
  page = await app.firstWindow()
  page.on('pageerror', error => errors.push(error.message))
  await page.waitForFunction(() => !!window.desktop)
  await page.locator('.empty-add, .day-value, .data-notice').first().waitFor()
}
async function stop() { if (app) { await app.close(); app = undefined } }
async function action(value) {
  const result = await page.evaluate(action => window.desktop.dispatch(action), value)
  assert.equal(result.ok, true, result.error)
  return result.state
}
async function expectDays(days) {
  await page.waitForFunction(value => document.querySelector('.day-content:not(.number-exit) .day-value')?.textContent === String(value), days)
}
async function settings() { await page.locator('.home-view').click({ button: 'right' }); await page.waitForTimeout(350) }
async function fold() { await page.getByRole('button', { name: '收起设置', exact: true }).click(); await page.waitForTimeout(350) }

try {
  await launch()
  assert.equal(await page.locator('.home-view').innerText(), '')
  assert.equal((await page.evaluate(() => window.desktop.ready())).state.projects.length, 0)
  await page.screenshot({ path: path.join(output, 'native-empty.png') })
  await page.getByRole('button', { name: '新建项目', exact: true }).click()
  await page.getByLabel('项目名称', { exact: true }).fill('持续创作')
  assert.equal(await page.getByLabel('开始日期', { exact: true }).inputValue(), today)
  await page.getByRole('button', { name: '创建项目', exact: true }).click()
  await page.getByRole('radio', { name: '持续创作', exact: true }).waitFor()
  await fold()
  await expectDays(1)
  assert.equal(await page.locator('.day-unit').textContent(), 'Day')
  checks.push('Fresh install shows only +; creating a project for today renders 1 Day')

  await settings()
  await page.getByRole('button', { name: '编辑持续创作', exact: true }).click()
  await page.getByLabel('开始日期', { exact: true }).fill(yesterday)
  await page.getByRole('button', { name: '保存修改', exact: true }).click()
  await page.getByRole('radio', { name: '持续创作', exact: true }).waitFor()
  await fold()
  await expectDays(2)
  assert.equal(await page.locator('.day-unit').textContent(), 'Days')
  firstId = (await page.evaluate(() => window.desktop.ready())).state.selectedId
  await action({ type: 'project:create', name: '阅读', startDate: localDay(dateAt(-30)) })
  await expectDays(31)
  await action({ type: 'project:select', id: firstId })
  await expectDays(2)
  await action({ type: 'preferences:update', patch: { theme: 'dark', unit: 'zh', showName: false, topmost: false } })
  await page.waitForTimeout(350)
  const invalid = await page.evaluate(() => window.desktop.dispatch({ type: 'project:create', name: '未来', startDate: '9999-01-01' }))
  assert.equal(invalid.ok, false)
  const disk = JSON.parse(await readFile(path.join(directory, 'data.json'), 'utf8'))
  assert.equal(disk.projects.length, 2)
  assert.equal(disk.projects[0].startDate, yesterday)
  checks.push('Editing start date immediately recalculates; project selection and future-date validation work')
  await stop()

  await launch()
  await expectDays(2)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  assert.equal(await page.locator('.day-unit').textContent(), '天')
  assert.equal(await page.locator('.project-caption').count(), 0)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop()), false)
  assert.equal((await page.evaluate(() => window.desktop.ready())).state.selectedId, firstId)
  await page.screenshot({ path: path.join(output, 'functional-home-dark.png') })
  checks.push('Projects, selected project, theme, unit, name visibility, and native topmost survive restart')

  await action({ type: 'preferences:update', patch: { theme: 'light', unit: 'en', showName: true } })
  await page.clock.install({ time: dateAt(0, 22) })
  await Promise.all([page.waitForEvent('load'), app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.reload())])
  await expectDays(2)
  await page.clock.pauseAt(dateAt(0, 23, 59, 59, 800))
  await page.clock.runFor(600)
  await expectDays(3)
  await page.clock.runFor(350)
  await page.screenshot({ path: path.join(output, 'midnight-after.png') })
  checks.push('Crossing local midnight updates 2 Days to 3 Days without restarting')

  await page.clock.setSystemTime(dateAt(4))
  await app.evaluate(({ powerMonitor }) => powerMonitor.emit('resume'))
  await expectDays(countDays(yesterday, localDay(dateAt(4))))
  await page.clock.runFor(350)
  await page.clock.setSystemTime(dateAt(0))
  await app.evaluate(({ powerMonitor }) => powerMonitor.emit('resume'))
  await expectDays(2)
  await page.clock.runFor(350)
  await page.clock.setSystemTime(dateAt(1))
  await page.clock.runFor(60_100)
  await expectDays(3)
  assert.equal(localDay(), today, 'The actual operating-system calendar must remain untouched')
  checks.push('Resume refresh, backwards clock correction, and minute-based time-change detection work with a simulated clock')

  let state = (await page.evaluate(() => window.desktop.ready())).state
  for (const project of state.projects) state = await action({ type: 'project:delete', id: project.id })
  await page.clock.runFor(350)
  await expectDays(0)
  assert.equal(await page.locator('.days-page .empty-add').count(), 0)
  await stop()
  await launch()
  await expectDays(0)
  assert.equal(await page.locator('.days-page .empty-add').count(), 0)
  checks.push('Deleting all projects retains the pure numeric state across restart')
  await stop()

  await writeFile(path.join(directory, 'data.json'), '{interrupted')
  await launch()
  const recovery = await page.evaluate(() => window.desktop.ready())
  assert.equal(recovery.writable, true)
  assert.equal(recovery.state.projects.length, 1)
  assert.match(recovery.notice, /备份/)
  const damaged = (await readdir(directory)).find(name => name.startsWith('data.damaged.'))
  assert.equal(await readFile(path.join(directory, damaged), 'utf8'), '{interrupted')
  checks.push('Corrupt data restores a real backup and preserves the damaged original')
  await stop()

  const brokenDirectory = await mkdtemp(path.join(os.tmpdir(), 'day-broken-check-'))
  await writeFile(path.join(brokenDirectory, 'data.json'), '{unrecoverable')
  await launch(brokenDirectory)
  const broken = await page.evaluate(() => window.desktop.ready())
  assert.equal(broken.writable, false)
  await page.locator('.data-notice').waitFor()
  assert.match(await page.locator('.data-notice').textContent(), /原文件已保留/)
  const rejected = await page.evaluate(date => window.desktop.dispatch({ type: 'project:create', name: '测试', startDate: date }), today)
  assert.equal(rejected.ok, false)
  assert.equal(await readFile(path.join(brokenDirectory, 'data.json'), 'utf8'), '{unrecoverable')
  checks.push('Unrecoverable data opens settings with an error and prevents accidental overwrite')
  await stop()

  const failedDirectory = await mkdtemp(path.join(os.tmpdir(), 'day-save-failure-'))
  await launch(failedDirectory)
  await action({ type: 'project:create', name: '写入检查', startDate: today })
  const original = await readFile(path.join(failedDirectory, 'data.json'), 'utf8')
  await mkdir(path.join(failedDirectory, 'data.json.bak'))
  await settings()
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('button', { name: '偏好设置', exact: true }).click()
  await page.getByRole('button', { name: '窗口与启动', exact: true }).click()
  await page.getByRole('switch', { name: '始终置顶', exact: true }).click()
  await page.getByRole('alert').waitFor()
  assert.match(await page.getByRole('alert').textContent(), /保存失败/)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop()), true)
  assert.equal(await readFile(path.join(failedDirectory, 'data.json'), 'utf8'), original)
  checks.push('A real filesystem write failure rolls back native topmost and preserves existing data')
  assert.deepEqual(errors, [])
} finally { await stop() }

await writeFile(path.join(output, 'data-checks.json'), JSON.stringify({ checkedAt: new Date().toISOString(), checks, errors }, null, 2))
console.log(checks.map(check => `PASS  ${check}`).join('\n'))
