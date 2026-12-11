const { setTimeout: delay } = require('node:timers/promises')
const koffi = require('koffi')

const KEYBOARD_INPUT = koffi.struct('DayKeyboardInput', {
  virtualKey: 'uint16_t', scanCode: 'uint16_t', flags: 'uint32_t', time: 'uint32_t', extraInfo: 'uintptr_t',
})
const MOUSE_INPUT = koffi.struct('DayMouseInput', {
  dx: 'int32_t', dy: 'int32_t', data: 'uint32_t', flags: 'uint32_t', time: 'uint32_t', extraInfo: 'uintptr_t',
})
const INPUT = koffi.struct('DayInput', {
  type: 'uint32_t', data: koffi.union('DayInputData', { keyboard: KEYBOARD_INPUT, mouse: MOUSE_INPUT }),
})
const user32 = koffi.load('user32.dll')
const foreground = user32.func('uintptr_t __stdcall GetForegroundWindow()')
const isWindow = user32.func('int __stdcall IsWindow(uintptr_t window)')
const activate = user32.func('int __stdcall SetForegroundWindow(uintptr_t window)')
const shellWindow = user32.func('uintptr_t __stdcall GetShellWindow()')
const windowProcess = user32.func('uint32_t __stdcall GetWindowThreadProcessId(uintptr_t window, _Out_ uint32_t *process)')
const keyState = user32.func('int16_t __stdcall GetAsyncKeyState(int key)')
const sendInput = user32.func('SendInput', 'uint32_t', ['uint32_t', koffi.pointer(INPUT), 'int32_t'])

function processOf(window) {
  const processId = [0]
  return windowProcess(window, processId) ? processId[0] : 0
}

function externalWindow(window) {
  if (!window || window === shellWindow() || !isWindow(window)) return false
  const pid = processOf(window)
  return pid !== 0 && pid !== process.pid
}

const pasteKeys = [[0x11, 0], [0x56, 0], [0x56, 2], [0x11, 2]].map(([virtualKey, flags]) => ({
  type: 1, data: { keyboard: { virtualKey, scanCode: 0, flags, time: 0, extraInfo: 0 } },
}))

function createWindowsPaste() {
  let previous = 0
  let previousProcess = 0

  function remember(window = foreground()) {
    if (externalWindow(window)) {
      previous = window
      previousProcess = processOf(window)
    }
  }

  function watch(window) {
    remember()
    window.hookWindowMessage(0x0006, (wParam, lParam) => {
      if (wParam.readUInt16LE() === 0) return
      // WM_ACTIVATE supplies the window being deactivated when Day receives focus.
      const other = lParam.length === 8 ? Number(lParam.readBigUInt64LE()) : lParam.readUInt32LE()
      remember(other)
    })
    const timer = setInterval(() => remember(), 120)
    timer.unref()
    window.once('closed', () => clearInterval(timer))
  }

  async function paste(copy) {
    const initial = foreground()
    if (externalWindow(initial)) remember(initial)
    const target = previous
    const targetProcess = previousProcess
    await copy()
    if (!externalWindow(target) || processOf(target) !== targetProcess) throw new Error('已复制，找不到刚才的输入窗口。')
    const current = foreground()
    if (current !== target) {
      if (current !== initial || processOf(current) !== process.pid || !activate(target)) {
        throw new Error('已复制，请切回输入窗口粘贴。')
      }
      for (let retries = 0; retries < 8 && foreground() !== target; retries++) await delay(15)
    }
    if (foreground() !== target || processOf(target) !== targetProcess) throw new Error('已复制，请切回输入窗口粘贴。')
    if ([0x10, 0x11, 0x12, 0x56, 0x5b, 0x5c].some(key => keyState(key) < 0)) throw new Error('已复制，请松开按键后重试。')
    if (sendInput(pasteKeys.length, pasteKeys, koffi.sizeof(INPUT)) !== pasteKeys.length) {
      throw new Error('已复制，当前窗口无法接收自动粘贴。')
    }
  }

  return { watch, paste }
}

module.exports = { createWindowsPaste }
