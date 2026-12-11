import { _electron } from 'playwright'
import electronPath from 'electron'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { emptyState } from '../shared/model.mjs'
import { localDay } from '../shared/calendar.mjs'

const root = path.resolve(import.meta.dirname, '..'), output = path.join(root, 'output/playwright')
await mkdir(output, { recursive: true })
const directory = await mkdtemp(path.join(os.tmpdir(), 'day-focus-ui-'))
const state = emptyState(), now = Date.now()
state.projects = [{ id: 'study', name: '学习', startDate: localDay() }]
state.selectedId = 'study'; state.hasCreatedProject = true; state.preferences.theme = 'light'
state.focusPreferences.countdownMinutes = 1
state.focusTimers.countdown = { ...state.focusTimers.countdown, id: 'near-completion', status: 'paused', elapsedMs: 57_000, targetMs: 60_000, startedAt: now - 57_000, slices: [{ date: localDay(), durationMs: 57_000 }] }
await writeFile(path.join(directory, 'data.json'), JSON.stringify(state))
const env = { ...process.env, DAY_TEST_USER_DATA: directory }
delete env.ELECTRON_RUN_AS_NODE; delete env.DAY_DEV_URL; delete env.NODE_OPTIONS
const launch = () => _electron.launch({ executablePath: electronPath, args: [root], env })
let app = await launch()
const checks = [], errors = []
try {
  let page = await app.firstWindow()
  page.on('pageerror', error => errors.push(error.message))
  await page.locator('.day-value').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.mouse.move(1, 1); await page.waitForTimeout(400)
  assert.equal(await page.locator('.mode-dots').evaluate(el => getComputedStyle(el).opacity), '0')
  await page.locator('.home-view').hover(); await page.mouse.wheel(0, 100)
  await page.waitForTimeout(450)
  assert.equal(await page.locator('.home-view').getAttribute('aria-label'), '专注')
  await page.waitForFunction(() => document.querySelector('.focus-time')?.textContent === '00:00')
  assert.equal(await page.locator('.mode-dots').evaluate(el => getComputedStyle(el).opacity), '1')
  checks.push('Wheel switches modes; mode dots appear only on hover')

  await page.getByRole('button', { name: '开始专注', exact: true }).click()
  await page.waitForTimeout(1200)
  await page.mouse.wheel(0, -100); await page.waitForTimeout(600)
  assert.equal(await page.locator('.home-view').getAttribute('aria-label'), '项目坚持天数')
  assert.equal((await page.evaluate(() => window.desktop.focusReady())).timers.stopwatch.status, 'running')
  await page.mouse.wheel(0, 100); await page.waitForTimeout(450)
  await page.getByRole('button', { name: '暂停专注', exact: true }).click()
  const paused = await page.locator('.focus-time').textContent()
  await page.mouse.move(1, 1); await page.waitForTimeout(1100)
  assert.equal(await page.locator('.focus-time').textContent(), paused)
  assert.equal(await page.locator('.focus-controls').evaluate(el => getComputedStyle(el).opacity), '0')
  assert.equal(await page.locator('.focus-time').evaluate(el => getComputedStyle(el).color), await page.locator('.day-unit').evaluate(el => getComputedStyle(el).color))
  await page.screenshot({ path: path.join(output, 'focus-paused-light.png') })
  await page.locator('.focus-view').hover()
  await page.getByRole('button', { name: '保存并重置专注', exact: true }).click()
  assert.equal((await page.evaluate(() => window.desktop.ready())).state.focusSessions.length, 1)
  checks.push('Stopwatch continues behind days view; pause freezes and dims; controls hide after pointer leaves; reset saves')

  await page.evaluate(() => {
    window.__bells = 0; window.__audioPlays = 0; window.__audioResolved = 0; window.__pulseSeen = false
    window.desktop.onFocusFinished(() => window.__bells++)
    new MutationObserver(() => { if (document.querySelector('.completion-pulse')) window.__pulseSeen = true }).observe(document.querySelector('.focus-face'), { attributes: true, subtree: true })
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () { window.__audioPlays++; return play.call(this).then(() => { window.__audioResolved++ }) }
  })
  await page.getByRole('button', { name: '切换为倒计时' }).click()
  assert.equal(await page.locator('.focus-time').textContent(), '00:03')
  assert.equal(await page.locator('.ring-progress').getAttribute('stroke-dashoffset'), '0.95')
  await page.getByRole('button', { name: '开始专注', exact: true }).click()
  await page.mouse.move(1, 1)
  await page.waitForFunction(() => document.querySelector('.focus-time')?.textContent === '00:00', { timeout: 6000 })
  await page.waitForTimeout(500)
  await page.waitForFunction(() => window.__audioResolved === 1, undefined, { timeout: 5000 })
  assert.equal(await page.evaluate(() => window.__bells), 1)
  assert.equal(await page.evaluate(() => window.__audioPlays), 1)
  assert.equal(await page.evaluate(() => window.__audioResolved), 1)
  assert.equal(await page.evaluate(() => window.__pulseSeen), true)
  assert.equal((await page.evaluate(() => window.desktop.ready())).state.focusSessions.at(-1).durationMs, 60_000)
  assert.equal((await page.evaluate(() => window.desktop.focusReady())).timers.countdown.status, 'finished')
  checks.push('Countdown reaches zero, saves exact target, stops, emits one completion and plays one local chime')

  await page.locator('.home-view').click({ button: 'right' }); await page.waitForTimeout(650)
  await page.getByRole('navigation').getByRole('button', { name: '首页', exact: true }).click()
  await page.getByRole('button', { name: '专注计时', exact: true }).click()
  await page.getByRole('button', { name: '45 分钟', exact: true }).click()
  await page.getByRole('textbox', { name: '自定义专注分钟数' }).fill('0')
  assert.equal(await page.getByRole('button', { name: '保存专注时长' }).isDisabled(), true)
  await page.getByRole('textbox', { name: '自定义专注分钟数' }).fill('32')
  await page.getByRole('button', { name: '保存专注时长' }).click()
  await page.mouse.move(1, 1); await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(output, 'focus-settings-light.png') })
  await page.getByRole('button', { name: '专注记录', exact: true }).click()
  assert.equal(await page.locator('.session-row').count(), 2)
  assert.match(await page.getByLabel('今日累计专注', { exact: true }).textContent(), /^01:/)
  await page.getByRole('button', { name: '本周', exact: true }).click()
  assert.match(await page.getByLabel('本周累计专注', { exact: true }).textContent(), /^01:/)
  await page.screenshot({ path: path.join(output, 'focus-statistics-light.png') })
  checks.push('Presets, custom validation and today/week records work')

  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('button', { name: '偏好设置', exact: true }).click()
  await page.getByRole('button', { name: '外观', exact: true }).click()
  await page.getByRole('button', { name: '深色', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: '首页', exact: true }).click()
  await page.getByRole('button', { name: '专注计时', exact: true }).click()
  await page.screenshot({ path: path.join(output, 'focus-settings-dark.png') })
  await page.getByRole('button', { name: '收起设置', exact: true }).click(); await page.waitForTimeout(650)
  await page.locator('.focus-view').hover(); await page.getByRole('button', { name: '保存并重置专注', exact: true }).click()
  await page.mouse.move(1, 1); await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(output, 'focus-countdown-dark.png') })
  await app.close()
  app = await launch(); page = await app.firstWindow()
  await page.locator('.day-value').waitFor()
  const restored = await page.evaluate(() => window.desktop.ready())
  assert.deepEqual(restored.state.focusPreferences, { defaultKind: 'stopwatch', countdownMinutes: 32, digitAnimation: true, linkedProject: 'selected', pauseOnLock: true })
  assert.equal(restored.state.focusSessions.length, 2)
  assert.equal((await page.evaluate(() => window.desktop.focusReady())).kind, 'stopwatch')
  checks.push('Focus settings and saved history survive a real application restart')
  await app.close()

  // Seed legitimate paused timers to exercise long formats without waiting hours.
  const seed = JSON.parse(await readFile(path.join(directory, 'data.json'), 'utf8'))
  seed.focusTimers.stopwatch = { ...seed.focusTimers.stopwatch, id: 'long-stopwatch', status: 'paused', elapsedMs: 35_999_000, startedAt: now - 35_999_000, slices: [{ date: localDay(), durationMs: 35_999_000 }] }
  seed.focusTimers.countdown = { ...seed.focusTimers.countdown, id: 'long-countdown', status: 'paused', targetMs: 86_400_000, elapsedMs: 1_000, startedAt: now - 1000, slices: [{ date: localDay(), durationMs: 1000 }] }
  await writeFile(path.join(directory, 'data.json'), JSON.stringify(seed))
  app = await launch(); page = await app.firstWindow()
  await page.locator('.day-value').waitFor()
  await page.locator('.home-view').hover(); await page.mouse.wheel(0, 100); await page.waitForTimeout(450)
  const layouts = []
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => window.desktop.dispatch({ type: 'preferences:update', patch: { theme } }), theme)
    for (const kind of ['stopwatch', 'countdown']) {
      await page.evaluate(kind => window.desktop.focusCommand({ type: 'kind', kind }), kind)
      for (const [width, height] of [[168, 168], [260, 260], [600, 600], [168, 600], [600, 168]]) {
        await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setBounds({ x: 100, y: 100, width, height }), [width, height])
        await page.mouse.move(1, 1); await page.waitForTimeout(400)
        const fit = await page.locator('.focus-time').evaluate(el => {
          const r = el.getBoundingClientRect(), frame = document.querySelector('.window-surface').getBoundingClientRect()
          return { text: el.textContent, fits: r.left >= frame.left + 10 && r.right <= frame.right - 10 && r.top >= frame.top + 10 && r.bottom <= frame.bottom - 10, fontSize: parseFloat(getComputedStyle(el).fontSize) }
        })
        assert.equal(fit.fits, true, JSON.stringify({ theme, kind, width, height, fit }))
        assert.ok(fit.fontSize >= 16)
        layouts.push({ theme, kind, width, height, ...fit })
        if (width === height && width !== 600) await page.screenshot({ path: path.join(output, `focus-${kind}-${theme}-${width}.png`) })
      }
    }
  }
  checks.push('20 long-format layouts fit in 168/260/600 squares and extreme rectangles across both themes')
  await app.close()
  const nearEndSeed = JSON.parse(await readFile(path.join(directory, 'data.json'), 'utf8'))
  nearEndSeed.focusPreferences.defaultKind = 'countdown'
  nearEndSeed.focusTimers.countdown = { ...nearEndSeed.focusTimers.countdown, id: 'deadline-check', status: 'paused', elapsedMs: 59_000, targetMs: 60_000, startedAt: Date.now() - 59_000, slices: [{ date: localDay(), durationMs: 59_000 }] }
  await writeFile(path.join(directory, 'data.json'), JSON.stringify(nearEndSeed))
  app = await launch(); page = await app.firstWindow()
  await page.locator('.day-value').waitFor()
  await page.locator('.home-view').hover(); await page.mouse.wheel(0, 100); await page.waitForTimeout(450)
  await page.getByRole('button', { name: '开始专注', exact: true }).click()
  await page.waitForFunction(() => window.desktop.focusReady().then(focus => focus.timers.countdown.status === 'finished'))
  await page.waitForFunction(() => document.querySelector('.focus-time')?.textContent === '00:00')
  const finished = (await page.evaluate(() => window.desktop.ready())).state.focusSessions.filter(s => s.id === 'deadline-check')
  assert.equal(finished.length, 1)
  assert.equal(finished[0].durationMs, 60_000)
  checks.push('Countdown stays at zero and saves a single session')
  assert.deepEqual(errors, [])
  await writeFile(path.join(output, 'focus-check.json'), JSON.stringify({ checkedAt: new Date().toISOString(), checks, layouts, errors }, null, 2))
  for (const check of checks) console.log(`PASS ${check}`)
} finally { await app.close().catch(() => {}) }
