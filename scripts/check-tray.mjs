import { _electron } from 'playwright'
import electronPath from 'electron'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const root = path.resolve(import.meta.dirname, '..')
const directory = await mkdtemp(path.join(tmpdir(), 'day-tray-check-'))
const bootstrap = path.join(directory, 'bootstrap.cjs')
const output = path.join(root, 'output/playwright')
await mkdir(output, { recursive: true })
await writeFile(bootstrap, `
  const { Tray } = require('electron')
  const addListener = Tray.prototype.on
  Tray.prototype.on = function (event, listener) {
    if (event === 'right-click') globalThis.testTray = this
    return addListener.call(this, event, listener)
  }
  require(${JSON.stringify(path.join(root, 'electron/main.cjs'))})
`)
const env = { ...process.env, DAY_TEST_USER_DATA: path.join(directory, 'profile') }
for (const key of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'DAY_DEV_URL', 'DAY_TEST_CLIPBOARD']) delete env[key]
const app = await _electron.launch({ executablePath: electronPath, args: [bootstrap], env })

try {
  const widget = await app.firstWindow()
  widget.setDefaultTimeout(7000)
  await widget.getByRole('button', { name: '新建项目' }).waitFor()
  await widget.evaluate(() => window.desktop.dispatch({ type: 'preferences:update', patch: { theme: 'light' } }))
  const openAt = edge => app.evaluate(({ screen }, edge) => {
    const area = screen.getPrimaryDisplay().workArea
    screen.getCursorScreenPoint = () => ({ x: edge === 'left' ? area.x + 10 : area.x + area.width - 10, y: area.y + area.height + 12 })
    globalThis.testTray.emit('right-click')
  }, edge)
  const bounds = () => app.evaluate(({ BrowserWindow }) => {
    const popup = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/tray.html'))
    return popup?.isVisible() ? popup.getBounds() : null
  })
  const waitForVisibility = async visible => {
    for (let attempt = 0; attempt < 40; attempt++) {
      if (Boolean(await bounds()) === visible) return
      await wait(50)
    }
    throw new Error('Tray menu visibility did not change to ' + visible)
  }
  const windowOpened = app.waitForEvent('window', { timeout: 7000 })
  await openAt('right')
  const popup = await windowOpened
  popup.setDefaultTimeout(7000)
  const main = popup.getByRole('menu', { name: 'Day 托盘菜单', exact: true })
  const submenu = popup.getByRole('menu', { name: '专注', exact: true })
  const focus = main.getByRole('menuitem', { name: '专注', exact: true })
  const repeat = submenu.getByRole('menuitem', { name: '重复上次', exact: true })
  await popup.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  assert.equal(await focus.getAttribute('aria-expanded'), 'false')
  const compact = await bounds()
  assert.ok(compact)
  await focus.hover()
  await popup.waitForFunction(() => innerWidth > 300)
  const expanded = await bounds()
  assert.equal(expanded.x + expanded.width, compact.x + compact.width)
  assert.ok(await repeat.isDisabled())
  await popup.screenshot({ path: path.join(output, 'tray-menu-light.png'), omitBackground: true, animations: 'disabled' })
  await submenu.getByRole('menuitem', { name: '25 分钟', exact: true }).click()
  await widget.locator('.timer-digits').waitFor()
  const countdown = await widget.evaluate(() => window.desktop.focusReady())
  assert.equal(countdown.timers.countdown.status, 'running')
  assert.equal(countdown.timers.countdown.targetMs, 25 * 60_000)
  assert.equal(await bounds(), null)

  await widget.evaluate(() => window.desktop.dispatch({ type: 'preferences:update', patch: { theme: 'dark' } }))
  await openAt('left')
  await popup.waitForFunction(() => document.documentElement.dataset.theme === 'dark' && document.activeElement?.getAttribute('role') === 'menu')
  const leftCompact = await bounds()
  await popup.keyboard.press('ArrowDown')
  await popup.keyboard.press('ArrowRight')
  await repeat.waitFor()
  await popup.waitForFunction(() => innerWidth > 300)
  assert.equal((await bounds()).x, leftCompact.x)
  assert.ok(await repeat.isEnabled())
  await popup.screenshot({ path: path.join(output, 'tray-menu-dark.png'), omitBackground: true, animations: 'disabled' })
  await popup.keyboard.press('Escape')
  assert.equal(await focus.getAttribute('aria-expanded'), 'false')
  await popup.keyboard.press('Escape')
  await waitForVisibility(false)

  await openAt('right')
  await waitForVisibility(true)
  await main.getByRole('menuitem', { name: '计算器', exact: true }).click()
  const calculator = widget.getByRole('textbox', { name: '算式' })
  await calculator.fill('128+45')
  await calculator.press('Control+a')
  const selection = () => calculator.evaluate(input => {
    const expected = document.createElement('span')
    expected.style.backgroundColor = 'var(--accent)'
    document.body.append(expected)
    const expectedColor = getComputedStyle(expected).backgroundColor
    expected.remove()
    return {
      color: getComputedStyle(input, '::selection').backgroundColor,
      expectedColor,
      text: input.value.slice(input.selectionStart, input.selectionEnd),
    }
  })
  const darkSelection = await selection()
  assert.equal(darkSelection.color, darkSelection.expectedColor)
  assert.equal(darkSelection.text, '128+45')
  await widget.evaluate(() => window.desktop.dispatch({ type: 'preferences:update', patch: { theme: 'light' } }))
  await widget.waitForFunction(() => document.documentElement.dataset.theme === 'light')
  const lightSelection = await selection()
  assert.equal(lightSelection.color, lightSelection.expectedColor)
  assert.notEqual(lightSelection.color, darkSelection.color)
  await widget.screenshot({ path: path.join(output, 'calculator-amber-selection.png'), omitBackground: true, animations: 'disabled' })
  await openAt('right')
  await waitForVisibility(true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().includes('/index.html')).focus())
  await waitForVisibility(false)

  console.log('PASS Custom tray and focus submenu, screen edges, theme, quick start, repeat availability, keyboard and blur dismissal, calculator selection')
} finally {
  await app.close()
}
