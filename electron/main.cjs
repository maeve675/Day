const { app, BrowserWindow, Menu, Tray, nativeImage, ipcMain, screen, powerMonitor, dialog, globalShortcut, clipboard, ClipboardItem } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { createTrayMenu } = require('./tray-menu.cjs')

app.setName('Day')
app.setPath('userData', process.env.DAY_TEST_USER_DATA || path.join(app.getPath('appData'), 'Day'))
const dataDirectory = app.getPath('userData')
app.setPath('sessionData', dataDirectory + '.session')
app.setAppUserModelId('studio.day.widget')

const MIN_SIZE = 168
const MAX_SIZE = 600
let win, tray, homeBounds, panelBounds, boundsTimer, gestureTimer, gestureTarget, moveWindow
let store
let holidays
let DataStore, FocusEngine, loadHolidayData, backup, validShortcut
const clipboardKeys = ['Ctrl+.', 'Ctrl+' + String.fromCharCode(96)]
let registeredClipboardKeys = []
let clipboardHistory, clipboardInterval, ClipboardHistory, windowsPaste
let activeShortcut = ''
let backupBusy = false
let copyingData = false
let focus, focusInterval
let panelOpen = false
let topmost = true
let quitting = false
const statePath = path.join(app.getPath('userData'), 'window.json')
const startupAvailable = process.platform === 'win32' && app.isPackaged
const loginOptions = { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath }

function readBounds() {
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'))
    if (['x', 'y', 'width', 'height'].every((key) => Number.isFinite(parsed[key]))) return parsed
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Day: window preferences were reset:', error.message)
  }
  const area = screen.getPrimaryDisplay().workArea
  return { x: area.x + area.width - 310, y: area.y + 72, width: 260, height: 260 }
}

function fitBounds(bounds, home = true) {
  const display = screen.getDisplayMatching(bounds)
  const area = display.workArea
  const width = Math.round(Math.min(area.width, Math.max(MIN_SIZE, Math.min(home ? MAX_SIZE : 460, bounds.width))))
  const height = Math.round(Math.min(area.height, Math.max(MIN_SIZE, Math.min(home ? MAX_SIZE : 680, bounds.height))))
  return { x: Math.round(Math.max(area.x, Math.min(bounds.x, area.x + area.width - width))), y: Math.round(Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))), width, height }
}

function saveBounds() {
  if (!homeBounds) return
  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true })
    fs.writeFileSync(`${statePath}.tmp`, JSON.stringify(homeBounds, null, 2))
    fs.renameSync(`${statePath}.tmp`, statePath)
  } catch (error) { console.warn('Day: could not save window position:', error.message) }
}

function queueSave() {
  if (copyingData) return
  clearTimeout(boundsTimer)
  boundsTimer = setTimeout(saveBounds, 180)
}

function dragBounds(x, y, { width, height }, area) {
  return {
    x: Math.round(Math.max(area.x - width + 64, Math.min(x, area.x + area.width - 64))),
    y: Math.round(Math.max(area.y, Math.min(y, area.y + area.height - 64))),
    width, height,
  }
}

function stopGesture() {
  if (!gestureTimer) return
  clearInterval(gestureTimer)
  gestureTimer = undefined
  const applied = gestureTarget
  gestureTarget = null
  if (!win || win.isDestroyed()) return
  finishGesture(applied ?? win.getBounds())
}

function finishGesture(bounds) {
  if (panelOpen) {
    panelBounds = bounds
    homeBounds = fitBounds({ ...homeBounds, x: bounds.x + (bounds.width - homeBounds.width) / 2, y: bounds.y + (bounds.height - homeBounds.height) / 2 })
  } else homeBounds = fitBounds(bounds)
  queueSave()
  win.webContents.send('day:gesture-ended')
}

function setPanel(open) {
  if (panelOpen === open || !win || win.isDestroyed()) return
  stopGesture()
  panelOpen = open

  // Resize the transparent native window once; the renderer animates the content.
  if (open) {
    const base = homeBounds
    panelBounds = fitBounds({
      x: base.x + (base.width - 420) / 2,
      y: base.y + (base.height - 640) / 2,
      width: 420,
      height: 640,
    }, false)
    win.setBounds(panelBounds)
  } else {
    panelBounds = null
    homeBounds = fitBounds(homeBounds)
    win.setBounds(homeBounds)
    queueSave()
  }
}

