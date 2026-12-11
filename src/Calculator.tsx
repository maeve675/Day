import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { calculate, MAX_EXPRESSION_LENGTH } from '../shared/calculator.mjs'
import { Icon } from './icons'

const keys = [
  'C', '(', ')', '÷',
  '7', '8', '9', '×',
  '4', '5', '6', '−',
  '1', '2', '3', '+',
  '0', '.', '%', '=',
]
const keyLabels: Record<string, string> = {
  C: '清空',
  '(': '左括号',
  ')': '右括号',
  '÷': '除',
  '×': '乘',
  '−': '减',
  '+': '加',
  '.': '小数点',
  '%': '百分号',
  '=': '等于',
}
const chainsResult = /^[+−×÷%]$/
const displayOperators = (value: string) => value.replaceAll('*', '×').replaceAll('/', '÷')

export function Calculator({ active }: { active: boolean }) {
  const [expression, setExpression] = useState('')
  const [previous, setPrevious] = useState('')
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (active) field.current?.focus({ preventScroll: true })
  }, [active])

  function select(start: number, end = start) {
    const input = field.current
    input?.focus({ preventScroll: true })
    requestAnimationFrame(() => {
      if (input && input === document.activeElement) input.setSelectionRange(start, end)
    })
  }

  function edit(value: string) {
    setExpression(displayOperators(value))
    setPrevious('')
    setError('')
  }

  function equals() {
    if (!expression.trim()) return
    try {
      const result = calculate(expression)
      setPrevious(expression)
      setExpression(result)
      setError('')
      select(0, result.length)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '无法计算')
    }
  }

  function press(key: string) {
    if (key === '=') {
      equals()
      return
    }
    if (key === 'C') {
      edit('')
      select(0)
      return
    }

    const input = field.current
    let start = input?.selectionStart ?? expression.length
    let end = input?.selectionEnd ?? start
    if (previous && key !== '⌫') {
      if (chainsResult.test(key)) start = end = expression.length
      else { start = 0; end = expression.length }
    }
    if (key === '⌫') {
      if (start === end) start = Math.max(0, start - 1)
      edit(expression.slice(0, start) + expression.slice(end))
      select(start)
      return
    }

    const next = expression.slice(0, start) + key + expression.slice(end)
    if (next.length <= MAX_EXPRESSION_LENGTH) {
      edit(next)
      select(start + key.length)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' || event.key === '=') {
      event.preventDefault()
      equals()
      return
    }
    if (!previous || event.ctrlKey || event.metaKey || event.altKey) return
    const key = displayOperators(event.key === '-' ? '−' : event.key)
    if (chainsResult.test(key)) {
      event.preventDefault()
      press(key)
    }
  }

  return <div className="calculator page-enter">
    <div className="calculator-display">
      <div className={error ? 'calculator-context calculator-error' : 'calculator-context'} role="status">
        {error || (previous && `${previous} =`)}
      </div>
      <div className="calculator-input-row">
        <input
          ref={field}
          className="calculator-input"
          aria-label="算式"
          autoComplete="off"
          spellCheck={false}
          maxLength={MAX_EXPRESSION_LENGTH}
          placeholder="0"
          value={expression}
          onChange={event => edit(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="button" className="icon-button calculator-backspace" aria-label="退格" onMouseDown={event => event.preventDefault()} onClick={() => press('⌫')}><Icon name="backspace" size={16} /></button>
      </div>
    </div>
    <div className="calculator-keys" role="group" aria-label="计算器按键">
      {keys.map(key => {
        const variant = key === '=' ? ' calculator-equals' : key === 'C' || ['÷', '×', '−', '+'].includes(key) ? ' calculator-operator' : ''
        return <button
          type="button"
          key={key}
          className={`calculator-key${variant}`}
          aria-label={keyLabels[key] ?? key}
          onMouseDown={event => event.preventDefault()}
          onClick={() => press(key)}
        >{key}</button>
      })}
    </div>
  </div>
}
