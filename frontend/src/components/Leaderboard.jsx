import { useEffect, useState } from 'react'
import { Crown, Medal, Trophy } from 'lucide-react'
import { apiRequest } from '../api'

const rankStyles = ['rank-gold', 'rank-silver', 'rank-bronze']

export default function Leaderboard({ matchId, refreshKey }) {
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function loadLeaderboard() {
      try {
        const result = await apiRequest(`/matches/${encodeURIComponent(matchId)}/leaderboard`)
        if (active) {
          setEntries(result.leaderboard || [])
          setError('')
        }
      } catch (loadError) {
        if (active) setError(loadError.message)
      } finally {
        if (active) setLoading(false)
      }
    }

    loadLeaderboard()
    const interval = window.setInterval(loadLeaderboard, 20_000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [matchId, refreshKey])

  return (
    <section aria-labelledby="leaderboard-title" className="panel-card" id="leaderboard">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">FAN POWER</p>
          <h2 id="leaderboard-title">Leaderboard</h2>
        </div>
        <span className="icon-chip icon-chip-amber"><Trophy size={17} /></span>
      </div>
      {loading ? (
        <div className="skeleton mt-5 h-28" />
      ) : error ? (
        <p className="form-error mt-4" role="alert">{error}</p>
      ) : entries.length === 0 ? (
        <div className="empty-state py-6">
          <Crown className="text-amber-300" size={25} />
          <p>First prediction, first place.</p>
          <span>Make a call to get on the board.</span>
        </div>
      ) : (
        <ol className="mt-4 space-y-2">
          {entries.slice(0, 5).map((entry, index) => (
            <li className="leader-row" key={`${entry.name}-${index}`}>
              <span className={`rank-badge ${rankStyles[index] || ''}`}>
                {index < 3 ? <Medal size={15} /> : String(index + 1).padStart(2, '0')}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-200">{entry.name}</span>
              <span className="text-right">
                <strong className="block text-sm font-black text-white">{entry.points}</strong>
                <small className="text-[10px] uppercase tracking-wider text-slate-500">points</small>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
