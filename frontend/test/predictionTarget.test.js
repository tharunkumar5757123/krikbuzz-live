import assert from 'node:assert/strict'
import test from 'node:test'
import { getPredictionTarget } from '../src/utils/predictionTarget.js'

test('starts predictions at over 1 for the new cycle first innings', () => {
  const target = getPredictionTarget(
    {
      cycle: 78,
      innings: 1,
      inningsScores: [{ innings: 1, legalBalls: 0 }],
      oversPerInnings: 20,
      status: 'live',
    },
    [{ cycle: 77, innings: 2, over: 10 }],
  )

  assert.deepEqual(target, { cycle: 78, innings: 1, over: 1, complete: false })
})

test('opens predictions for over 1 of the next match when the current match completes', () => {
  const target = getPredictionTarget(
    {
      cycle: 78,
      innings: 2,
      inningsScores: [{ innings: 2, legalBalls: 120 }],
      oversPerInnings: 20,
      status: 'complete',
    },
    [],
  )

  assert.deepEqual(target, {
    cycle: 79,
    innings: 1,
    over: 1,
    complete: false,
    nextMatch: true,
  })
})

test('closes predictions instead of showing over 21 when an innings reaches its limit', () => {
  const target = getPredictionTarget(
    {
      cycle: 78,
      innings: 2,
      inningsScores: [{ innings: 2, legalBalls: 120 }],
      oversPerInnings: 20,
      status: 'live',
    },
    [],
  )

  assert.deepEqual(target, { cycle: 78, innings: 2, over: null, complete: true })
})
