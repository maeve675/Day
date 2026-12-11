import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright'
import electron from 'electron'
import { localDay } from '../shared/calendar.mjs'
const root = path.resolve(import.meta.dirname, '..')
const directory = await mkdtemp(path.join(os.tmpdir(), 'day-enhancements-'))
const env = { ...process.env, DAY_TEST_USER_DATA: directory }
delete env.ELECTRON_RUN_AS_NODE
delete env.DAY_DEV_URL
delete env.NODE_OPTIONS
const output = path.join(root, 'output/playwright')
await mkdir(output, { recursive: true })
const exported = directory + '.zip'
const errors = []
const app = await _electron.launch({ executablePath: process.env.DAY_CHECK_PACKAGED ? path.join(root, 'release/win-unpacked/Day.exe') : electron, args: process.env.DAY_CHECK_PACKAGED ? [] : [root], env })
try {
  app.process().stderr?.on('data', chunk => process.stderr.write(chunk))
  const page = await app.firstWindow()
  page.setDefaultTimeout(8000)
  page.on('pageerror', e => errors.push(e.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const prefs = async name => {
    await button('更多').click()
    await button('偏好设置').click()
    await page.getByRole('button', { name: new RegExp('^' + name) }).click()
  }
  const home = () => page.getByRole('navigation').getByRole('button', { name: '首页', exact: true }).click()
  await page.locator('.days-page .empty-add').waitFor()
  await button('新建项目').click()
  await page.locator('#project-name').fill('修复验证项目')
  await button('创建项目').click()
  await button('编辑修复验证项目').click()
  await button('删除项目').click()
  await page.keyboard.press('Escape')
  await button('删除项目').click()
  await button('确认删除').click()
  await button('历史项目').click()
  assert.match(await page.locator('.project-history').textContent(), /修复验证项目/)
  assert.match(await page.locator('.project-history').textContent(), /1 天/)
  await button('收起设置').click()
  await page.locator('.days-page .empty-add').waitFor()
  assert.equal(await page.locator('.day-value').count(), 0)
  console.log('PASS 修复1/4：首次和删空均为加号，删除后归档冻结为1天')
  await page.locator('.home-view').click({ button: 'right' })
  await button('更多').click()
  await button('计算器').click()
  await page.getByRole('textbox', { name: '算式' }).fill('2+3')
  await page.getByRole('textbox', { name: '算式' }).press('Enter')
  assert.equal(await page.getByRole('textbox', { name: '算式' }).inputValue(), '5')
  assert.equal(await page.getByRole('navigation').getByRole('button', { name: '计算器' }).count(), 0)
  console.log('PASS 更多 → 计算器及实际运算')
  await home()
  await button('专注计时').click()
  assert.equal(await button('更多选项').count(), 0)
  await button('专注记录').click()
  await page.getByRole('heading', { name: '专注记录', exact: true }).waitFor()
  assert.equal(await page.locator('.until-form').count(), 0)
  await page.locator('.focus-statistics .text-back').click()
  await button('倒计时').click()
  await page.locator('.until-form').waitFor()
  await page.getByRole('textbox', { name: '目标小时' }).fill('18')
  await page.waitForTimeout(150)
  await page.getByRole('textbox', { name: '目标分钟' }).fill('30')
  await page.waitForFunction(() => !document.querySelector('.until-form button[type="submit"]').disabled)
  assert.equal(await page.locator('.until-note').count(), 0)
  assert.equal(await page.locator('.custom-duration + .section-title + .until-form').count(), 1)
  console.log('PASS 目标时刻位于倒计时时长下方，专注记录只显示历史')
  const result = await page.evaluate(() => window.desktop.ready())
  assert.equal(result.state.archivedProjects.length, 1)
  assert(result.holidays.years.some(year => year.year === 2027))
  console.log('PASS 修复2：缺少外部文件仍读取内置官方节假日')
  await app.evaluate(({ dialog, globalShortcut }, archive) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: archive })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [archive] })
    dialog.showMessageBox = async () => ({ response: 1 })
    const register = globalShortcut.register.bind(globalShortcut)
    globalShortcut.register = (key, callback) => {
      const applied = register(key, callback)
      if (applied) globalThis.dayTestCallback = callback
      return applied
    }
  }, exported)
  await prefs('窗口与启动')
  await page.locator('#global-shortcut').press('Control+Alt+9')
  await button('保存').click()
  await page.waitForFunction(() => window.desktop.ready().then(r => r.state.preferences.shortcut === 'Ctrl+Alt+9'))
  assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Ctrl+Alt+9')), true)
  await app.evaluate(({ BrowserWindow }) => {
    globalThis.dayTestCallback()
    if (BrowserWindow.getAllWindows()[0].isVisible()) throw new Error('shortcut did not hide window')
    globalThis.dayTestCallback()
    if (!BrowserWindow.getAllWindows()[0].isVisible()) throw new Error('shortcut did not show window')
  })
  console.log('PASS 新增1：按键录入自定义快捷键、原生注册、显示及隐藏')
  await writeFile(path.join(directory, 'custom-file.txt'), 'full data backup')
  await button('偏好设置').click()
  await button('数据与备份').click()
  await button('导出备份').click()
  await page.getByText('备份已保存到', { exact: false }).waitFor()

  const now = new Date()
  const seven = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 12))
  const dispatch = action => page.evaluate(value => window.desktop.dispatch(value), action)
  const project = await dispatch({ type: 'project:create', name: '第七天', startDate: seven })
  assert.equal(project.ok, true)
  await dispatch({ type: 'focus:preferences', patch: { defaultKind: 'stopwatch' } })
  await page.evaluate(async () => {
    await window.desktop.focusCommand({ type: 'start' })
  })
  await page.waitForTimeout(1150)
  await page.evaluate(() => window.desktop.focusCommand({ type: 'reset' }))
  await home()
  await button('项目天数').click()
  await button('管理我的项目').click()
  await button('编辑第七天').click()
  assert.notEqual(await page.locator('.project-focus-total strong').textContent(), '00:00')
  console.log('PASS 新开的专注默认关联当前选中项目并计入项目累计时长')

  await page.evaluate(() => {
    window.dayPulses = 0
    document.addEventListener('animationstart', event => {
      if (event.animationName === 'completion-pulse' && event.target?.classList.contains('day-value')) window.dayPulses += 1
    })
  })
  await button('收起设置').click()
  await page.waitForFunction(() => window.dayPulses === 1)
  await page.waitForTimeout(400)
  await page.locator('.home-view').click({ button: 'right' })
  await button('收起设置').click()
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => window.dayPulses), 1)
  console.log('PASS 新增3：第7天数字脉冲，设置开合不会重复触发')

  await writeFile(path.join(directory, 'custom-file.txt'), 'later edit')
  await page.locator('.home-view').click({ button: 'right' })
  await prefs('数据与备份')
  await button('恢复备份').click()
  await page.locator('.backup-notice').waitFor()
  assert.match(await page.locator('.backup-notice').textContent(), /恢复完成。恢复前的数据已备份到/)
  const restored = await page.evaluate(() => window.desktop.ready())
  assert.equal(restored.state.archivedProjects.length, 1)
  assert.equal(restored.state.projects.length, 0)
  assert.equal(restored.state.focusSessions.length, 0)
  assert.equal(await readFile(path.join(directory, 'custom-file.txt'), 'utf8'), 'full data backup')
  const restoredNotice = await page.locator('.backup-notice').textContent()
  const autoBackup = restoredNotice.split('备份到 ')[1]
  assert.equal((await readFile(autoBackup)).subarray(0, 2).toString(), 'PK')
  console.log('PASS 新增2：导出 ZIP、自动留存恢复前数据、还原项目和附加文件')

  await dispatch({ type: 'project:create', name: '阅读计划', startDate: localDay() })
  await dispatch({ type: 'project:create', name: '健身计划', startDate: localDay() })
  assert.equal((await dispatch({ type: 'project:create', name: '阅读计划', startDate: localDay() })).ok, false)
  assert.equal((await dispatch({ type: 'project:create', name: '深'.repeat(21), startDate: localDay() })).ok, false)
  await home()
  await page.screenshot({ path: path.join(output, 'workspace-home.png') })
  await button('切换项目').click()
  await button('阅读计划').click()
  await page.waitForFunction(() => window.desktop.ready().then(r => r.state.projects.find(p => p.id === r.state.selectedId)?.name === '阅读计划'))
  await button('管理我的项目').click()
  await page.screenshot({ path: path.join(output, 'workspace-projects.png') })
  await button('收起设置').click()
  await page.locator('.widget-project-picker button').first().click()
  await page.locator('.widget-project-picker').getByRole('button', { name: '健身计划', exact: true }).click()
  await page.waitForFunction(() => window.desktop.ready().then(r => r.state.projects.find(p => p.id === r.state.selectedId)?.name === '健身计划'))
  console.log('PASS 首页与桌面小窗快速切换，项目名称校验')
  await page.mouse.move(1, 1)
  await page.screenshot({ path: path.join(output, 'enhancements-focus.png') })
  assert.deepEqual(errors, [])
  const disk = JSON.parse(await readFile(path.join(directory, 'data.json'), 'utf8'))
  assert.equal(disk.archivedProjects.length, 1)
} finally {
  await app.close()
}


