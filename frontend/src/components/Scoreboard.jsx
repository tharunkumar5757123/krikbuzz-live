import { Activity, ArrowUpRight, CircleDot, Radio, Zap } from 'lucide-react'

function formatTeam(team = '') {
  return String(team).toUpperCase()
}

export default function Scoreboard({ match, connection, latestBall }) {
  const score = match?.inningsScores?.at(-1)
  const currentCycle = match?.cycle || 1
  const currentInnings = match?.innings || 1
  const hasCurrentInningsBall = latestBall &&
    (latestBall.cycle ?? currentCycle) === currentCycle &&
    latestBall.innings === currentInnings
  const awaitingFirstDelivery = (
    match?.status === 'live' &&
    !hasCurrentInningsBall &&
    !(score?.legalBalls || score?.runs || score?.wickets)
  )
  const battingTeam = score?.battingTeam || match?.teams?.[0] || 'India'
  const opponent = match?.teams?.find((team) => team !== battingTeam) || 'Australia'
  const connected = connection === 'live'
  const chasing = match?.innings === 2 && match?.target != null
  const runsToWin = chasing ? Math.max(0, match.target - (score?.runs || 0)) : null

  return (
    <section className="score-hero relative overflow-hidden rounded-[2rem] border border-white/[0.08] p-5 sm:p-8 lg:p-10">
      <div aria-hidden="true" className="score-glow" />
      <div className="relative z-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="live-pill">
              {match?.status === 'complete' ? 'MATCH COMPLETE' : <><span className="live-dot" /> LIVE MATCH</>}
            </span>
            <span className="match-format">
              {match?.name || 'Krikbuzz Live Demo'} · {match?.format || 'T20'} · {match?.oversPerInnings || 20} overs · Cycle {match?.cycle || 1}
            </span>
          </div>
          <div
            aria-live="polite"
            className={`connection-pill ${connected ? 'connection-live' : ''}`}
            role="status"
          >
            <Radio size={14} />
            {connected
              ? 'Live updates on'
              : connection === 'reconnecting'
                ? 'Reconnecting…'
                : connection === 'offline'
                  ? 'Offline'
                  : 'Connecting…'}
          </div>
        </div>

        <div className="mt-8 grid items-center gap-5 sm:grid-cols-[1fr_auto_1fr] sm:gap-7">
          <div>
            <div className="team-crest">{battingTeam.slice(0, 1)}</div>
            <p className="mt-3 text-xs font-bold uppercase tracking-[0.24em] text-slate-400">
              Batting · {match?.innings === 2 ? '2nd' : '1st'} innings
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">
              {formatTeam(battingTeam)}
            </h1>
          </div>

          <div aria-live="polite" className="score-main text-left sm:min-w-60 sm:text-center">
            <div className="flex items-baseline gap-2 sm:justify-center">
              <span className="score-number">{score?.runs ?? 0}</span>
              <span className="score-divider">/</span>
              <span className="score-wickets">{score?.wickets ?? 0}</span>
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-400">
              {score?.overs || '0.0'} <span className="text-slate-600">overs</span>
            </p>
            {awaitingFirstDelivery && (
              <p className="mt-2 text-xs font-semibold text-lime-100/70" role="status">
                Waiting for the first delivery
              </p>
            )}
          </div>

          <div className="sm:text-right">
            <div className="team-crest team-crest-muted sm:ml-auto">{opponent.slice(0, 1)}</div>
            <p className="mt-3 text-xs font-bold uppercase tracking-[0.24em] text-slate-500">
              {chasing ? `Target · ${formatTeam(opponent)}` : 'In the field'}
            </p>
            <h2 className="mt-1 text-xl font-black tracking-tight text-slate-300 sm:text-2xl">
              {chasing ? match.target : formatTeam(opponent)}
            </h2>
            {chasing && (
              <p className="mt-1 text-xs font-semibold text-slate-400">
                {runsToWin === 0 ? 'Target reached' : `${formatTeam(battingTeam)} needs ${runsToWin} to win`}
                {match.firstInningsScore != null && ` · ${formatTeam(opponent)} scored ${match.firstInningsScore}`}
              </p>
            )}
          </div>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="score-stat">
            <span className="score-stat-icon"><Activity size={15} /></span>
            <span className="score-stat-label">Run rate</span>
            <strong>{score?.runRate?.toFixed(2) || '0.00'}</strong>
          </div>
          <div className="score-stat">
            <span className="score-stat-icon"><CircleDot size={15} /></span>
            <span className="score-stat-label">Legal balls</span>
            <strong>{score?.legalBalls ?? 0}</strong>
          </div>
          <div className="score-stat col-span-2 sm:col-span-1">
            <span className="score-stat-icon"><Zap size={15} /></span>
            <span className="score-stat-label">Last ball</span>
            <strong>{latestBall ? latestBall.wicket ? 'WICKET' : `${latestBall.runs} RUN${latestBall.runs === 1 ? '' : 'S'}` : '—'}</strong>
          </div>
          <div className="score-stat hidden sm:flex">
            <span className="score-stat-icon"><ArrowUpRight size={15} /></span>
            <span className="score-stat-label">Match centre</span>
            <strong>DEMO · 01</strong>
          </div>
        </div>
        {latestBall?.commentary && (
          <p className="mt-5 flex items-center gap-2 text-sm font-medium text-lime-100/80 animate-fade-in">
            <span className="commentary-mark">✦</span>
            {latestBall.commentary}
          </p>
        )}
        {match?.status === 'complete' && match.result && (
          <div aria-live="polite" className="mt-5 rounded-xl border border-lime-300/20 bg-lime-300/[0.08] px-4 py-3" role="status">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-lime-200">Match result</p>
            <p className="mt-1 text-base font-black text-white">{match.result}</p>
          </div>
        )}
        {match?.status === 'live' && match.lastResult && (
          <p className="mt-4 text-xs font-semibold text-slate-400" role="status">
            Previous cycle · {match.lastWinner ? `${match.lastWinner} · ` : ''}{match.lastResult}
          </p>
        )}
      </div>
    </section>
  )
}
