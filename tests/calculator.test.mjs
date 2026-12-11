import test from 'node:test'
import assert from 'node:assert/strict'
import { calculate, MAX_EXPRESSION_LENGTH } from '../shared/calculator.mjs'

test('respects precedence, parentheses and left associativity with both operator styles', () => {
  assert.equal(calculate('2 + 3 × 4'), '14')
  assert.equal(calculate('(2 + 3) * 4'), '20')
  assert.equal(calculate('24 ÷ 3 / 2'), '4')
  assert.equal(calculate('12 − 3 - 2'), '7')
})

test('supports decimal inputs, unary signs and percentages', () => {
  assert.equal(calculate('0.1 + 0.2'), '0.3')
  assert.equal(calculate('.5 + 1.'), '1.5')
  assert.equal(calculate('-(2 + 3) × -2'), '10')
  assert.equal(calculate('250 × (10 + 5)%'), '37.5')
  assert.equal(calculate('-2.5%'), '-0.025')
})

test('chains scientific notation and avoids rounding intermediate operations', () => {
  assert.equal(calculate('1 / 3 * 3'), '1')
  const result = calculate('1000000000000 * 1000000000')
  assert.equal(result, '1e+21')
  assert.equal(calculate(result + ' / 1e+21'), '1')
  assert.equal(calculate('1.7976931348623157e+308'), '1.7976931348623157e+308')
})

test('rejects invalid, unfinished and non-arithmetic input', () => {
  for (const expression of ['', ' ', '1++', '1..2', '1 2', '2(3)', '()', '1e-', '50%%', 'Math.random()', 'alert(1)']) {
    assert.throws(() => calculate(expression))
  }
  assert.throws(() => calculate('2 × (3 + 4'), /括号/)
})

test('rejects division by zero, overflow, and oversized formulas', () => {
  assert.throws(() => calculate('1 / (2 - 2)'), /除以零/)
  assert.throws(() => calculate('0 / -0'), /除以零/)
  assert.throws(() => calculate('1e308 × 10'), /范围/)
  assert.throws(() => calculate('1e999'), /范围/)
  assert.throws(() => calculate('1'.repeat(MAX_EXPRESSION_LENGTH + 1)), /256/)
})
