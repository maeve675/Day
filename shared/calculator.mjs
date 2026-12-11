export const MAX_EXPRESSION_LENGTH = 256

const numberPattern = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const tokenPattern = /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|\S/gi

function finite(value) {
  if (!Number.isFinite(value)) throw new Error('结果超出计算范围。')
  return value
}

export function calculate(expression) {
  if (typeof expression !== 'string' || !expression.trim()) throw new Error('请输入算式。')
  if (expression.length > MAX_EXPRESSION_LENGTH) throw new Error('算式最多输入 256 个字符。')

  const tokens = expression.replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-').match(tokenPattern)
  let index = 0

  function primary() {
    const token = tokens[index++]
    if (token === '(') {
      const value = addition()
      if (tokens[index++] !== ')') throw new Error('括号没有闭合。')
      return value
    }
    if (token && numberPattern.test(token)) return finite(Number(token))
    throw new Error('算式格式不正确。')
  }

  function unary() {
    const token = tokens[index]
    if (token === '+' || token === '-') {
      index++
      const value = unary()
      return token === '-' ? -value : value
    }
    const value = primary()
    if (tokens[index] !== '%') return value
    index++
    return value / 100
  }

  function multiplication() {
    let value = unary()
    while (tokens[index] === '*' || tokens[index] === '/') {
      const operator = tokens[index++]
      const right = unary()
      if (operator === '/' && right === 0) throw new Error('不能除以零。')
      value = finite(operator === '*' ? value * right : value / right)
    }
    return value
  }

  function addition() {
    let value = multiplication()
    while (tokens[index] === '+' || tokens[index] === '-') {
      const operator = tokens[index++]
      const right = multiplication()
      value = finite(operator === '+' ? value + right : value - right)
    }
    return value
  }

  const result = addition()
  if (index !== tokens.length) throw new Error('算式格式不正确。')

  // Round only for display, so small binary floating-point artifacts are hidden.
  const rounded = Number(result.toPrecision(15))
  return String(Number.isFinite(rounded) ? rounded : result)
}
