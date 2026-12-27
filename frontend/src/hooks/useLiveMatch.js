import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest, createMatchSocketUrl } from '../api'
import { getActiveInnings } from '../utils/activeInnings'
import { getContiguousBallPrefix } from '../utils/contiguousBalls'

const BALL_HISTORY_LIMIT = 48
const CATCH_UP_DELIVERY_INTERVAL_MS = 1500

function calculateInningsScore(previous, ball) {
  const legalBalls = (previous?.legalBalls || 0) + (ball.legalBall ? 1 : 0)
  const runs = (previous?.runs || 0) + ball.runs
  const wickets = (previous?.wickets || 0) + (ball.wicket ? 1 : 0)
  return {
    innings: ball.innings,
    battingTeam: ball.battingTeam,
    runs,
    wickets,
    legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? Number((runs / (legalBalls / 6)).toFixed(2)) : 0,
  }
}

export function useLiveMatch(matchId = 'demo', refreshKey = 0) {
  const [match, setMatch] = useState(null)
  const [balls, setBalls] = useState([])
  const [chatEvents, setChatEvents] = useState([])
  const [connection, setConnection] = useState('connecting')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [localRefresh, setLocalRefresh] = useState(0)
  const latestSequence = useRef(0)
  const recoveryQueue = useRef(Promise.resolve())

  const applyBall = useCallback((ball) => {
    if (!Number.isSafeInteger(ball.seq) || ball.seq <= latestSequence.current) return
    latestSequence.current = ball.seq

    setBalls((current) => [...current, ball].slice(-BALL_HISTORY_LIMIT))
    setMatch((current) => {
      if (!current) return current
      const cycle = Number.isInteger(ball.cycle) ? ball.cycle : current.cycle || 1
      if (cycle < (current.cycle || 1)) return current
      const startsNewCycle = cycle > (current.cycle || 1)
      const scores = startsNewCycle ? [] : [...(current.inningsScores || [])]
      const index = scores.findIndex((score) => score.innings === ball.innings)
      scores[index < 0 ? scores.length : index] = calculateInningsScore(
        index < 0 ? null : scores[index],
        ball,
      )
      const nextInnings = ball.innings + 1
      if (
        ball.inningsEnded &&
        !ball.matchEnded &&
        !scores.some((score) => score.innings === nextInnings)
      ) {
        const teams = current.teams || []
        scores.push({
          innings: nextInnings,
          battingTeam: teams.length ? teams[(nextInnings - 1) % teams.length] : null,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          overs: '0.0',
          runRate: 0,
        })
      }
      const activeInnings = getActiveInnings(current.innings, ball, startsNewCycle)
      const activeScore = scores.find((score) => score.innings === activeInnings)
      return {
        ...current,
        cycle,
        innings: activeInnings,
        status: ball.matchEnded ? 'complete' : 'live',
        inningsRuns: activeScore?.runs || 0,
        legalBalls: activeScore?.legalBalls || 0,
        wickets: activeScore?.wickets || 0,
        firstInningsScore: startsNewCycle ? null : ball.firstInningsScore ?? current.firstInningsScore ?? null,
        target: startsNewCycle ? null : ball.target ?? current.target ?? null,
        winner: ball.matchEnded ? ball.winner ?? null : startsNewCycle ? null : current.winner ?? null,
        result: ball.matchEnded ? ball.result ?? null : startsNewCycle ? null : current.result ?? null,
        lastResultCycle: ball.lastResultCycle ?? (startsNewCycle ? current.cycle : current.lastResultCycle ?? null),
        lastWinner: ball.lastWinner ?? (startsNewCycle ? current.winner : current.lastWinner ?? null),
        lastResult: ball.lastResult ?? (startsNewCycle ? current.result : current.lastResult ?? null),
        inningsScores: scores,
        latestBall: ball,
      }
    })
  }, [])

  const refresh = useCallback(() => {
    setLocalRefresh((current) => current + 1)
  }, [])

  useEffect(() => {
    let active = true
    let socket
    let reconnectTimer
    let reconnectAttempt = 0
    let lastBallAppliedAt = 0
    const pendingBalls = new Map()

    async function loadMatch() {
      setLoading(true)
      setError('')
      setConnection('connecting')
      latestSequence.current = 0

      try {
        const [matchList, ballData] = await Promise.all([
          apiRequest('/matches'),
          apiRequest(`/matches/${encodeURIComponent(matchId)}/balls?since=0`),
        ])
        if (!active) return
        const selectedMatch = matchList.find((item) => item.matchId === matchId)
        if (!selectedMatch) throw new Error('The demo match is not available yet.')

        const scorecardSequence = selectedMatch.latestBall?.seq || 0
        const ballHistory = [...ballData.balls]
        if (
          selectedMatch.latestBall &&
          !ballHistory.some((ball) => ball.seq === scorecardSequence)
        ) {
          ballHistory.push(selectedMatch.latestBall)
        }
        ballHistory.sort((left, right) => left.seq - right.seq)

        setMatch(selectedMatch)
        setBalls(
          ballHistory
            .filter((ball) => ball.seq <= scorecardSequence)
            .slice(-BALL_HISTORY_LIMIT),
        )
        latestSequence.current = scorecardSequence
        const initialCatchUp = getContiguousBallPrefix(
          ballHistory.filter((ball) => ball.seq > scorecardSequence),
          scorecardSequence,
        )
        initialCatchUp.balls.forEach(applyBall)
        setLoading(false)
        connect()
      } catch (loadError) {
        if (!active) return
        setError(loadError.message)
        setConnection('offline')
        setLoading(false)
      }
    }

    function receiveBall(ball) {
      recoveryQueue.current = recoveryQueue.current.then(async () => {
        if (!active || !Number.isSafeInteger(ball.seq) || ball.seq <= latestSequence.current) return
        let catchingUp = ball.seq > latestSequence.current + 1 || pendingBalls.size > 0
        pendingBalls.set(ball.seq, ball)

        while (active) {
          const expectedSequence = latestSequence.current + 1

          if (pendingBalls.has(expectedSequence)) {
            const nextBall = pendingBalls.get(expectedSequence)
            pendingBalls.delete(expectedSequence)
            if (catchingUp && lastBallAppliedAt) {
              const remainingDelay = CATCH_UP_DELIVERY_INTERVAL_MS - (Date.now() - lastBallAppliedAt)
              if (remainingDelay > 0) {
                await new Promise((resolve) => window.setTimeout(resolve, remainingDelay))
              }
              if (!active) break
            }
            applyBall(nextBall)
            lastBallAppliedAt = Date.now()
            setError('')
            continue
          }

          const recovery = await apiRequest(
            `/matches/${encodeURIComponent(matchId)}/balls?since=${latestSequence.current}`,
          )
          if (!active) break

          const recovered = getContiguousBallPrefix(recovery.balls, latestSequence.current)
          if (recovered.balls.length === 0) {
            if (pendingBalls.size > 0) {
              setError(`Live feed catch-up is waiting for delivery #${expectedSequence}.`)
            }
            break
          }

          catchingUp = true
          recovered.balls.forEach((recoveredBall) => pendingBalls.set(recoveredBall.seq, recoveredBall))
        }
      }).catch((recoveryError) => {
        if (active) setError(`Live feed catch-up failed: ${recoveryError.message}`)
      })
    }

    function connect() {
      if (!active) return
      setConnection(reconnectAttempt === 0 ? 'connecting' : 'reconnecting')
      socket = new WebSocket(createMatchSocketUrl(matchId, latestSequence.current))
      socket.onopen = () => {
        reconnectAttempt = 0
        setError('')
        setConnection('live')
      }
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data)
          if (message.type === 'ball') receiveBall(message)
          if (message.type === 'commentary') {
            setBalls((current) => current.map((ball) => (
              ball.seq === message.seq ? { ...ball, commentary: message.commentary } : ball
            )))
            setMatch((current) => current?.latestBall?.seq === message.seq
              ? { ...current, latestBall: { ...current.latestBall, commentary: message.commentary } }
              : current)
          }
          if (message.type === 'chat') {
            setChatEvents((current) => [...current, message.chat].slice(-30))
          }
        } catch {
          setError('A live update could not be read. Reconnecting to the match feed.')
        }
      }
      socket.onclose = () => {
        if (!active) return
        setConnection('reconnecting')
        reconnectAttempt += 1
        const delay = Math.min(1000 * 2 ** Math.min(reconnectAttempt - 1, 4), 15_000)
        reconnectTimer = window.setTimeout(connect, delay)
      }
      socket.onerror = () => socket.close()
    }

    loadMatch()
    return () => {
      active = false
      window.clearTimeout(reconnectTimer)
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close()
    }
  }, [applyBall, localRefresh, matchId, refreshKey])

  return { match, balls, chatEvents, connection, loading, error, refresh }
}
