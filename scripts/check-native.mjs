import { _electron as electron } from 'playwright'
import electronPath from 'electron'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const root = path.resolve(import.meta.dirname, '..')
const output = path.join(root, 'output/playwright')
await mkdir(output, { recursive: true })
const testData = await mkdtemp(path.join(tmpdir(), 'day-ui-check-'))
function startDateFor(days) {
  const now = new Date()
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - days + 1)).toISOString().slice(0, 10)
}
await writeFile(path.join(testData, 'data.json'), JSON.stringify({ schemaVersion: 1, projects: [
  { id: 'day', name: '独立开发', startDate: startDateFor(128) },
  { id: 'reading', name: '每天读一点书', startDate: startDateFor(32) },
  { id: 'running', name: '晨间跑步', startDate: startDateFor(7) },
], selectedId: 'day', hasCreatedProject: true, preferences: { theme: 'light', unit: 'en', showName: true, topmost: true } }))
const checks = []
const errors = []
const env = { ...process.env, DAY_TEST_USER_DATA: testData }
delete env.ELECTRON_RUN_AS_NODE
delete env.DAY_DEV_URL
delete env.NODE_OPTIONS

const launch = (args = []) => electron.launch({ executablePath: electronPath, args: [root, '--disable-gpu', '--in-process-gpu', '--js-flags=--jitless --max-old-space-size=128', ...args], env, timeout: 30000 })
const app = await launch()