function openSettings(target) {
  win.show()
  win.focus()
  win.webContents.send('day:open-settings', target)
}

function startupEnabled() { return startupAvailable && app.getLoginItemSettings(loginOptions).openAtLogin }
function setStartup(value) {
  if (!startupAvailable) return false
  app.setLoginItemSettings({ ...loginOptions, openAtLogin: value, enabled: value })
  const applied = startupEnabled()
  win.webContents.send('day:startup-changed', applied)
  return applied
}

function startTrayFocus(choice) {
  if (copyingData) return
  const result = focus.quickStart(choice)
  win.show()
  win.focus()
  if (result.ok) win.webContents.send('day:show-focus')
  else win.webContents.send('day:focus-error', result.error)
}

function trayMenuState() {
  const state = store.snapshot()
  return {
    theme: state.preferences.theme,
    writable: store.writable,
    repeat: Boolean(state.lastCountdown),
    startup: startupEnabled(),
    startupAvailable,
  }
}

function runTrayAction(action) {
  if (['calendar', 'notes', 'clipboard', 'calculator', 'preferences'].includes(action)) openSettings(action)
  else if (['25-minutes', 'next-hour', 'repeat'].includes(action) && store.writable) startTrayFocus(action)
  else if (action === 'startup') setStartup(!startupEnabled())
  else if (action === 'quit') app.quit()
}

function trusted(event) {
  if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('Untrusted IPC sender')
}

function toggleWindow() {
  if (!win || win.isDestroyed()) return
  if (win.isVisible()) { stopGesture(); win.hide() }
  else { win.show(); win.focus() }
}

function registerShortcut(value) {
  if (value === activeShortcut || !value) return true
  try { return globalShortcut.register(value, toggleWindow) }
  catch { return false }
}

function useShortcut(value) {
  if (activeShortcut && activeShortcut !== value) globalShortcut.unregister(activeShortcut)
  activeShortcut = value
}

function loadShortcut(value) {
  if (registerShortcut(value)) useShortcut(value)
  else useShortcut('')
}

function settingsData() {
  const shortcut = store.snapshot().preferences.shortcut
  const shortcutNotice = shortcut && shortcut !== activeShortcut ? '全局快捷键未能注册，请在窗口与启动中更换。' : ''
  return {
    state: store.snapshot(), holidays: holidays.data, writable: store.writable,
    notice: [store.notice, holidays.notice, shortcutNotice].filter(Boolean).join(' '),
    startup: startupEnabled(), startupAvailable, visible: win.isVisible(),
  }
}

function startFocusEngine() {
  const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data) }
  focus = new FocusEngine(store, {
    onSnapshot: snapshot => send('day:focus', snapshot),
    onFinished: id => send('day:focus-finished', id),
    onCommit: state => send('day:state', state),
    onError: error => send('day:focus-error', error),
  })
}

