import assert from 'node:assert/strict'
import test from 'node:test'
import { getActiveInnings } from '../src/utils/activeInnings.js'

test('resets to the first innings when a new cycle starts', () => {
  assert.equal(
    getActiveInnings(2, { innings: 1, inningsEnded: false, matchEnded: false }, true),
    1,
  )
})

test('advances innings after the first innings ends in the same cycle', () => {
  assert.equal(
    getActiveInnings(1, { innings: 1, inningsEnded: true, matchEnded: false }, false),
    2,
  )
})