try {
  const page = await app.firstWindow()
  page.on('pageerror', (error) => errors.push(error.message))
  await page.waitForSelector('.day-value')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(400)
  const info = await app.evaluate(({ BrowserWindow, app }) => {
    const window = BrowserWindow.getAllWindows()[0]
    return { bounds: window.getBounds(), topmost: window.isAlwaysOnTop(), menu: window.isMenuBarVisible(), userData: app.getPath('userData') }
  })
  assert.equal(info.topmost, true)
  assert.equal(info.menu, false)
  assert.equal(info.userData, testData)
  assert.equal(await page.locator('.day-value').textContent(), '128')
  await page.screenshot({ path: path.join(output, 'native-home-light.png') })
  checks.push('Real Electron launch, preload bridge, default topmost, no menu, isolated APPDATA')

  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    const setBounds = window.setBounds.bind(window)
    globalThis.panelResizes = 0
    window.setBounds = (...args) => {
      globalThis.panelResizes++
      return setBounds(...args)
    }
  })
  await page.locator('.home-view').click({ button: 'right' })
  await page.waitForTimeout(650)
  assert.equal(await app.evaluate(() => globalThis.panelResizes), 1)
  assert.equal(await page.locator('.window-shell').evaluate((element) => element.classList.contains('is-settings')), true)
  let bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
  assert.equal(bounds.width, 420)
  assert.equal(bounds.height, 640)
  await page.screenshot({ path: path.join(output, 'native-settings-projects.png') })
  checks.push('Right-click expands the real window to settings with one native bounds update')

  await page.getByRole('radio', { name: '晨间跑步', exact: true }).click()
  await page.getByRole('button', { name: '收起设置', exact: true }).click()
  await page.waitForTimeout(650)
  assert.equal(await page.locator('.day-value').textContent(), '7')
  bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
  assert.deepEqual(bounds, info.bounds)
  assert.equal(await app.evaluate(() => globalThis.panelResizes), 2)
  assert.deepEqual(await page.locator('.window-surface').evaluate(el => [el.scrollLeft, el.scrollTop]), [0, 0])
  checks.push('Project selection and fold-back preserve the original bounds with one native bounds update each')

  if (process.platform === 'win32') {
    const moveCursor = (...coordinates) => JSON.parse(execFileSync('python', [path.join(root, 'scripts/cursor-check.py'), ...coordinates.map(String)], { encoding: 'utf8', windowsHide: true }))
    const original = moveCursor()
    try {
      moveCursor(250, 250)
      const fromCursor = await app.evaluate(({ screen }) => screen.getCursorScreenPoint())
      const fromBounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
      await page.evaluate(() => window.desktop.startGesture())
      await page.waitForTimeout(80)
      moveCursor(280, 280)
      await page.waitForTimeout(150)
      const toCursor = await app.evaluate(({ screen }) => screen.getCursorScreenPoint())
      await page.evaluate(() => window.desktop.stopGesture())
      const moved = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
      assert.ok(Math.abs((moved.x - fromBounds.x) - (toCursor.x - fromCursor.x)) <= 1, 'Drag x displacement outside DPI rounding tolerance')
      assert.ok(Math.abs((moved.y - fromBounds.y) - (toCursor.y - fromCursor.y)) <= 1, 'Drag y displacement outside DPI rounding tolerance')
      moveCursor(800, 700)
      await page.evaluate(() => window.desktop.startGesture('se'))
      await page.waitForTimeout(80)
      moveCursor(200, 100)
      await page.waitForTimeout(150)
      await page.evaluate(() => window.desktop.stopGesture())
      const small = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
      assert.ok(Math.abs(small.width - 168) <= 1, 'Minimum width outside DPI rounding tolerance')
      assert.ok(Math.abs(small.height - 168) <= 1, 'Minimum height outside DPI rounding tolerance')
      moveCursor(150, 100)
      await page.evaluate(() => window.desktop.startGesture('se'))
      await page.waitForTimeout(80)
      moveCursor(1200, 900)
      await page.waitForTimeout(150)
      await page.evaluate(() => window.desktop.stopGesture())
      const large = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
      assert.ok(Math.abs(large.width - 600) <= 1, 'Maximum width outside DPI rounding tolerance')
      assert.ok(Math.abs(large.height - 600) <= 1, 'Maximum height outside DPI rounding tolerance')
      await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setBounds(bounds), info.bounds)
      await page.evaluate(() => { window.desktop.startGesture(); window.desktop.stopGesture() })
      checks.push('Real OS cursor movement: window follows drag; custom edge resizing clamps to 168px / 600px')
    } finally { moveCursor(original.x, original.y) }
  }

  await page.locator('.home-view').click({ button: 'right' })
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('button', { name: '偏好设置', exact: true }).click()
  await page.getByRole('button', { name: '外观', exact: true }).click()
  await page.getByRole('button', { name: '深色', exact: true }).click()
  await page.waitForTimeout(500)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await page.getByRole('switch', { name: '始终置顶', exact: true }).click()
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop()), false)
  await page.getByRole('switch', { name: '始终置顶', exact: true }).click()
  await page.getByRole('button', { name: '天', exact: true }).click()
  const preferencesFit = await page.locator('.settings-scroll').evaluate((element) => element.scrollHeight <= element.clientHeight + 1)
  assert.equal(preferencesFit, true, 'Preferences require unexpected scrolling at default size')
  await page.screenshot({ path: path.join(output, 'native-settings-dark.png') })
  await page.getByRole('button', { name: '收起设置', exact: true }).click()
  await page.waitForTimeout(650)
  assert.equal(await page.locator('.day-unit').textContent(), '天')
  await page.screenshot({ path: path.join(output, 'native-home-dark.png') })
  checks.push('Dark theme, Chinese unit, actual native topmost off/on')

  await page.locator('.home-view').click({ button: 'right' })
  await page.getByRole('button', { name: '跟随系统', exact: true }).click()
  await page.emulateMedia({ colorScheme: 'light' })
  await page.waitForTimeout(300)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(300)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await page.getByRole('switch', { name: '显示项目名称', exact: true }).click()
  await page.getByRole('button', { name: '收起设置', exact: true }).click()
  await page.waitForTimeout(500)
  assert.equal(await page.locator('.project-caption').count(), 0)
  checks.push('System theme follows light/dark changes; project name can be hidden')
  await page.evaluate(() => window.desktop.dispatch({ type: 'preferences:update', patch: { theme: 'light', unit: 'en', showName: true } }))

  // Force actual native sizes and use the production numeric component at each size.
  for (const size of [168, 200, 260, 420, 600]) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setBounds({ width: size, height: size }), size)
    for (const days of [1, 12, 128, 9999]) {
      await page.evaluate(async (startDate) => {
        const { state } = await window.desktop.ready()
        return window.desktop.dispatch({ type: 'project:update', id: state.selectedId, name: '晨间跑步', startDate })
      }, startDateFor(days))
      await page.evaluate(() => document.fonts.ready)
      await page.waitForFunction(expectedDays => {
        const current = document.querySelector('.day-content:not(.number-exit) .day-value')
        return current?.textContent === String(expectedDays) && !document.querySelector('.number-enter, .number-exit')
      }, days)
      const layout = await page.locator('.day-value').evaluate((element) => {
        const digits = element.getBoundingClientRect()
        const surface = document.querySelector('.window-surface').getBoundingClientRect()
        const unit = document.querySelector('.day-unit').getBoundingClientRect()
        const name = document.querySelector('.project-caption')?.getBoundingClientRect()
        return { inside: digits.left >= surface.left && digits.right <= surface.right && digits.top >= surface.top && (name?.bottom ?? unit.bottom) <= surface.bottom, fontSize: parseFloat(getComputedStyle(element).fontSize), transform: getComputedStyle(element).transform, digits, surface, unit, name }
      })
      assert.equal(layout.inside, true, `Clipped layout: ${size}px / ${days} days, ${JSON.stringify(layout)}`)
      assert.ok(layout.fontSize >= 18)
      assert.equal(await page.locator('.day-unit').textContent(), days === 1 ? 'Day' : 'Days')
      if (size === 168 && days === 9999) await page.screenshot({ path: path.join(output, 'native-minimum-9999.png') })
    }
  }
  checks.push('20 actual native size/digit combinations (168–600px; 1, 2, 3, 4 digits), no clipping; correct Day/Days')

  for (const [width, height] of [[168, 600], [600, 168]]) {
    await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setBounds(bounds), { width, height })
    await page.evaluate(async (startDate) => {
      const { state } = await window.desktop.ready()
      return window.desktop.dispatch({ type: 'project:update', id: state.selectedId, name: '晨间跑步', startDate })
    }, startDateFor(9999))
    await page.waitForTimeout(400)
    const fits = await page.locator('.day-value').evaluate((element) => {
      const digits = element.getBoundingClientRect(), surface = document.querySelector('.window-surface').getBoundingClientRect()
      const caption = document.querySelector('.project-caption').getBoundingClientRect()
      return digits.left >= surface.left && digits.right <= surface.right && digits.top >= surface.top && caption.bottom <= surface.bottom
    })
    assert.equal(fits, true, `Non-square layout clipped at ${width}x${height}`)
  }
  checks.push('Tall and wide native windows also fit 4 digits without horizontal scaling')

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 150, y: 100, width: 260, height: 260 }))
  await page.evaluate(() => { window.desktop.startGesture(); window.desktop.stopGesture() })
  await page.waitForTimeout(250)
  await page.locator('.home-view').click({ button: 'right' })
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: '项目天数', exact: true }).click()
  await page.getByRole('button', { name: '管理我的项目', exact: true }).click()
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await page.getByLabel('项目名称', { exact: true }).fill('视觉测试项目')
  await page.getByLabel('开始日期', { exact: true }).fill('2099-01-01')
  assert.equal(await page.getByRole('button', { name: '创建项目', exact: true }).isEnabled(), false)
  await page.getByLabel('开始日期', { exact: true }).fill('2026-02-30')
  assert.equal(await page.getByRole('button', { name: '创建项目', exact: true }).isEnabled(), false)
  await page.getByLabel('开始日期', { exact: true }).fill('2026-01-01')
  await page.getByRole('button', { name: '选择开始日期', exact: true }).click()
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(output, 'native-date-picker.png') })
  await page.getByRole('button', { name: '选择开始日期', exact: true }).click()
  await page.getByRole('button', { name: '创建项目', exact: true }).click()
  await page.getByRole('button', { name: '编辑视觉测试项目', exact: true }).click()
  await page.getByLabel('项目名称', { exact: true }).fill('已修改的项目')
  await page.getByRole('button', { name: '保存修改', exact: true }).click()
  assert.equal(await page.getByRole('radio', { name: '已修改的项目', exact: true }).isVisible(), true)
  await page.getByRole('button', { name: '编辑已修改的项目', exact: true }).click()
  await page.getByRole('button', { name: '删除项目', exact: true }).click()
  await page.getByRole('button', { name: '确认删除', exact: true }).click()
  assert.equal(await page.getByRole('radio', { name: '已修改的项目', exact: true }).count(), 0)
  checks.push('Persisted create/edit/delete; future and impossible dates blocked; custom calendar')
  assert.deepEqual(errors, [])
  checks.push('No renderer JavaScript errors')
} finally {
  await app.close()
}

const saved = JSON.parse(await readFile(path.join(testData, 'window.json'), 'utf8'))
const second = await launch()
try {
  const page = await second.firstWindow()
  await page.locator('.day-value').waitFor()
  const restored = await second.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
  assert.deepEqual(restored, saved)
  const { state } = await page.evaluate(() => window.desktop.ready())
  assert.equal(state.projects.length, 3)
  assert.equal(state.selectedId, 'day')
  assert.equal(await page.locator('.day-value').textContent(), '128')
  checks.push('Window bounds, projects, and selected project restored across relaunch')
} finally { await second.close() }

await writeFile(path.join(output, 'native-checks.json'), JSON.stringify({ checkedAt: new Date().toISOString(), stage: 'functional app', checks, errors }, null, 2))
console.log(checks.map((check) => `PASS  ${check}`).join('\n'))
