export function getPredictionTarget(match, balls) {
  const matchComplete = match?.status === 'complete'
  const innings = matchComplete ? 1 : match?.innings || 1
  const cycle = (match?.cycle || 1) + (matchComplete ? 1 : 0)
  if (matchComplete) {
    return { cycle, innings, over: 1, complete: false, nextMatch: true }
  }

  const inningsScore = match?.inningsScores?.find((score) => score.innings === innings)
  const legalBalls = inningsScore?.legalBalls ?? match?.legalBalls ?? 0
  const currentOver = Math.floor(legalBalls / 6) + 1
  const started = balls.some((ball) => (
    (ball.cycle ?? cycle) === cycle && ball.innings === innings && ball.over === currentOver
  ))
  const nextOver = currentOver + (started ? 1 : 0)
  const oversPerInnings = match?.oversPerInnings || 20
  const complete = (
    nextOver > oversPerInnings ||
    legalBalls >= oversPerInnings * 6
  )

  return {
    cycle,
    innings,
    over: complete ? null : nextOver,
    complete,
  }
}