async function backupOperation(restore) {
  if (backupBusy) return { ok: false, error: '正在处理另一项备份操作。' }
  backupBusy = true
  let staging
  try {
    const filters = [{ name: 'Day ZIP 备份', extensions: ['zip'] }]
    const choice = restore
      ? await dialog.showOpenDialog(win, { title: '恢复 Day 备份', properties: ['openFile'], filters })
      : await dialog.showSaveDialog(win, { title: '导出 Day 备份', defaultPath: 'Day-' + new Date().toLocaleDateString('sv-SE') + '.zip', filters })
    if (choice.canceled) return { canceled: true }
    if (restore) {
      staging = await backup.prepareRestore(choice.filePaths[0], dataDirectory)
      const decision = await dialog.showMessageBox(win, {
        type: 'warning', buttons: ['取消', '恢复'], defaultId: 0, cancelId: 0,
        title: '恢复 Day 备份', message: '用这个备份替换当前 Day 数据？',
        detail: 'Day 会先在数据目录旁保存一份当前数据的 ZIP。',
      })
      if (decision.response !== 1) return { canceled: true }
    }

    copyingData = true
    if (store.writable && Object.values(focus.timers).some(timer => timer.status !== 'idle')) {
      const result = focus.checkpoint()
      if (!result.ok) return result
    }
    stopGesture()
    clearTimeout(boundsTimer)
    saveBounds()
    if (!restore) {
      await backup.exportBackup(dataDirectory, choice.filePath)
      return { ok: true, path: choice.filePath }
    }

    const automatic = dataDirectory + '.before-restore-' + Date.now() + '.zip'
    await backup.exportBackup(dataDirectory, automatic)
    backup.settleRestore(dataDirectory)
    backup.installRestore(staging, dataDirectory)
    let restoredStore
    try {
      restoredStore = new DataStore(dataDirectory)
      if (!restoredStore.writable) throw new Error('无法打开备份数据。')
      backup.commitRestore(dataDirectory)
    } catch (error) {
      backup.settleRestore(dataDirectory)
      throw error
    }
    store = restoredStore
    clipboardHistory = new ClipboardHistory(dataDirectory, clipboard, ClipboardItem)
    sendClipboardHistory()
    holidays = loadHolidayData(dataDirectory)
    const preferences = store.snapshot().preferences
    topmost = preferences.topmost
    win.setAlwaysOnTop(topmost)
    loadShortcut(preferences.shortcut)
    startFocusEngine()
    homeBounds = fitBounds(readBounds())
    if (panelOpen) { panelOpen = false; setPanel(true) }
    else win.setBounds(homeBounds)
    win.webContents.send('day:restored')
    focus.publish()
    try { backup.settleRestore(dataDirectory) }
    catch (error) { console.warn('Day: former profile still present:', error.message) }
    return { ok: true, path: automatic }
  } catch (error) {
    console.warn('Day: backup operation failed:', error.message)
    return { ok: false, error: error.code ? '备份操作失败，请检查文件格式、存储空间和文件权限。' : error.message }
  } finally {
    if (staging) await backup.discardRestore(staging).catch(error => console.warn('Day: restore cleanup failed:', error.message))
    copyingData = false
    backupBusy = false
  }
}

function dispatchAction(action) {
  if (copyingData) return { ok: false, error: '正在处理备份，请稍后再试。' }
  if (action?.type === 'project:milestone' && (panelOpen || !win.isVisible())) return { ok: false, error: '' }
  const shortcut = action?.type === 'preferences:update' ? action.patch?.shortcut : undefined
  if (shortcut !== undefined && !validShortcut(shortcut)) return { ok: false, error: '全局快捷键无效。' }
  if (shortcut !== undefined && !registerShortcut(shortcut)) {
    return { ok: false, error: '这个快捷键无法注册，可能已被其他应用或系统占用。' }
  }
  const pendingShortcut = shortcut && shortcut !== activeShortcut ? shortcut : ''
  const previous = topmost
  try {
    if (action?.type === 'preferences:update' && action.patch?.topmost !== undefined) {
      if (typeof action.patch.topmost !== 'boolean') return { ok: false, error: '无法保存这项偏好。' }
      win.setAlwaysOnTop(action.patch.topmost)
      topmost = win.isAlwaysOnTop()
      if (topmost !== action.patch.topmost) throw new Error('Topmost was not applied')
    }
    const result = store.dispatch(action)
    if (!result.ok) {
      if (pendingShortcut) globalShortcut.unregister(pendingShortcut)
      win.setAlwaysOnTop(previous); topmost = previous
      return result
    }
    if (shortcut !== undefined) useShortcut(shortcut)
    win.webContents.send('day:state', result.state)
    if (action.type === 'focus:session-add' || action.type === 'focus:session-delete') {
      focus.syncSessions(result.state.focusSessions)
    }
    if (action.type === 'focus:preferences') {
      const applyDefaultKind = Object.hasOwn(action.patch, 'defaultKind')
      if (applyDefaultKind || Object.hasOwn(action.patch, 'countdownMinutes')) focus.applyPreferences({ applyDefaultKind })
    }
    return result
  } catch (error) {
    if (pendingShortcut && pendingShortcut !== activeShortcut) globalShortcut.unregister(pendingShortcut)
    win.setAlwaysOnTop(previous)
    topmost = previous
    console.warn('Day: preference update failed:', error.message)
    return { ok: false, error: '窗口设置未能保存，请重试。' }
  }
}

