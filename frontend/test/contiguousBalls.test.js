import assert from 'node:assert/strict'
import test from 'node:test'
import { getContiguousBallPrefix } from '../src/utils/contiguousBalls.js'

test('returns only deliveries contiguous with the current sequence', () => {
  const result = getContiguousBallPrefix(
    [{ seq: 5 }, { seq: 6 }, { seq: 8 }, { seq: 9 }],
    4,
  )

  assert.deepEqual(result, {
    balls: [{ seq: 5 }, { seq: 6 }],
    nextSequence: 7,
  })
})

test('skips already-applied deliveries before checking the next sequence', () => {
  const result = getContiguousBallPrefix(
    [{ seq: 3 }, { seq: 4 }, { seq: 5 }],
    3,
  )

  assert.deepEqual(result, {
    balls: [{ seq: 4 }, { seq: 5 }],
    nextSequence: 6,
  })
})

test('identifies the incoming delivery as next after recovering the missing ball', () => {
  const recovered = getContiguousBallPrefix([{ seq: 101 }], 100)

  assert.equal(recovered.nextSequence, 102)
})
