import { useState } from 'react'
import { ArrowUp, LoaderCircle, MessageSquareText, Sparkles } from 'lucide-react'
import { apiRequest } from '../api'

const examples = ['Who is the top scorer?', 'What is the current score?']

export default function AskMatch({ matchId }) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function ask(event) {
    event.preventDefault()
    const cleanQuestion = question.trim()
    if (!cleanQuestion) return
    setPending(true)
    setError('')
    setAnswer('')
    try {
      const result = await apiRequest(`/matches/${encodeURIComponent(matchId)}/ask`, {
        method: 'POST',
        body: { question: cleanQuestion },
      })
      setAnswer(result.answer)
    } catch (askError) {
      setError(askError.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-labelledby="ask-title" className="panel-card ask-card" id="ask">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">YOUR MATCH COMPANION</p>
          <h2 id="ask-title">Ask the match</h2>
        </div>
        <span className="icon-chip icon-chip-violet"><Sparkles size={17} /></span>
      </div>
      <p className="mt-2 text-sm leading-6 text-slate-400">
        Get a quick answer grounded in the deliveries we’ve recorded.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {examples.map((example) => (
          <button
            className="question-chip"
            key={example}
            onClick={() => setQuestion(example)}
            type="button"
          >
            {example}
          </button>
        ))}
      </div>
      <form className="ask-compose mt-4" onSubmit={ask}>
        <label className="sr-only" htmlFor="match-question">Ask a question about this match</label>
        <input
          id="match-question"
          maxLength={240}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Try “Who is the top scorer?”"
          value={question}
        />
        <button aria-label="Ask the match" className="chat-send" disabled={pending || !question.trim()} type="submit">
          {pending ? <LoaderCircle className="animate-spin" size={17} /> : <ArrowUp size={18} />}
        </button>
      </form>
      {error && <p className="form-error mt-3" role="alert">{error}</p>}
      {pending && <p className="mt-3 text-xs text-slate-500" role="status">Checking the match data…</p>}
      {answer && (
        <div aria-live="polite" className="answer-card mt-4 animate-fade-in" role="status">
          <MessageSquareText className="mt-0.5 shrink-0 text-violet-300" size={17} />
          <p className="text-sm leading-6 text-slate-200">{answer}</p>
        </div>
      )}
    </section>
  )
}