function clipboardData() {
  return { entries: clipboardHistory.summary(), shortcuts: registeredClipboardKeys, notice: clipboardHistory.error || clipboardHistory.captureNotice }
}

function sendClipboardHistory() {
  if (win && !win.isDestroyed()) win.webContents.send('day:clipboard-changed', clipboardData())
}

async function captureClipboard() {
  if (process.env.DAY_TEST_USER_DATA && process.env.DAY_TEST_CLIPBOARD !== '1') return
  if (copyingData || quitting) return
  const history = clipboardHistory
  const canSave = () => !copyingData && !quitting && history === clipboardHistory
  if (await history.capture(canSave) && canSave()) sendClipboardHistory()
}

function installClipboardShortcuts() {
  registeredClipboardKeys = clipboardKeys.filter(key => {
    try {
      return globalShortcut.register(key, () => {
        if (!win || win.isDestroyed()) return
        captureClipboard()
        openSettings('clipboard')
      })
    } catch { return false }
  })
}

async function handleClipboard(action, id) {
  if (copyingData) return { ok: false, error: '备份处理中，请稍后再试。' }
  try {
    if (action === 'copy') await clipboardHistory.copy(id)
    else if (action === 'paste') {
      if (panelOpen || !win.isVisible() || !clipboardHistory.entries.some(item => item.id === id && item.favorite)) {
        return { ok: false, error: '请从小窗收藏双击要粘贴的条目。' }
      }
      if (windowsPaste) await windowsPaste.paste(() => clipboardHistory.copy(id))
      else {
        await clipboardHistory.copy(id)
        return { ok: false, error: '已复制，请切回输入窗口粘贴。' }
      }
    }
    else if (action === 'favorite') clipboardHistory.favorite(id)
    else if (action === 'delete') clipboardHistory.remove(id)
    else if (action === 'clear') {
      const removed = clipboardHistory.clearRegular()
      sendClipboardHistory()
      return { ok: true, removed }
    }
    else if (action === 'import') {
      const choice = await dialog.showOpenDialog(win, {
        title: '选择 Ditto 数据库', properties: ['openFile'],
        filters: [{ name: 'Ditto 数据库', extensions: ['db', 'sqlite', 'sqlite3'] }],
      })
      if (choice.canceled) return { ok: true }
      if (copyingData) return { ok: false, error: '备份处理中，请稍后再试。' }
      const imported = await clipboardHistory.importDitto(choice.filePaths[0])
      sendClipboardHistory()
      return { ok: true, imported }
    } else return { ok: false, error: '剪贴板操作无效。' }
    sendClipboardHistory()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: action === 'import' ? '无法导入 Ditto 数据库，请确认文件来自 Ditto 且可读取。' : error.message }
  }
}

