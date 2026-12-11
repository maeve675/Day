import '@fontsource-variable/inter'
import './styles.css'
import './tray-menu.css'

type TrayState = {
  theme: 'light' | 'dark' | 'system'
  side: 'left' | 'right'
  writable: boolean
  repeat: boolean
  startup: boolean
  startupAvailable: boolean
}

declare global {
  interface Window {
    trayMenu: {
      onOpen(callback: (state: TrayState) => void): void
      expand(expanded: boolean): void
      act(action: string): void
    }
  }
}

const layout = document.querySelector<HTMLElement>('.tray-layout')!
const main = layout.querySelector<HTMLElement>('[role="menu"]')!
const flyout = layout.querySelector<HTMLElement>('.tray-flyout')!
const focusItem = main.querySelector<HTMLButtonElement>('[data-action="focus"]')!
const startupItem = main.querySelector<HTMLButtonElement>('[data-action="startup"]')!
const repeatItem = flyout.querySelector<HTMLButtonElement>('[data-action="repeat"]')!
const enabledItems = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]

function setExpanded(expanded: boolean) {
  if (expanded === !flyout.hidden) return
  flyout.hidden = !expanded
  focusItem.setAttribute('aria-expanded', String(expanded))
  window.trayMenu.expand(expanded)
}

window.trayMenu.onOpen(state => {
  document.documentElement.dataset.theme = state.theme
  layout.dataset.side = state.side
  focusItem.disabled = !state.writable
  repeatItem.disabled = !state.repeat
  startupItem.disabled = !state.startupAvailable
  startupItem.setAttribute('aria-checked', String(state.startup))
  flyout.hidden = true
  focusItem.setAttribute('aria-expanded', 'false')
  main.focus()
})

for (const item of layout.querySelectorAll<HTMLButtonElement>('button')) {
  item.tabIndex = -1
  item.addEventListener('click', () => {
    if (item === focusItem) {
      setExpanded(true)
      enabledItems(flyout)[0]?.focus()
    } else if (item.dataset.action) {
      window.trayMenu.act(item.dataset.action)
    }
  })
  if (main.contains(item)) {
    item.addEventListener('pointerenter', () => {
      if (!item.disabled && flyout.contains(document.activeElement)) main.focus()
      setExpanded(item === focusItem && !item.disabled)
    })
  }
}

layout.addEventListener('pointerdown', event => {
  if (event.target instanceof Element && !event.target.closest('[role="menu"]')) window.trayMenu.act('dismiss')
})
document.addEventListener('contextmenu', event => event.preventDefault())

document.addEventListener('keydown', event => {
  const inFlyout = flyout.contains(document.activeElement)
  const towardFlyout = layout.dataset.side === 'left' ? 'ArrowLeft' : 'ArrowRight'
  const back = layout.dataset.side === 'left' ? 'ArrowRight' : 'ArrowLeft'
  if (event.key === 'Escape' || (event.key === back && !flyout.hidden)) {
    event.preventDefault()
    if (flyout.hidden) window.trayMenu.act('dismiss')
    else {
      setExpanded(false)
      focusItem.focus()
    }
  } else if (event.key === towardFlyout && document.activeElement === focusItem) {
    event.preventDefault()
    focusItem.click()
  } else if (['ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab'].includes(event.key)) {
    event.preventDefault()
    const items = enabledItems(inFlyout ? flyout : main)
    const active = items.findIndex(item => item === document.activeElement)
    const backwards = event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey)
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
      active < 0 ? (backwards ? items.length - 1 : 0) : (active + (backwards ? -1 : 1) + items.length) % items.length
    if (!inFlyout && items[index] !== focusItem) setExpanded(false)
    items[index]?.focus()
  }
})
