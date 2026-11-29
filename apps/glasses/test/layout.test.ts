import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { center } from '../src/core/screens'
import { imageKey, structureOf, validate, type Layout, type TextBox } from '../src/display/layout'

const page = (): Layout => ({
  name: 't',
  boxes: [{ kind: 'text', id: 1, name: 'a', x: 0, y: 0, w: 100, h: 40, content: 'x', capture: true }],
  menu: [{ id: 1, name: 'Home' }],
})

describe('validate', () => {
  test('accepts a minimal page', () => {
    assert.deepEqual(validate(page()), [])
  })

  test('reports G2 rule violations', () => {
    const l = page()
    l.boxes.push({
      kind: 'text',
      id: 1,
      name: 'way-too-long-name!',
      x: 500,
      y: 0,
      w: 100,
      h: 40,
      content: 'y',
      capture: true,
    })
    l.boxes.push({
      kind: 'image',
      id: 3,
      name: 'img',
      x: 0,
      y: 0,
      w: 300,
      h: 144,
      spec: { type: 'icon', icon: 'ok', label: '' },
    })
    l.menu = [{ id: 0, name: 'x'.repeat(40) }]
    const errors = validate(l).join('\n')
    for (const expected of [
      'exactly one',
      'duplicate container id',
      'name too long',
      'off-canvas',
      'invalid image size',
      'invalid menu id',
      'menu label too long',
    ]) {
      assert.match(errors, new RegExp(expected))
    }
  })
})

describe('structureOf / imageKey', () => {
  test('text changes keep the structure; menu changes do not', () => {
    const a = page()
    const b = page()
    ;(b.boxes[0] as TextBox).content = 'changed'
    assert.equal(structureOf(a), structureOf(b))
    b.menu = [{ id: 1, name: 'Refresh' }]
    assert.notEqual(structureOf(a), structureOf(b))
  })

  test('chart keys ignore float noise', () => {
    const chart = (price: number) => ({
      type: 'chart' as const,
      coin: 'ETH',
      price,
      changePct: 1,
      closes: [1, 2],
      tag: '24H',
    })
    assert.equal(imageKey(chart(3412.5000001)), imageKey(chart(3412.5)))
    assert.notEqual(imageKey(chart(3413)), imageKey(chart(3412.5)))
  })
})

test('center pads with spaces for the proportional font', () => {
  assert.equal(center('ab', 95), '    ab')
  assert.equal(center('x'.repeat(100)), 'x'.repeat(100))
})
