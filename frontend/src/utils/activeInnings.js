export function getActiveInnings(currentInnings, ball, startsNewCycle) {
  if (ball.inningsEnded && !ball.matchEnded) return ball.innings + 1
  if (startsNewCycle) return ball.innings
  return Math.max(currentInnings || 1, ball.innings)
}
