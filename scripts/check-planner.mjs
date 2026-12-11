import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const root = path.resolve(args.find(arg => !arg.startsWith('--')) ?? path.join(import.meta.dirname, '..'))
const require = createRequire(path.join(root, 'package.json'))
const { _electron } = require('playwright')
const { emptyState } = await import(pathToFileURL(path.join(root, 'shared/model.mjs')))
const { localDay } = await import(pathToFileURL(path.join(root, 'shared/calendar.mjs')))
const dev = args.includes('--dev')
const directory = await mkdtemp(path.join(tmpdir(), 'day-planner-check-'))
const dataPath = path.join(directory, 'data.json')
const output = path.join(root, 'output/playwright')
await mkdir(output, { recursive: true })
const env = { ...process.env, DAY_TEST_USER_DATA: directory }
delete env.ELECTRON_RUN_AS_NODE
delete env.DAY_DEV_URL
delete env.NODE_OPTIONS
const launch = () => _electron.launch({
  executablePath: dev ? require('electron') : path.join(root, 'release/win-unpacked/Day.exe'),
  args: dev ? [root] : [],
  env,
})

const currentDate = new Date()
const today = localDay(currentDate)
const alternate = new Date(currentDate)
alternate.setDate(currentDate.getDate() === 1 ? 2 : currentDate.getDate() - 1)
const secondDate = localDay(alternate)
const datedTitle = '周末采购'
const datedBody = '牛奶\n水果'
const inboxTitle = '临时想法'

const oldData = emptyState()
oldData.schemaVersion = 2
delete oldData.planner
oldData.projects = [{ id: 'planner-check-project', name: '已有项目', startDate: today }]
oldData.selectedId = 'planner-check-project'
oldData.hasCreatedProject = true
await writeFile(dataPath, JSON.stringify(oldData))

const named = (page, role, name) => page.getByRole(role, { name, exact: true })
const utility = (page, name) => named(page, 'button', name)
  .or(named(page, 'tab', name))
  .or(named(page, 'radio', name))
const calendarDate = (page, date) => named(page, 'button', date)
const noteButton = (page, action, title) => named(page, 'button', `${action} ${title}`)

async function openUtility(page, name) {
  const control = utility(page, name)
  if (await page.locator('.window-shell.is-settings').count() === 0) {
    await page.locator('.home-view').click({ button: 'right' })
  }
  await control.click()
}

async function savedState() {
  return JSON.parse(await readFile(dataPath, 'utf8'))
}

const errors = []
async function getWindow(app) {
  const page = await app.firstWindow()
  page.on('pageerror', error => errors.push(error.message))
  await page.locator('.day-value').waitFor()
  await page.waitForFunction(() => Boolean(window.desktop))
  return page
}

