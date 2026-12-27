export function getContiguousBallPrefix(balls, afterSequence) {
  const contiguous = []
  let nextSequence = afterSequence + 1

  for (const ball of balls) {
    if (!Number.isSafeInteger(ball.seq) || ball.seq < nextSequence) continue
    if (ball.seq !== nextSequence) break
    contiguous.push(ball)
    nextSequence += 1
  }

  return { balls: contiguous, nextSequence }
}
