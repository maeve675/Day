import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { Icon } from './icons'

export function Popover({ className, label, text, icon, showChevron = false, selected, disabled, children }: {
  className: string
  label: string
  text?: string
  icon?: ReactNode
  showChevron?: boolean
  selected?: boolean
  disabled?: boolean
  children: (close: () => void) => ReactNode
}) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const close = () => panel.current?.hidePopover()

  useEffect(() => { if (disabled) close() }, [disabled])

  return <div className={'workspace-popover ' + className}>
    <button type="button" className="popover-trigger" aria-label={label} popoverTarget={id}
      data-selected={selected || undefined} disabled={disabled}>
      {icon ?? <span>{text}</span>}
      {showChevron && !disabled && <Icon name="chevron-down" size={14} />}
    </button>
    <div id={id} ref={panel} popover="auto" className="popover-items" onWheel={event => event.stopPropagation()}>
      {children(close)}
    </div>
  </div>
}

