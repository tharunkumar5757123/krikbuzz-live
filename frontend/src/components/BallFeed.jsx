import { ArrowUpRight, CircleDot, Radio } from 'lucide-react'

function outcomeLabel(ball) {
  if (ball.wicket) return { label: 'W', style: 'ball-wicket' }
  if (ball.extraType) return { label: ball.extraType.toUpperCase(), style: 'ball-extra' }
  if (ball.batterRuns === 4) return { label: '4', style: 'ball-boundary' }
  if (ball.batterRuns === 6) return { label: '6', style: 'ball-six' }
  return { label: String(ball.runs), style: ball.runs === 0 ? 'ball-dot' : 'ball-run' }
}

export default function BallFeed({ balls, loading }) {
  const newestFirst = [...balls].reverse()

  return (
    <section aria-labelledby="feed-title" className="panel-card">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">THE ACTION</p>
          <h2 id="feed-title">Ball by ball</h2>
        </div>
        <span className="panel-live"><Radio size={13} /> LIVE</span>
      </div>

      {loading ? (
        <div aria-label="Loading deliveries" className="space-y-3 py-4">
          {[0, 1, 2].map((item) => <div className="skeleton h-16" key={item} />)}
        </div>
      ) : newestFirst.length === 0 ? (
        <div className="empty-state">
          <CircleDot className="text-lime-300" size={26} />
          <p>Waiting for the first delivery.</p>
          <span>The live feed will appear here.</span>
        </div>
      ) : (
        <ol aria-label="Recent deliveries, newest first" className="divide-y divide-white/[0.06]">
          {newestFirst.map((ball) => {
            const outcome = outcomeLabel(ball)
            const cycleLabel = ball.cycle === 0
              ? `Legacy · Inn ${ball.innings}`
              : `Cycle ${ball.cycle ?? '—'} · Inn ${ball.innings}`
            return (
              <li className="ball-row group" key={`${ball.matchId}-${ball.seq}`}>
                <div className="ball-sequence">
                  <span>#{String(ball.seq).padStart(3, '0')}</span>
                  <span>{cycleLabel}</span>
                  <span>Over {ball.over}</span>
                </div>
                <span aria-label={ball.wicket ? 'Wicket' : `${ball.runs} runs`} className={`ball-badge ${outcome.style}`}>
                  {outcome.label}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-100">
                    {ball.wicket ? 'Wicket falls' : ball.extraType ? `${ball.extraType} delivery` : `${ball.batterRuns} run${ball.batterRuns === 1 ? '' : 's'} off the bat`}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {ball.commentary || 'Commentary is on the way…'}
                  </p>
                </div>
                <ArrowUpRight aria-hidden="true" className="shrink-0 text-slate-700 transition group-hover:text-lime-300" size={16} />
              </li>
            )
          })}
        </ol>
      )}
      <p className="mt-4 text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-600">
        Showing the latest {Math.min(balls.length, 48)} deliveries
      </p>
    </section>
  )
}
