import { useEffect, useRef, useState } from 'react'
import { ArrowRight, LoaderCircle, LockKeyhole, Mail, UserRound, X } from 'lucide-react'
import { apiRequest } from '../api'

export default function AuthDialog({ onClose, onAuthenticated }) {
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const dialogRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const signingUp = mode === 'signup'

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    const previousFocus = document.activeElement
    const focusableElements = () => Array.from(
      dialog.querySelectorAll('button:not([disabled]), input:not([disabled])'),
    )
    const firstInput = dialog.querySelector('input')
    const focusTarget = firstInput || focusableElements()[0]
    if (focusTarget) focusTarget.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return

      const focusable = focusableElements()
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!first || !last) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()
    setPending(true)
    setError('')
    try {
      const result = await apiRequest(`/auth/${mode}`, {
        method: 'POST',
        body: { email, password, ...(signingUp ? { name } : {}) },
      })
      onAuthenticated(result)
      onClose()
    } catch (authError) {
      setError(authError.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-[#05080d]/80 p-4 backdrop-blur-md animate-fade-in"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        aria-labelledby="auth-title"
        aria-describedby="auth-description"
        aria-modal="true"
        className="relative w-full max-w-md rounded-[2rem] border border-white/10 bg-[#111821] p-6 shadow-2xl shadow-black/50 sm:p-8"
        ref={dialogRef}
        role="dialog"
      >
        <button
          aria-label="Close sign in dialog"
          className="absolute right-5 top-5 grid size-10 place-items-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-white"
          onClick={onClose}
          type="button"
        >
          <X size={18} />
        </button>
        <div className="mb-6 grid size-12 place-items-center rounded-2xl bg-lime-300 text-slate-950">
          <UserRound size={22} />
        </div>
        <p className="eyebrow">YOUR PLACE IN THE STANDS</p>
        <h2 className="mt-2 text-3xl font-black tracking-tight text-white" id="auth-title">
          {signingUp ? 'Join the match.' : 'Welcome back.'}
        </h2>
        <p className="mt-2 max-w-xs text-sm leading-6 text-slate-400" id="auth-description">
          Sign in to predict the next over and join the fan chat.
        </p>

        <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
          {signingUp && (
            <label className="field-label">
              Your name
              <span className="input-wrap">
                <UserRound aria-hidden="true" size={17} />
                <input
                  autoComplete="name"
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Tharun"
                  required
                  value={name}
                />
              </span>
            </label>
          )}
          <label className="field-label">
            Email address
            <span className="input-wrap">
              <Mail aria-hidden="true" size={17} />
              <input
                autoComplete="email"
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
                type="email"
                value={email}
              />
            </span>
          </label>
          <label className="field-label">
            Password
            <span className="input-wrap">
              <LockKeyhole aria-hidden="true" size={17} />
              <input
                autoComplete={signingUp ? 'new-password' : 'current-password'}
                minLength={signingUp ? 8 : undefined}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={signingUp ? 'At least 8 characters' : 'Your password'}
                required
                type="password"
                value={password}
              />
            </span>
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button-primary w-full justify-center" disabled={pending} type="submit">
            {pending ? <LoaderCircle className="animate-spin" size={18} /> : <ArrowRight size={18} />}
            {pending ? 'One moment…' : signingUp ? 'Create fan account' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-400">
          {signingUp ? 'Already following?' : 'New to Krikbuzz?'}{' '}
          <button
            className="font-bold text-lime-300 hover:text-lime-200"
            onClick={() => {
              setMode(signingUp ? 'login' : 'signup')
              setError('')
            }}
            type="button"
          >
            {signingUp ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </section>
    </div>
  )
}
