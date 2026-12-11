const { BrowserWindow, ipcMain, screen } = require('electron')
const path = require('node:path')

const menuWidth = 202
const flyoutWidth = 158
const menuHeight = 322
const inset = 8

async function createTrayMenu(devUrl, readState, runAction) {
  const popup = new BrowserWindow({
    width: menuWidth, height: menuHeight, title: 'Day',
    show: false, frame: false, transparent: true, backgroundColor: '#00000000',
    thickFrame: false, hasShadow: false, alwaysOnTop: true, skipTaskbar: true,
    resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'tray-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  popup.webContents.on('will-navigate', event => event.preventDefault())

  try {
    if (devUrl) await popup.loadURL(new URL('/tray.html', devUrl).href)
    else await popup.loadFile(path.join(__dirname, '../dist/tray.html'))
  } catch (error) {
    popup.destroy()
    throw error
  }

  let placement
  const dismiss = () => popup.hide()
  popup.on('blur', dismiss)
  const isActiveMenu = event => popup.isVisible() && event.sender === popup.webContents &&
    event.senderFrame === popup.webContents.mainFrame
  ipcMain.on('day:tray-expand', (event, expanded) => {
    if (!isActiveMenu(event) || typeof expanded !== 'boolean') return
    const { x, y, height, side } = placement
    popup.setBounds({
      x: expanded && side === 'left' ? x - flyoutWidth : x, y, height,
      width: menuWidth + (expanded ? flyoutWidth : 0),
    })
  })
  ipcMain.on('day:tray-action', (event, action) => {
    if (!isActiveMenu(event) || typeof action !== 'string') return
    dismiss()
    runAction(action)
  })


  return {
    show(point = screen.getCursorScreenPoint()) {
      const { workArea } = screen.getDisplayNearestPoint(point)
      const right = workArea.x + workArea.width
      const bottom = workArea.y + workArea.height
      const height = Math.min(menuHeight, workArea.height)
      const side = point.x - workArea.x > right - point.x ? 'left' : 'right'
      const x = side === 'left'
        ? Math.max(workArea.x + flyoutWidth, Math.min(point.x - menuWidth + inset, right - menuWidth))
        : Math.min(right - menuWidth - flyoutWidth, Math.max(workArea.x, point.x - inset))
      const y = point.y - height + inset >= workArea.y
        ? Math.min(point.y - height + inset, bottom - height)
        : Math.max(workArea.y, Math.min(point.y - inset, bottom - height))
      placement = { x, y, height, side }
      popup.setBounds({ x, y, width: menuWidth, height })
      popup.webContents.send('day:tray-state', { ...readState(), side })
      popup.show()
      popup.focus()
    },
    dismiss,
  }
}

module.exports = { createTrayMenu }
