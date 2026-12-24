const user32 = require('koffi').load('user32.dll')
const keyState = user32.func('int16_t __stdcall GetAsyncKeyState(int key)')
const releaseCapture = user32.func('int __stdcall ReleaseCapture()')
const postMessage = user32.func('int __stdcall PostMessageW(uintptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)')

const WM_SYSCOMMAND = 0x0112
const SC_MOVE = 0xf010
const HTCAPTION = 2
const VK_LBUTTON = 1

function moveWindow(win, onEnd) {
  // A quick click may have ended before the renderer's IPC arrived.
  if (!(keyState(VK_LBUTTON) & 0x8000)) return false
  const hwnd = win.getNativeWindowHandle().readBigUInt64LE()
  releaseCapture()
  // Let Electron dispatch the native move loop outside the IPC callback.
  const WM_EXITSIZEMOVE = 0x0232
  win.hookWindowMessage(WM_EXITSIZEMOVE, () => {
    setImmediate(() => {
      if (win.isDestroyed()) return
      win.unhookWindowMessage(WM_EXITSIZEMOVE)
      onEnd()
    })
  })
  if (postMessage(hwnd, WM_SYSCOMMAND, SC_MOVE | HTCAPTION, 0)) return true
  win.unhookWindowMessage(WM_EXITSIZEMOVE)
  return false
}

module.exports = { moveWindow }