function installIPC() {
  ipcMain.handle('day:clipboard-ready', (event) => { trusted(event); return clipboardData() })
  ipcMain.handle('day:clipboard-action', (event, action, id) => { trusted(event); return handleClipboard(action, id) })
  ipcMain.handle('day:focus-ready', (event) => { trusted(event); return focus.snapshot() })
  ipcMain.handle('day:focus-command', (event, command) => {
    trusted(event)
    return copyingData ? { ok: false, error: '正在处理备份，请稍后再试。' } : focus.command(command)
  })
  ipcMain.handle('day:ready', (event) => { trusted(event); return settingsData() })
  ipcMain.handle('day:export-backup', (event) => { trusted(event); return backupOperation(false) })
  ipcMain.handle('day:restore-backup', (event) => { trusted(event); return backupOperation(true) })
  ipcMain.handle('day:action', (event, action) => { trusted(event); return dispatchAction(action) })
  ipcMain.handle('day:panel', (event, value) => { trusted(event); if (typeof value === 'boolean') return setPanel(value) })
  ipcMain.handle('day:topmost', (event, value) => {
    trusted(event)
    if (typeof value === 'boolean') dispatchAction({ type: 'preferences:update', patch: { topmost: value } })
    return topmost
  })
  ipcMain.handle('day:startup', (event, value) => { trusted(event); return typeof value === 'boolean' ? setStartup(value) : startupEnabled() })
  ipcMain.on('day:gesture-start', (event, edge) => {
    trusted(event)
    if (copyingData) return
    if (edge !== undefined && (!['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].includes(edge) || panelOpen)) return
    stopGesture()
    const origin = screen.getCursorScreenPoint()
    const raw = win.getBounds()
    const expected = panelOpen ? panelBounds : homeBounds
    const base = {
      x: raw.x,
      y: raw.y,
      width: expected && Math.abs(raw.width - expected.width) <= 2 ? expected.width : raw.width,
      height: expected && Math.abs(raw.height - expected.height) <= 2 ? expected.height : raw.height,
    }
    if (!edge && moveWindow?.(win, () => {
      const bounds = win.getBounds()
      // Keep the original logical size across fractional-DPI rounding.
      const next = dragBounds(bounds.x, bounds.y, base, screen.getDisplayMatching(bounds).workArea)
      if (next.x !== bounds.x || next.y !== bounds.y || next.width !== bounds.width || next.height !== bounds.height) win.setBounds(next)
      finishGesture(next)
    })) return
    gestureTarget = { ...base }
    let last = { ...base }
    gestureTimer = setInterval(() => {
      if (!win || win.isDestroyed()) { stopGesture(); return }
      const cursor = screen.getCursorScreenPoint()
      const dx = cursor.x - origin.x, dy = cursor.y - origin.y
      let next
      if (!edge) {
        next = dragBounds(base.x + dx, base.y + dy, base, screen.getDisplayNearestPoint(cursor).workArea)
      } else {
        let { x, y, width, height } = base
        if (edge.includes('e')) width = Math.max(MIN_SIZE, Math.min(MAX_SIZE, base.width + dx))
        if (edge.includes('s')) height = Math.max(MIN_SIZE, Math.min(MAX_SIZE, base.height + dy))
        if (edge.includes('w')) { width = Math.max(MIN_SIZE, Math.min(MAX_SIZE, base.width - dx)); x = base.x + base.width - width }
        if (edge.includes('n')) { height = Math.max(MIN_SIZE, Math.min(MAX_SIZE, base.height - dy)); y = base.y + base.height - height }
        next = { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
      }
      gestureTarget = next
      if (next.x === last.x && next.y === last.y && next.width === last.width && next.height === last.height) return
      last = next
      win.setBounds(next)
    }, 1000 / 60)
  })
  ipcMain.on('day:gesture-stop', (event) => { trusted(event); stopGesture() })
}

async function createWindow() {
  homeBounds = fitBounds(readBounds())
  const previewSettings = process.argv.includes('--settings') || !store.writable
  panelOpen = previewSettings
  panelBounds = previewSettings ? fitBounds({ ...homeBounds, width: 420, height: 640 }, false) : null
  win = new BrowserWindow({
    ...(panelBounds ?? homeBounds),
    title: 'Day', frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, maximizable: false, fullscreenable: false, thickFrame: false,
    hasShadow: false, alwaysOnTop: topmost, skipTaskbar: true, show: false,
    autoHideMenuBar: true, icon: path.join(__dirname, '../assets/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, autoplayPolicy: 'no-user-gesture-required' },
  })
  if (process.platform === 'win32') {
    try {
      moveWindow = require('./windows-move.cjs').moveWindow
    } catch (error) { console.warn('Day: native window movement unavailable:', error.message) }
    try {
      windowsPaste = require('./windows-paste.cjs').createWindowsPaste()
      windowsPaste.watch(win)
    } catch (error) { console.warn('Day: Windows paste unavailable:', error.message) }
  }
  Menu.setApplicationMenu(null)
  win.setMenu(null)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  win.on('blur', stopGesture)
  const refresh = () => { if (!win.isDestroyed()) win.webContents.send('day:refresh') }
  win.on('show', () => { win.webContents.send('day:visibility', true); refresh() })
  win.on('hide', () => win.webContents.send('day:visibility', false))
  win.on('focus', refresh)
  win.on('close', (event) => { if (!quitting) { event.preventDefault(); stopGesture(); win.hide() } })
  win.once('ready-to-show', () => { win.setBounds(panelOpen && panelBounds ? panelBounds : homeBounds); win.show() })
  const query = {}
  if (previewSettings) query.settings = '1'
  if (process.env.DAY_DEV_URL) {
    const url = new URL(process.env.DAY_DEV_URL)
    if (url.origin !== 'http://127.0.0.1:5173') throw new Error('Invalid development URL')
    Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, value))
    await win.loadURL(url.toString())
  } else await win.loadFile(path.join(__dirname, '../dist/index.html'), { query })
  const icon = nativeImage.createFromPath(path.join(__dirname, '../assets/icon.png')).resize({ width: 20, height: 20 })
  tray = new Tray(icon)
  tray.setToolTip('Day')
  let trayMenu, menuLoad, menuPoint
  const dismissTrayMenu = () => { menuPoint = null; trayMenu?.dismiss() }
  tray.on('right-click', async () => {
    menuPoint = screen.getCursorScreenPoint()
    try {
      menuLoad ??= createTrayMenu(process.env.DAY_DEV_URL, trayMenuState, runTrayAction)
      trayMenu = await menuLoad
      if (menuPoint) trayMenu.show(menuPoint)
      menuPoint = null
    } catch (error) {
      menuLoad = null
      console.error('Day: could not open tray menu:', error)
    }
  })
  tray.on('click', () => { dismissTrayMenu(); win.show(); win.focus() })
  tray.on('double-click', () => { dismissTrayMenu(); openSettings() })
  screen.on('display-removed', () => {
    homeBounds = fitBounds(homeBounds)
    if (!panelOpen) win.setBounds(homeBounds)
    queueSave()
  })
  powerMonitor.on('resume', () => { refresh(); if (!panelOpen) { homeBounds = fitBounds(homeBounds); win.setBounds(homeBounds) } })
  powerMonitor.on('suspend', () => { if (!copyingData) focus.pauseAll() })
  powerMonitor.on('lock-screen', () => { if (!copyingData && store.snapshot().focusPreferences.pauseOnLock) focus.pauseAll() })
  focusInterval = setInterval(() => { if (!copyingData) focus.tick() }, 250)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win) { win.show(); win.focus() } })
  app.on('before-quit', (event) => {
    if (backupBusy) { event.preventDefault(); return }
    if (focus && !focus.finishAll()) { event.preventDefault(); win?.show(); return }
    quitting = true
    globalShortcut.unregisterAll()
    clearInterval(focusInterval)
    clearInterval(clipboardInterval)
    stopGesture(); saveBounds(); tray?.destroy()
  })
  app.on('window-all-closed', () => { if (quitting) app.quit() })
  app.whenReady().then(async () => {
    backup = await import('./backup.mjs')
    const clipboardModule = await import('./clipboard-history.mjs')
    ClipboardHistory = clipboardModule.ClipboardHistory
    const [storage, calendar, timer, shortcuts] = await Promise.all([
      import('./store.mjs'),
      import('./holidays.mjs'),
      import('./focus-engine.mjs'),
      import('../shared/shortcut.mjs'),
    ])
    DataStore = storage.DataStore
    loadHolidayData = calendar.loadHolidayData
    FocusEngine = timer.FocusEngine
    validShortcut = shortcuts.validShortcut
    backup.settleRestore(dataDirectory)
    store = new DataStore(dataDirectory)
    clipboardHistory = new ClipboardHistory(dataDirectory, clipboard, ClipboardItem)
    captureClipboard()
    clipboardInterval = setInterval(captureClipboard, 750)
    holidays = loadHolidayData(dataDirectory)
    const preferences = store.snapshot().preferences
    startFocusEngine()
    topmost = preferences.topmost
    loadShortcut(preferences.shortcut)
    installClipboardShortcuts()
    installIPC()
    return createWindow()
  }).catch((error) => { console.error(error); app.exit(1) })
}
