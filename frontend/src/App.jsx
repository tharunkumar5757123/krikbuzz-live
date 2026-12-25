import { useState } from 'react'
import { Activity, ArrowDown, ChevronDown, CircleHelp, ExternalLink, LogOut, Radio, ShieldCheck } from 'lucide-react'
import './App.css'
import AuthDialog from './components/AuthDialog'
import AskMatch from './components/AskMatch'
import BallFeed from './components/BallFeed'
import FanChat from './components/FanChat'
import Leaderboard from './components/Leaderboard'
import PredictionPanel from './components/PredictionPanel'
import Scoreboard from './components/Scoreboard'
import { useLiveMatch } from './hooks/useLiveMatch'

function readSession() {
  try {
    return JSON.parse(window.localStorage.getItem('krikbuzz-session') || 'null')
  } catch {
    return null
  }
}

function App() {
  const [session, setSession] = useState(readSession)
  const [authOpen, setAuthOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [leaderboardRefresh, setLeaderboardRefresh] = useState(0)
  const { match, balls, chatEvents, connection, loading, error } = useLiveMatch('demo', reloadKey)
  const latestBall = [...balls].reverse().find((ball) => (
    (ball.cycle ?? match?.cycle ?? 1) === (match?.cycle ?? 1)
  )) || match?.latestBall

  function saveSession(authResult) {
    const nextSession = { token: authResult.token, user: authResult.user }
    window.localStorage.setItem('krikbuzz-session', JSON.stringify(nextSession))
    setSession(nextSession)
  }

  function signOut() {
    window.localStorage.removeItem('krikbuzz-session')
    setSession(null)
  }

  return (
    <div className="min-h-screen overflow-hidden bg-[#080c12] text-slate-100 selection:bg-lime-300 selection:text-slate-950">
      <div aria-hidden="true" className="page-grain" />
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#080c12]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-[72px] max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-7 lg:px-10">
          <a aria-label="Krikbuzz Live home" className="brand-lockup" href="#top">
            <span className="brand-mark"><Activity size={19} strokeWidth={2.6} /></span>
            <span className="brand-name">krikbuzz<span>live</span></span>
          </a>

          <nav aria-label="Main navigation" className="hidden items-center gap-7 md:flex">
            <a className="nav-link nav-link-active" href="#top">Match centre</a>
            <a className="nav-link" href="#predictions">Predictions</a>
            <a className="nav-link" href="#community">Fan zone</a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-2 text-xs font-semibold text-slate-500 sm:flex">
              <Radio size={14} className={connection === 'live' ? 'text-lime-300' : ''} />
              {connection === 'live'
                ? 'YOU’RE LIVE'
                : connection === 'reconnecting'
                  ? 'RECONNECTING'
                  : connection === 'offline'
                    ? 'OFFLINE'
                    : 'CONNECTING'}
            </div>
            {session?.user ? (
              <div className="flex items-center gap-2">
                <div className="hidden text-right sm:block">
                  <p className="max-w-32 truncate text-xs font-bold text-white">{session.user.name}</p>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">
                    {session.user.role === 'admin' ? 'Admin' : 'Fan'}
                  </p>
                </div>
                <button aria-label="Sign out" className="user-button" onClick={signOut} title="Sign out" type="button">
                  <span>{session.user.name?.slice(0, 1).toUpperCase() || 'F'}</span>
                  <LogOut aria-hidden="true" className="logout-icon" size={13} />
                </button>
              </div>
            ) : (
              <button className="button-outline" onClick={() => setAuthOpen(true)} type="button">
                <span className="hidden sm:inline">Sign in</span>
                <span className="sm:hidden">Join</span>
                <ChevronDown aria-hidden="true" size={14} />
              </button>
            )}
          </div>
        </div>
      </header>

      <nav aria-label="Mobile navigation" className="mobile-nav md:hidden">
        <a className="mobile-nav-link mobile-nav-link-active" href="#top">Match centre</a>
        <a className="mobile-nav-link" href="#predictions">Predictions</a>
        <a className="mobile-nav-link" href="#community">Fan zone</a>
      </nav>

      <main className="relative mx-auto w-full max-w-[1440px] px-4 pb-14 pt-7 sm:px-7 sm:pt-10 lg:px-10">
        <section className="mb-6 flex flex-wrap items-end justify-between gap-4 animate-rise-in" id="top">
          <div>
            <div className="mb-3 flex items-center gap-2">
              <span className="eyebrow">INDIA’S GAME. EVERY FAN’S SEAT.</span>
              <span className="hero-spark">✳</span>
            </div>
            <h1 className="page-title">
              The match is <span>alive.</span>
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400 sm:text-base">
              Every delivery, every reaction. Stay in the middle of it all.
            </p>
          </div>
          <a className="jump-link" href="#live-feed">
            Jump to live feed <ArrowDown size={15} />
          </a>
        </section>

        {error && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-sm text-rose-200" role="alert">
            <span>{error}</span>
            <button className="text-xs font-bold underline decoration-rose-300/50 underline-offset-4" onClick={() => setReloadKey((key) => key + 1)} type="button">
              Retry connection
            </button>
          </div>
        )}

        {loading && !match ? (
          <section aria-label="Loading live match" className="score-hero skeleton h-[350px]" />
        ) : match ? (
          <>
            <Scoreboard connection={connection} latestBall={latestBall} match={match} />

            <div className="mt-6 grid min-w-0 gap-5 lg:grid-cols-12 lg:items-start">
              <div className="min-w-0 space-y-5 lg:col-span-7">
                <div id="live-feed">
                  <BallFeed balls={balls} loading={loading} />
                </div>
                <AskMatch key={`ask-${match.matchId}:${match.cycle}`} matchId={match.matchId} />
              </div>

              <aside aria-label="Fan match tools" className="min-w-0 space-y-5 lg:col-span-5">
                <div id="predictions">
                <PredictionPanel
                  balls={balls}
                  key={`prediction-${match.matchId}:${match.cycle}`}
                  match={match}
                  onNeedAuth={() => setAuthOpen(true)}
                  onPredictionSaved={() => setLeaderboardRefresh((value) => value + 1)}
                  token={session?.token}
                />
                </div>
                <Leaderboard
                  key={`leaderboard-${match.matchId}:${match.cycle}`}
                  matchId={match.matchId}
                  refreshKey={leaderboardRefresh}
                />
                <div id="community">
                <FanChat
                  chatEvents={chatEvents}
                  matchId={match.matchId}
                  onNeedAuth={() => setAuthOpen(true)}
                  token={session?.token}
                  user={session?.user}
                />
                </div>
              </aside>
            </div>
          </>
        ) : !loading ? (
          <section className="panel-card empty-page">
            <CircleHelp className="text-lime-300" size={30} />
            <h2 className="mt-4 text-xl font-bold text-white">Match centre is warming up.</h2>
            <p className="mt-2 text-sm text-slate-400">The demo match appears here as soon as the backend is connected.</p>
            <button className="button-primary mt-5" onClick={() => setReloadKey((key) => key + 1)} type="button">
              <Radio size={16} /> Try again
            </button>
          </section>
        ) : null}

        <footer className="site-footer">
          <div className="footer-main">
            <div className="footer-brand-block">
              <a aria-label="Krikbuzz Live home" className="brand-lockup" href="#top">
                <span className="brand-mark"><Activity size={17} strokeWidth={2.6} /></span>
                <span className="brand-name">krikbuzz<span>live</span></span>
              </a>
              <p>Every delivery. Every reaction. All in one place.</p>
            </div>
            <nav aria-label="Footer navigation" className="footer-links">
              <a href="#top">Match centre <ExternalLink aria-hidden="true" size={12} /></a>
              <a href="#predictions">Predictions <ExternalLink aria-hidden="true" size={12} /></a>
              <a href="#community">Fan zone <ExternalLink aria-hidden="true" size={12} /></a>
            </nav>
            <div className="footer-status">
              <span className={`footer-status-dot ${connection === 'live' ? 'footer-status-live' : ''}`} />
              <div>
                <strong>{connection === 'live' ? 'Live connection' : connection === 'reconnecting' ? 'Reconnecting' : connection === 'offline' ? 'Connection offline' : 'Connecting to match'}</strong>
                <span>{match?.matchId ? `Match ${match.matchId} · Cycle ${match.cycle}` : 'Match details will appear here'}</span>
              </div>
            </div>
          </div>
          <div className="footer-bottom">
            <p><ShieldCheck aria-hidden="true" size={14} /> Built for fans. Powered by every ball.</p>
            <span>© {new Date().getFullYear()} Krikbuzz Live <i>·</i> Demo match experience</span>
          </div>
        </footer>
      </main>

      {authOpen && (
        <AuthDialog
          onAuthenticated={saveSession}
          onClose={() => setAuthOpen(false)}
        />
      )}
    </div>
  )
}

export default App
