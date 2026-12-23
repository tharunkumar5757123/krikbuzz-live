import { useMemo, useState } from 'react'
import { Check, LockKeyhole, Sparkles } from 'lucide-react'
import { apiRequest } from '../api'

function getNextOver(match, balls) {
  const innings = match?.innings || 1
  const cycle = match?.cycle || 1
  const inningsScore = match?.inningsScores?.find((score) => score.innings === innings)
  const legalBalls = inningsScore?.legalBalls ?? match?.legalBalls ?? 0
  const currentOver = Math.floor(legalBalls / 6) + 1
  const started = balls.some((ball) => (
    (ball.cycle ?? cycle) === cycle && ball.innings === innings && ball.over === currentOver
  ))
  const over = currentOver + (started ? 1 : 0)
  const oversPerInnings = match?.oversPerInnings || 20
  return {
    cycle,
    innings,
    over,
    complete: match?.status === 'complete' || over > oversPerInnings || legalBalls >= oversPerInnings * 6,
  }
}

const buckets = [
  { value: '0-5', label: '0–5', caption: 'A quiet over' },
  { value: '6-10', label: '6–10', caption: 'Keep it ticking' },
  { value: '11+', label: '11+', caption: 'Big over energy' },
]

export default function PredictionPanel({ match, balls, token, onNeedAuth, onPredictionSaved }) {
  const target = useMemo(() => getNextOver(match, balls), [balls, match])
  const targetKey = `${target.cycle}:${target.innings}:${target.over}`
  const [predictionState, setPredictionState] = useState({ key: '', selection: '', saved: false, pending: false, message: '', error: '' })
  const currentState = predictionState.key === targetKey
    ? predictionState
    : { key: targetKey, selection: '', saved: false, pending: false, message: '', error: '' }
  const { selection, saved, pending, message, error } = currentState

  function updatePrediction(patch) {
    setPredictionState((previous) => ({
      ...(previous.key === targetKey ? previous : currentState),
      ...patch,
      key: targetKey,
    }))
  }

  async function submitPrediction(event) {
    event.preventDefault()
    if (!token) {
      onNeedAuth()
      return
    }
    if (!selection) return

    updatePrediction({ pending: true, error: '' })
    try {
      await apiRequest(`/matches/${encodeURIComponent(match.matchId)}/predictions`, {
        token,
        method: 'POST',
        body: { ...target, bucket: selection },
      })
      updatePrediction({ saved: true, message: `Locked in for over ${target.over}. Good luck!` })
      onPredictionSaved()
    } catch (requestError) {
      updatePrediction({ error: requestError.message })
    } finally {
      updatePrediction({ pending: false })
    }
  }

  return (
    <section aria-labelledby="prediction-title" className="panel-card prediction-card" id="predictions">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">PLAY ALONG</p>
          <h2 id="prediction-title">Call the over</h2>
        </div>
        <span className="icon-chip"><Sparkles size={17} /></span>
      </div>
      <div className="prediction-target">
        <span className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Predicting</span>
        <strong>Over {target.over}</strong>
        <span className="target-innings">
          {target.complete
            ? match.status === 'complete'
              ? 'Match complete · predictions closed'
              : `Innings ${target.innings} complete · predictions closed`
            : `Innings ${target.innings} · locks at first ball`}
        </span>
      </div>

      <form className="mt-4" onSubmit={submitPrediction}>
        {target.complete ? (
          <p className="mt-4 text-sm text-slate-400" role="status">
            Predictions reopen when the next innings begins.
          </p>
        ) : (
          <fieldset disabled={saved || pending}>
            <legend className="mb-2 text-xs font-semibold text-slate-400">Total runs in the over</legend>
            <div className="grid grid-cols-3 gap-2">
              {buckets.map((bucket) => (
                <button
                  aria-pressed={selection === bucket.value}
                  className={`bucket-button ${selection === bucket.value ? 'bucket-selected' : ''}`}
                  key={bucket.value}
                  onClick={() => updatePrediction({ selection: bucket.value })}
                  type="button"
                >
                  <strong>{bucket.label}</strong>
                  <span>{bucket.caption}</span>
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {error && <p className="form-error mt-3" role="alert">{error}</p>}
        {message && <p className="form-success mt-3" role="status"><Check size={15} />{message}</p>}
        {!saved && !target.complete && (
          <button
            className="button-primary mt-4 w-full justify-center"
            disabled={pending || (!selection && Boolean(token))}
            type="submit"
          >
            {token ? <Sparkles size={16} /> : <LockKeyhole size={16} />}
            {pending ? 'Saving prediction…' : token ? 'Lock my prediction' : 'Sign in to predict'}
          </button>
        )}
      </form>
      <p className="mt-3 text-center text-[11px] leading-5 text-slate-500">
        Exact bucket earns 10 points · adjacent bucket earns 3
      </p>
    </section>
  )
}