let app
try {
  app = await launch()
  const page = await getWindow(app)
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), directory)
  const migrated = await page.evaluate(() => window.desktop.ready())
  assert.equal(migrated.writable, true)
  assert.equal(migrated.state.projects[0]?.name, '已有项目')
  assert.deepEqual(migrated.state.planner, { notes: [], days: {} })
  console.log('PASS 旧版项目数据正常迁移，日历和备忘录初始为空')

  await openUtility(page, '日历')
  assert.equal(await page.locator('.planner-legend, .planner-source').count(), 0)
  const day = calendarDate(page, today)
  await day.click()
  assert.equal(await day.getAttribute('aria-pressed'), 'true')
  assert.match(await day.getAttribute('title'), /工作日|休息日/)
  const mark = named(page, 'button', '标记日期')
  await mark.click()
  await page.waitForFunction(date => window.desktop.ready().then(result => result.state.planner.days[date]?.marked === true), today)
  assert.equal(await mark.getAttribute('aria-pressed'), 'true')
  assert.equal((await savedState()).planner.days[today].marked, true)

  const status = named(page, 'group', '工作日与休息日')
  const work = named(status, 'button', '工作日')
  const rest = named(status, 'button', '休息日')
  const automatic = named(status, 'button', '自动')
  await work.click()
  await page.waitForFunction(date => window.desktop.ready().then(result => result.state.planner.days[date]?.override === 'work'), today)
  assert.match(await day.getAttribute('title'), /工作日/)
  await automatic.click()
  await page.waitForFunction(date => window.desktop.ready().then(result => result.state.planner.days[date]?.override === null), today)
  await rest.click()
  await page.waitForFunction(date => window.desktop.ready().then(result => result.state.planner.days[date]?.override === 'rest'), today)
  assert.deepEqual((await savedState()).planner.days[today], { marked: true, override: 'rest' })
  assert.match(await day.getAttribute('title'), /休息日/)
  console.log('PASS 日历标记、工作日与休息日覆盖、恢复自动')

  await named(page, 'button', '添加备忘录').click()
  await page.getByLabel('标题', { exact: true }).fill(datedTitle)
  await page.getByLabel('内容', { exact: true }).fill(datedBody)
  assert.equal(await page.getByLabel('关联日期', { exact: true }).inputValue(), today)
  await named(page, 'button', '保存备忘录').click()
  await noteButton(page, '编辑', datedTitle).waitFor()
  let data = await savedState()
  const firstId = data.planner.notes[0].id
  assert.equal(data.planner.notes[0].date, today)
  assert.equal(data.planner.notes[0].body, datedBody)
  console.log('PASS 日历创建的备忘录自动关联当前日期并显示在该天')

  await calendarDate(page, secondDate).click()
  await openUtility(page, '备忘')
  await noteButton(page, '标为完成', datedTitle).click()
  await noteButton(page, '重新打开', datedTitle).waitFor()
  assert.equal((await savedState()).planner.notes.find(note => note.id === firstId).completed, true)

  await named(page, 'button', `查看 ${today} 的日历`).click()
  await noteButton(page, '编辑', datedTitle).waitFor()
  assert.equal(await calendarDate(page, today).getAttribute('aria-pressed'), 'true')
  console.log('PASS 备忘录可勾选完成并返回对应日历日期')

  await openUtility(page, '备忘')
  await named(page, 'button', '新建备忘录').click()
  await page.getByLabel('标题', { exact: true }).fill(inboxTitle)
  assert.equal(await page.getByLabel('关联日期', { exact: true }).inputValue(), '')
  await named(page, 'button', '保存备忘录').click()
  await noteButton(page, '编辑', inboxTitle).waitFor()
  data = await savedState()
  assert.equal(data.planner.notes.find(note => note.title === inboxTitle).date, null)
  console.log('PASS 支持未排期备忘录')

  await app.close()
  app = await launch()
  const restored = await getWindow(app)
  assert.equal(await restored.locator('.project-caption > .popover-trigger').textContent(), '已有项目')
  data = (await restored.evaluate(() => window.desktop.ready())).state
  assert.deepEqual(data.planner.days[today], { marked: true, override: 'rest' })
  const { title, body, date, completed } = data.planner.notes.find(note => note.id === firstId)
  assert.deepEqual({ title, body, date, completed }, { title: datedTitle, body: datedBody, date: today, completed: true })
  assert.equal(data.planner.notes.find(note => note.title === inboxTitle).date, null)
  await openUtility(restored, '备忘')
  await noteButton(restored, '重新打开', datedTitle).waitFor()
  await noteButton(restored, '编辑', inboxTitle).waitFor()
  await named(restored, 'button', `查看 ${today} 的日历`).click()
  await noteButton(restored, '编辑', datedTitle).waitFor()
  assert.equal(await calendarDate(restored, today).getAttribute('aria-pressed'), 'true')
  assert.equal(await named(restored, 'button', '标记日期').getAttribute('aria-pressed'), 'true')
  await restored.screenshot({ path: path.join(output, 'planner-calendar.png'), animations: 'disabled' })
  console.log('PASS 重启保留已有项目、单日标记、休息日覆盖和两种备忘录，日期反向链接仍可用')

  await openUtility(restored, '备忘')
  await named(restored, 'searchbox', '搜索备忘录').fill('水果')
  await noteButton(restored, '编辑', datedTitle).waitFor()
  assert.equal(await noteButton(restored, '编辑', inboxTitle).count(), 0)
  await named(restored, 'searchbox', '搜索备忘录').fill('')
  await restored.screenshot({ path: path.join(output, 'planner-notes.png'), animations: 'disabled' })
  await noteButton(restored, '编辑', datedTitle).click()
  await restored.getByLabel('关联日期', { exact: true }).fill(secondDate)
  await named(restored, 'button', '保存备忘录').click()
  await named(restored, 'button', `查看 ${secondDate} 的日历`).click()
  assert.equal(await calendarDate(restored, secondDate).getAttribute('aria-pressed'), 'true')
  assert.match(await calendarDate(restored, secondDate).getAttribute('title'), /1 条备忘录/)
  assert.doesNotMatch(await calendarDate(restored, today).getAttribute('title'), /条备忘录/)
  assert.equal((await savedState()).planner.notes.find(note => note.id === firstId).completed, true)
  await noteButton(restored, '编辑', datedTitle).click()
  await named(restored, 'button', '删除备忘录').click()
  await named(restored, 'button', '确认删除').click()
  await noteButton(restored, '编辑', datedTitle).waitFor({ state: 'hidden' })
  data = await savedState()
  assert.deepEqual(data.planner.days[today], { marked: true, override: 'rest' })
  assert.deepEqual(data.planner.notes.map(note => note.title), [inboxTitle])
  assert.deepEqual(errors, [])
  console.log('PASS 按正文搜索、改期更新日历、完成状态仍有效、删除备忘录不影响日期标记')
} finally {
  await app?.close().catch(() => {})
}

